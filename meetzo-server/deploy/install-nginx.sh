#!/usr/bin/env bash
# Installs the Meetzo nginx reverse proxy from this repository onto the VM.
#
# Mirrors install-systemd.sh: the config used to exist only on the box, so a
# rebuilt VM would have no edge at all. It refuses to reload a config that does
# not validate, and puts the previous file back if it does not.
#
#   sudo bash deploy/install-nginx.sh
set -euo pipefail

REPO_DIR="${REPO_DIR:-/opt/meetzo/repo/meetzo-server}"
SRC="$REPO_DIR/deploy/nginx/meetzo.conf"
AVAIL=/etc/nginx/sites-available/meetzo
ENABLED=/etc/nginx/sites-enabled/meetzo

if [ ! -f "$SRC" ]; then
  echo "config not found: $SRC" >&2
  exit 1
fi

backup=""
if [ -f "$AVAIL" ]; then
  backup=$(sudo mktemp /etc/nginx/.meetzo.backup.XXXXXX)
  sudo cp "$AVAIL" "$backup"
  echo "current config saved to $backup"
fi

sudo install -m 0644 "$SRC" "$AVAIL"
sudo ln -sf "$AVAIL" "$ENABLED"

restore() {
  if [ -n "$backup" ]; then
    echo "restoring $backup"
    sudo cp "$backup" "$AVAIL"
    sudo nginx -t && sudo systemctl reload nginx
  fi
}

if ! sudo nginx -t; then
  echo "nginx config rejected — nothing reloaded"
  restore
  exit 1
fi

sudo systemctl reload nginx
echo "nginx reloaded with $AVAIL"

# Prove the edge still reaches the app, and that the socket path is still served
# (401 without a token means the request reached the chat handler).
health=$(curl -s -o /dev/null -w '%{http_code}' -m 10 https://api.meetzo.online/api/health || echo 000)
socket=$(curl -s -o /dev/null -w '%{http_code}' -m 10 https://api.meetzo.online/chat || echo 000)
echo "/api/health -> $health"
echo "/chat       -> $socket (401 expected: no token supplied)"
if [ "$health" != "200" ]; then
  echo "health check failed through the new config"
  restore
  exit 1
fi

echo
echo "Last log lines (a chat handshake must show args=\"[redacted]\", never a token):"
sudo tail -3 /var/log/nginx/access.log || true
