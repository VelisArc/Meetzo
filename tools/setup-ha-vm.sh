#!/usr/bin/env bash
# =============================================================================
# Meetzo Multi-VM HA Provisioner (Nginx + WireGuard + DB/Media Sync + Systemd)
#
# Run on a VM to configure the Meetzo API runtime, hardened Nginx reverse proxy
# with Cloudflare-only origin enforcement, read load-balancing + automatic writer
# failover over WireGuard, and real-time DB + photo replication.
#
# Required env:
#   NODE_ID          e.g. "oracle-1" or "aws-2"
#   NODE_ROLE        "primary" or "replica"
#   LOCAL_WG_IP      e.g. "10.88.0.1" (oracle) or "10.88.0.2" (aws)
#   PEER_WG_IP       e.g. "10.88.0.2" (oracle->aws) or "10.88.0.1" (aws->oracle)
#   PEER_PUBLIC_IP   peer's public IPv4 for WireGuard endpoint
#   WG_PRIVATE_KEY   local WireGuard private key
#   PEER_WG_PUBKEY   peer WireGuard public key
#   HA_SSH_KEY       path to SSH private key used for WireGuard rsync (e.g. /home/ubuntu/.ssh/ha_sync)
# =============================================================================
set -euo pipefail

: "${NODE_ID:?set NODE_ID}"
: "${NODE_ROLE:?set NODE_ROLE (primary|replica)}"
: "${LOCAL_WG_IP:?set LOCAL_WG_IP}"
: "${PEER_WG_IP:?set PEER_WG_IP}"
: "${PEER_PUBLIC_IP:?set PEER_PUBLIC_IP}"
: "${WG_PRIVATE_KEY:?set WG_PRIVATE_KEY}"
: "${PEER_WG_PUBKEY:?set PEER_WG_PUBKEY}"

REPO_DIR="${REPO_DIR:-/opt/meetzo/repo}"
SERVER_DIR="$REPO_DIR/meetzo-server"
HA_SSH_KEY="${HA_SSH_KEY:-/home/ubuntu/.ssh/ha_sync}"
PEER_SSH_USER="${PEER_SSH_USER:-ubuntu}"
WG_PORT="${WG_PORT:-51820}"

echo "==> Installing HA prerequisites (nginx, wireguard, sqlite3, rsync)"
sudo apt-get update -y >/dev/null
sudo DEBIAN_FRONTEND=noninteractive apt-get install -y nginx wireguard sqlite3 rsync curl openssl >/dev/null

echo "==> Configuring WireGuard wg0 (${LOCAL_WG_IP} <-> ${PEER_WG_IP}:${WG_PORT})"
sudo mkdir -p /etc/wireguard /etc/meetzo
sudo chmod 700 /etc/wireguard

cat <<EOF | sudo tee /etc/wireguard/wg0.conf >/dev/null
[Interface]
Address = ${LOCAL_WG_IP}/24
ListenPort = ${WG_PORT}
PrivateKey = ${WG_PRIVATE_KEY}

[Peer]
PublicKey = ${PEER_WG_PUBKEY}
Endpoint = ${PEER_PUBLIC_IP}:${WG_PORT}
AllowedIPs = ${PEER_WG_IP}/32
PersistentKeepalive = 15
EOF
sudo chmod 600 /etc/wireguard/wg0.conf
sudo systemctl enable wg-quick@wg0 >/dev/null
sudo systemctl restart wg-quick@wg0

echo "==> Configuring /etc/meetzo/ha.env & role (${NODE_ROLE})"
echo "$NODE_ROLE" | sudo tee /etc/meetzo/ha-role >/dev/null
cat <<EOF | sudo tee /etc/meetzo/ha.env >/dev/null
NODE_ID=${NODE_ID}
PEER_WG_IP=${PEER_WG_IP}
PEER_SSH_USER=${PEER_SSH_USER}
HA_SSH_KEY=${HA_SSH_KEY}
DB_PATH=${SERVER_DIR}/data/meetzo.db
PHOTOS_DIR=${SERVER_DIR}/data/photos
ENV_FILE=${SERVER_DIR}/.env
SYNC_INTERVAL=4
FAILOVER_THRESHOLD=3
EOF
sudo chmod 600 /etc/meetzo/ha.env

