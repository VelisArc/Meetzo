#!/usr/bin/env bash
# =============================================================================
# Meetzo HA Database & Media Sync + Automatic Failover Daemon
#
# Runs on both VMs over the encrypted WireGuard mesh (10.88.0.1 <-> 10.88.0.2).
# - Active Primary continuously ships consistent SQLite snapshots (`sqlite3 .backup`)
#   and photo media (`rsync`) to the Standby Replica, then triggers
#   POST /internal/db/reload on the Replica for zero-restart <5ms hot swap.
# - Standby Replica monitors the Primary's /readyz over WireGuard; if Primary
#   fails consecutively, Replica promotes itself to Primary and switches Nginx's
#   writer upstream (`meetzo-writer-servers.conf`) to 127.0.0.1:8080 automatically.
# =============================================================================
set -euo pipefail

CONF_FILE="${HA_CONF:-/etc/meetzo/ha.env}"
[ -f "$CONF_FILE" ] || { echo "Missing $CONF_FILE" >&2; exit 1; }
# shellcheck disable=SC1090
source "$CONF_FILE"

ROLE_FILE="${ROLE_FILE:-/etc/meetzo/ha-role}"
WRITER_CONF="${WRITER_CONF:-/etc/nginx/meetzo-writer-servers.conf}"
DB_FILE="${DB_PATH:-/opt/meetzo/repo/meetzo-server/data/meetzo.db}"
PHOTOS_DIR="${PHOTOS_DIR:-/opt/meetzo/repo/meetzo-server/data/photos}"
ENV_FILE="${ENV_FILE:-/opt/meetzo/repo/meetzo-server/.env}"
SYNC_INTERVAL="${SYNC_INTERVAL:-4}"
FAILOVER_THRESHOLD="${FAILOVER_THRESHOLD:-3}"

INTERNAL_SECRET="$(grep -E '^[[:space:]]*INTERNAL_SECRET=' "$ENV_FILE" | tail -1 | cut -d= -f2- | tr -d '"' | tr -d '\r')"
[ -n "$INTERNAL_SECRET" ] || { echo "INTERNAL_SECRET missing in $ENV_FILE" >&2; exit 1; }

read_role() {
  if [ -f "$ROLE_FILE" ]; then
    tr -d '[:space:]' < "$ROLE_FILE"
  else
    echo "replica"
  fi
}

write_writer_upstream() {
  local target="$1"
  local tmp
  tmp="$(mktemp)"
  if [ "$target" = "local" ]; then
    cat > "$tmp" <<EOF
server 127.0.0.1:8080 max_fails=2 fail_timeout=5s;
server ${PEER_WG_IP}:8080 backup;
EOF
  else
    cat > "$tmp" <<EOF
server ${PEER_WG_IP}:8080 max_fails=2 fail_timeout=5s;
server 127.0.0.1:8080 backup;
EOF
  fi
  if ! cmp -s "$tmp" "$WRITER_CONF" 2>/dev/null; then
    sudo mv "$tmp" "$WRITER_CONF"
    sudo nginx -t && sudo systemctl reload nginx
    echo "[ha-sync] switched nginx writer upstream -> $target"
  else
    rm -f "$tmp"
  fi
}

LAST_SIG=""
PEER_FAILS=0

# On startup, avoid split-brain: if we booted believing we are primary while the
# peer is ALREADY actively serving as primary, yield to replica and sync down.
if [ "$(read_role)" = "primary" ]; then
  PEER_CFG="$(curl -fsS --max-time 3 -H "x-internal-secret: $INTERNAL_SECRET" "http://${PEER_WG_IP}:8080/internal/config" 2>/dev/null || true)"
  if echo "$PEER_CFG" | grep -q '"nodeRole":"primary"'; then
    echo "[ha-sync] peer ${PEER_WG_IP} is already primary; yielding to replica to prevent split-brain"
    echo "replica" | sudo tee "$ROLE_FILE" >/dev/null
    write_writer_upstream "peer"
  else
    write_writer_upstream "local"
  fi
else
  write_writer_upstream "peer"
fi

echo "[ha-sync] started node=${NODE_ID} role=$(read_role) peer=${PEER_WG_IP}"

while true; do
  ROLE="$(read_role)"

  if [ "$ROLE" = "primary" ]; then
    write_writer_upstream "local"

    if [ -f "$DB_FILE" ]; then
      SIG="$(stat -c '%Y:%s' "$DB_FILE" 2>/dev/null || echo 0):$(stat -c '%Y:%s' "${DB_FILE}-wal" 2>/dev/null || echo 0)"
      if [ "$SIG" != "$LAST_SIG" ]; then
        SNAP="${DB_FILE}.ha-snap"
        if sqlite3 "$DB_FILE" ".backup '$SNAP'"; then
          if rsync -az --timeout=8 -e "ssh -i $HA_SSH_KEY -o StrictHostKeyChecking=no -o ConnectTimeout=5" \
            "$SNAP" "${PEER_SSH_USER}@${PEER_WG_IP}:${DB_FILE}.staging"; then
            if curl -fsS --max-time 5 -X POST \
              -H "x-internal-secret: $INTERNAL_SECRET" \
              -H "Content-Type: application/json" \
              -d '{"swapStaging":true}' \
              "http://${PEER_WG_IP}:8080/internal/db/reload" >/dev/null 2>&1; then
              LAST_SIG="$SIG"
            fi
          fi
          rm -f "$SNAP"
        fi
      fi
    fi

    if [ -d "$PHOTOS_DIR" ]; then
      rsync -az --delete --timeout=15 \
        -e "ssh -i $HA_SSH_KEY -o StrictHostKeyChecking=no -o ConnectTimeout=5" \
        "${PHOTOS_DIR}/" "${PEER_SSH_USER}@${PEER_WG_IP}:${PHOTOS_DIR}/" >/dev/null 2>&1 || true
    fi
  else
    write_writer_upstream "peer"

    if curl -fsS --max-time 3 "http://${PEER_WG_IP}:8080/readyz" >/dev/null 2>&1; then
      PEER_FAILS=0
    else
      PEER_FAILS=$((PEER_FAILS + 1))
      echo "[ha-sync] primary probe failed (${PEER_FAILS}/${FAILOVER_THRESHOLD})"
      if [ "$PEER_FAILS" -ge "$FAILOVER_THRESHOLD" ]; then
        if curl -fsS --max-time 3 "http://127.0.0.1:8080/readyz" >/dev/null 2>&1; then
          echo "[ha-sync] FAILOVER: promoting ${NODE_ID} to primary!"
          echo "primary" | sudo tee "$ROLE_FILE" >/dev/null
          write_writer_upstream "local"
          PEER_FAILS=0
        fi
      fi
    fi
  fi

  sleep "$SYNC_INTERVAL"
done