echo "==> Generating TLS origin cert for Cloudflare Full SSL"
sudo mkdir -p /etc/ssl/private /etc/ssl/certs
if [ ! -f /etc/ssl/certs/nginx-selfsigned.crt ]; then
  sudo openssl req -x509 -nodes -days 3650 -newkey rsa:2048 \
    -keyout /etc/ssl/private/nginx-selfsigned.key \
    -out /etc/ssl/certs/nginx-selfsigned.crt \
    -subj "/CN=api.meetzo.online" >/dev/null 2>&1
fi

echo "==> Writing hardened multi-VM Nginx configuration"
if [ "$NODE_ROLE" = "primary" ]; then
  cat <<EOF | sudo tee /etc/nginx/meetzo-writer-servers.conf >/dev/null
server 127.0.0.1:8080 max_fails=2 fail_timeout=5s;
server ${PEER_WG_IP}:8080 backup;
EOF
else
  cat <<EOF | sudo tee /etc/nginx/meetzo-writer-servers.conf >/dev/null
server ${PEER_WG_IP}:8080 max_fails=2 fail_timeout=5s;
server 127.0.0.1:8080 backup;
EOF
fi

cat <<EOF | sudo tee /etc/nginx/sites-available/meetzo >/dev/null
map \$http_upgrade \$connection_upgrade {
    default upgrade;
    ''      close;
}

map "\$request_method:\$uri" \$meetzo_upload_ip_key {
    default "";
    ~^POST:/api/photo\$ \$binary_remote_addr;
    ~^POST:/api/profile/voice-intro\$ \$binary_remote_addr;
    ~^POST:/api/chat/upload\$ \$binary_remote_addr;
}

map "\$request_method:\$uri" \$meetzo_upload_global_key {
    default "";
    ~^POST:/api/(photo|profile/voice-intro|chat/upload)\$ media-upload;
}

geo \$realip_remote_addr \$meetzo_trusted_edge {
    default 0;
    173.245.48.0/20 1;
    103.21.244.0/22 1;
    103.22.200.0/22 1;
    103.31.4.0/22 1;
    141.101.64.0/18 1;
    108.162.192.0/18 1;
    190.93.240.0/20 1;
    188.114.96.0/20 1;
    197.234.240.0/22 1;
    198.41.128.0/17 1;
    162.158.0.0/15 1;
    104.16.0.0/13 1;
    104.24.0.0/14 1;
    172.64.0.0/13 1;
    131.0.72.0/22 1;
    2400:cb00::/32 1;
    2606:4700::/32 1;
    2803:f800::/32 1;
    2405:b500::/32 1;
    2405:8100::/32 1;
    2a06:98c0::/29 1;
    2c0f:f248::/32 1;
}

# Read traffic is served locally (divided across VMs by Cloudflare DNS) with
# instant fallback to peer over WireGuard. Writes and WebSockets route to the
# active Primary Writer upstream, with automatic backup failover.
upstream meetzo_reader {
    server 127.0.0.1:8080 max_fails=2 fail_timeout=5s;
    server ${PEER_WG_IP}:8080 backup;
    keepalive 32;
}

upstream meetzo_writer {
    include /etc/nginx/meetzo-writer-servers.conf;
    keepalive 32;
}

map \$request_method \$meetzo_pool {
    default meetzo_writer;
    GET     meetzo_reader;
    HEAD    meetzo_reader;
    OPTIONS meetzo_reader;
}

limit_req_zone \$binary_remote_addr zone=meetzo_api_ip:20m rate=40r/s;
limit_req_zone \$server_name zone=meetzo_api_global:1m rate=150r/s;
limit_req_zone \$binary_remote_addr zone=meetzo_auth_ip:10m rate=5r/s;
limit_req_zone \$server_name zone=meetzo_auth_global:1m rate=15r/s;
limit_conn_zone \$binary_remote_addr zone=meetzo_conn_ip:10m;
limit_conn_zone \$server_name zone=meetzo_conn_global:1m;
limit_conn_zone \$meetzo_upload_ip_key zone=meetzo_upload_ip:10m;
limit_conn_zone \$meetzo_upload_global_key zone=meetzo_upload_global:1m;

log_format meetzo '\$remote_addr - \$remote_user [\$time_local] '
                  '"\$request_method \$uri \$server_protocol" \$status \$body_bytes_sent '
                  '"\$http_user_agent"';

server {
    listen 80 default_server;
    listen 443 ssl default_server;
    server_name _;

    ssl_certificate     /etc/ssl/certs/nginx-selfsigned.crt;
    ssl_certificate_key /etc/ssl/private/nginx-selfsigned.key;
    ssl_protocols TLSv1.2 TLSv1.3;
    ssl_ciphers HIGH:!aNULL:!MD5;
    server_tokens off;
    access_log /var/log/nginx/meetzo-rejected.log meetzo;
    return 444;
}

server {
    listen 80;
    listen 443 ssl;
    server_name api.meetzo.online;

    set_real_ip_from 173.245.48.0/20;
    set_real_ip_from 103.21.244.0/22;
    set_real_ip_from 103.22.200.0/22;
    set_real_ip_from 103.31.4.0/22;
    set_real_ip_from 141.101.64.0/18;
    set_real_ip_from 108.162.192.0/18;
    set_real_ip_from 190.93.240.0/20;
    set_real_ip_from 188.114.96.0/20;
    set_real_ip_from 197.234.240.0/22;
    set_real_ip_from 198.41.128.0/17;
    set_real_ip_from 162.158.0.0/15;
    set_real_ip_from 104.16.0.0/13;
    set_real_ip_from 104.24.0.0/14;
    set_real_ip_from 172.64.0.0/13;
    set_real_ip_from 131.0.72.0/22;
    set_real_ip_from 2400:cb00::/32;
    set_real_ip_from 2606:4700::/32;
    set_real_ip_from 2803:f800::/32;
    set_real_ip_from 2405:b500::/32;
    set_real_ip_from 2405:8100::/32;
    set_real_ip_from 2a06:98c0::/29;
    set_real_ip_from 2c0f:f248::/32;
    real_ip_header CF-Connecting-IP;
    real_ip_recursive on;

    if (\$meetzo_trusted_edge = 0) { return 444; }

    ssl_certificate     /etc/ssl/certs/nginx-selfsigned.crt;
    ssl_certificate_key /etc/ssl/private/nginx-selfsigned.key;
    ssl_protocols TLSv1.2 TLSv1.3;
    ssl_ciphers HIGH:!aNULL:!MD5;
    server_tokens off;

    client_max_body_size 2m;
    client_header_timeout 15s;
    client_body_timeout 30s;
    send_timeout 30s;
    keepalive_timeout 30s;

    limit_req_status 429;
    limit_conn_status 429;
    limit_req zone=meetzo_api_ip burst=80 nodelay;
    limit_req zone=meetzo_api_global burst=300 nodelay;
    limit_conn meetzo_conn_ip 100;
    limit_conn meetzo_conn_global 600;
    limit_conn meetzo_upload_ip 2;
    limit_conn meetzo_upload_global 25;

    add_header X-Content-Type-Options nosniff always;
    add_header Referrer-Policy no-referrer always;
    add_header X-Frame-Options DENY always;
    add_header X-Permitted-Cross-Domain-Policies none always;
    add_header Strict-Transport-Security "max-age=63072000; includeSubDomains" always;

    access_log /var/log/nginx/access.log meetzo;

    # Auth, OTP, billing, and internal routes always route to the active writer
    # so OAuth callbacks, session creation, and billing webhooks never lag.
    location ^~ /api/auth/ {
        client_max_body_size 16k;
        limit_req zone=meetzo_api_ip burst=60 nodelay;
        limit_req zone=meetzo_api_global burst=200 nodelay;
        limit_req zone=meetzo_auth_ip burst=20 nodelay;
        limit_req zone=meetzo_auth_global burst=30 nodelay;

        proxy_pass http://meetzo_writer;
        proxy_next_upstream error timeout http_502 http_503 http_504;
        proxy_http_version 1.1;
        proxy_set_header Upgrade \$http_upgrade;
        proxy_set_header Connection \$connection_upgrade;
        proxy_set_header Host \$host;
        proxy_set_header X-Real-IP \$remote_addr;
        proxy_set_header CF-Connecting-IP \$remote_addr;
        proxy_set_header True-Client-IP \$remote_addr;
        proxy_set_header X-Forwarded-For \$remote_addr;
        proxy_set_header X-Forwarded-Proto \$scheme;
        proxy_read_timeout 120s;
        proxy_send_timeout 120s;
    }

    location ^~ /api/otp/ {
        client_max_body_size 16k;
        limit_req zone=meetzo_api_ip burst=60 nodelay;
        limit_req zone=meetzo_api_global burst=200 nodelay;
        limit_req zone=meetzo_auth_ip burst=20 nodelay;
        limit_req zone=meetzo_auth_global burst=30 nodelay;

        proxy_pass http://meetzo_writer;
        proxy_next_upstream error timeout http_502 http_503 http_504;
        proxy_http_version 1.1;
        proxy_set_header Upgrade \$http_upgrade;
        proxy_set_header Connection \$connection_upgrade;
        proxy_set_header Host \$host;
        proxy_set_header X-Real-IP \$remote_addr;
        proxy_set_header CF-Connecting-IP \$remote_addr;
        proxy_set_header True-Client-IP \$remote_addr;
        proxy_set_header X-Forwarded-For \$remote_addr;
        proxy_set_header X-Forwarded-Proto \$scheme;
        proxy_read_timeout 120s;
        proxy_send_timeout 120s;
    }

    location ^~ /api/billing/ {
        proxy_pass http://meetzo_writer;
        proxy_next_upstream error timeout http_502 http_503 http_504;
        proxy_http_version 1.1;
        proxy_set_header Host \$host;
        proxy_set_header X-Real-IP \$remote_addr;
        proxy_set_header CF-Connecting-IP \$remote_addr;
        proxy_set_header True-Client-IP \$remote_addr;
        proxy_set_header X-Forwarded-For \$remote_addr;
        proxy_set_header X-Forwarded-Proto \$scheme;
        proxy_read_timeout 120s;
        proxy_send_timeout 120s;
    }

    location = /api/photo {
        client_max_body_size 16m;
        proxy_pass http://meetzo_writer;
        proxy_next_upstream error timeout http_502 http_503 http_504;
        proxy_http_version 1.1;
        proxy_set_header Host \$host;
        proxy_set_header X-Real-IP \$remote_addr;
        proxy_set_header CF-Connecting-IP \$remote_addr;
        proxy_set_header True-Client-IP \$remote_addr;
        proxy_set_header X-Forwarded-For \$remote_addr;
        proxy_set_header X-Forwarded-Proto \$scheme;
        proxy_read_timeout 120s;
        proxy_send_timeout 120s;
    }

    location = /api/profile/voice-intro {
        client_max_body_size 13m;
        proxy_pass http://meetzo_writer;
        proxy_next_upstream error timeout http_502 http_503 http_504;
        proxy_http_version 1.1;
        proxy_set_header Host \$host;
        proxy_set_header X-Real-IP \$remote_addr;
        proxy_set_header CF-Connecting-IP \$remote_addr;
        proxy_set_header True-Client-IP \$remote_addr;
        proxy_set_header X-Forwarded-For \$remote_addr;
        proxy_set_header X-Forwarded-Proto \$scheme;
        proxy_read_timeout 120s;
        proxy_send_timeout 120s;
    }

    location = /api/story-media {
        client_max_body_size 46m;
        client_body_timeout 120s;
        proxy_pass http://meetzo_writer;
        proxy_next_upstream error timeout http_502 http_503 http_504;
        proxy_http_version 1.1;
        proxy_set_header Host \$host;
        proxy_set_header X-Real-IP \$remote_addr;
        proxy_set_header CF-Connecting-IP \$remote_addr;
        proxy_set_header True-Client-IP \$remote_addr;
        proxy_set_header X-Forwarded-For \$remote_addr;
        proxy_set_header X-Forwarded-Proto \$scheme;
        proxy_read_timeout 240s;
        proxy_send_timeout 240s;
    }

    location = /api/video-profiles {
        client_max_body_size 52m;
        client_body_timeout 120s;
        proxy_pass http://meetzo_writer;
        proxy_next_upstream error timeout http_502 http_503 http_504;
        proxy_http_version 1.1;
        proxy_set_header Host \$host;
        proxy_set_header X-Real-IP \$remote_addr;
        proxy_set_header CF-Connecting-IP \$remote_addr;
        proxy_set_header True-Client-IP \$remote_addr;
        proxy_set_header X-Forwarded-For \$remote_addr;
        proxy_set_header X-Forwarded-Proto \$scheme;
        proxy_read_timeout 240s;
        proxy_send_timeout 240s;
    }

    location = /api/chat/upload {
        client_max_body_size 11m;
        proxy_pass http://meetzo_writer;
        proxy_next_upstream error timeout http_502 http_503 http_504;
        proxy_http_version 1.1;
        proxy_set_header Host \$host;
        proxy_set_header X-Real-IP \$remote_addr;
        proxy_set_header CF-Connecting-IP \$remote_addr;
        proxy_set_header True-Client-IP \$remote_addr;
        proxy_set_header X-Forwarded-For \$remote_addr;
        proxy_set_header X-Forwarded-Proto \$scheme;
        proxy_read_timeout 120s;
        proxy_send_timeout 120s;
    }

    location ^~ /photos/ {
        proxy_pass http://127.0.0.1:8080;
        proxy_http_version 1.1;
        proxy_set_header Host \$host;
        proxy_set_header X-Real-IP \$remote_addr;
        proxy_set_header X-Forwarded-Proto \$scheme;
        proxy_intercept_errors on;
        error_page 404 502 503 = @peer_photo;
    }

    location @peer_photo {
        proxy_pass http://${PEER_WG_IP}:8080;
        proxy_http_version 1.1;
        proxy_set_header Host \$host;
        proxy_set_header X-Real-IP \$remote_addr;
        proxy_set_header X-Forwarded-Proto \$scheme;
    }

    location / {
        proxy_pass http://\$meetzo_pool;
        proxy_next_upstream error timeout http_502 http_503 http_504;
        proxy_http_version 1.1;
        proxy_set_header Upgrade \$http_upgrade;
        proxy_set_header Connection \$connection_upgrade;
        proxy_set_header Host \$host;
        proxy_set_header X-Real-IP \$remote_addr;
        proxy_set_header CF-Connecting-IP \$remote_addr;
        proxy_set_header True-Client-IP \$remote_addr;
        proxy_set_header X-Forwarded-For \$remote_addr;
        proxy_set_header X-Forwarded-Proto \$scheme;
        proxy_read_timeout 120s;
        proxy_send_timeout 120s;
        proxy_buffering off;
    }

    location = /chat {
        limit_req zone=meetzo_api_ip burst=60 nodelay;
        limit_req zone=meetzo_api_global burst=200 nodelay;
        proxy_pass http://meetzo_writer;
        proxy_next_upstream error timeout;
        proxy_http_version 1.1;
        proxy_set_header Upgrade \$http_upgrade;
        proxy_set_header Connection \$connection_upgrade;
        proxy_set_header Host \$host;
        proxy_set_header X-Real-IP \$remote_addr;
        proxy_set_header CF-Connecting-IP \$remote_addr;
        proxy_set_header True-Client-IP \$remote_addr;
        proxy_set_header X-Forwarded-For \$remote_addr;
        proxy_set_header X-Forwarded-Proto \$scheme;
        proxy_read_timeout 86400s;
        proxy_send_timeout 86400s;
        proxy_buffering off;
    }

    location = /api/chat {
        limit_req zone=meetzo_api_ip burst=60 nodelay;
        limit_req zone=meetzo_api_global burst=200 nodelay;
        proxy_pass http://meetzo_writer;
        proxy_next_upstream error timeout;
        proxy_http_version 1.1;
        proxy_set_header Upgrade \$http_upgrade;
        proxy_set_header Connection \$connection_upgrade;
        proxy_set_header Host \$host;
        proxy_set_header X-Real-IP \$remote_addr;
        proxy_set_header CF-Connecting-IP \$remote_addr;
        proxy_set_header True-Client-IP \$remote_addr;
        proxy_set_header X-Forwarded-For \$remote_addr;
        proxy_set_header X-Forwarded-Proto \$scheme;
        proxy_read_timeout 86400s;
        proxy_send_timeout 86400s;
        proxy_buffering off;
    }
}
EOF

sudo ln -sf /etc/nginx/sites-available/meetzo /etc/nginx/sites-enabled/meetzo
sudo rm -f /etc/nginx/sites-enabled/default
sudo nginx -t
sudo systemctl enable nginx >/dev/null
sudo systemctl reload nginx

echo "==> Installing meetzo-ha-sync.service"
cat <<EOF | sudo tee /etc/systemd/system/meetzo-ha-sync.service >/dev/null
[Unit]
Description=Meetzo HA Database & Media Sync + Failover Daemon
After=network-online.target wg-quick@wg0.service meetzo.service
Wants=network-online.target wg-quick@wg0.service

[Service]
Type=simple
User=ubuntu
WorkingDirectory=${REPO_DIR}
ExecStart=/usr/bin/env bash ${REPO_DIR}/tools/ha-sync-daemon.sh
Restart=always
RestartSec=3

[Install]
WantedBy=multi-user.target
EOF

sudo systemctl daemon-reload
sudo systemctl enable meetzo-ha-sync.service >/dev/null
sudo systemctl restart meetzo-ha-sync.service
echo "==> HA provisioning complete for ${NODE_ID} (${NODE_ROLE})"
