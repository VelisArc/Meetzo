#!/usr/bin/env bash
# Installs the Meetzo systemd units from this repository onto the VM.
#
# The service definitions used to live only on the box, so a rebuilt VM had the
# app but not its timers (or no app unit at all). Safe to re-run: units are
# copied, reloaded, and enabled. Secrets are never here — the API reads .env
# from its WorkingDirectory via dotenv, and .env is not in git.
set -euo pipefail

REPO_DIR="${REPO_DIR:-/opt/meetzo/repo/meetzo-server}"
UNIT_DIR="$REPO_DIR/deploy/systemd"
UNITS=(
  meetzo.service
  meetzo-backup.service
  meetzo-backup.timer
  meetzo-verify-backup.service
  meetzo-verify-backup.timer
  # Template instantiated by the three units above through OnFailure=; it mails
  # (and Telegrams, once a chat id is set) whoever owns ADMIN_UIDS.
  "meetzo-alert@.service"
)

if [ ! -d "$UNIT_DIR" ]; then
  echo "unit directory not found: $UNIT_DIR" >&2
  exit 1
fi

for unit in "${UNITS[@]}"; do
  sudo install -m 0644 "$UNIT_DIR/$unit" "/etc/systemd/system/$unit"
  echo "installed $unit"
done

sudo systemctl daemon-reload
sudo systemctl enable --now meetzo-backup.timer meetzo-verify-backup.timer
sudo systemctl enable meetzo.service

echo
echo "Timers now scheduled:"
systemctl list-timers --no-pager | grep -i meetzo || echo "(none)"
echo
echo "Run a backup immediately:   sudo systemctl start meetzo-backup.service"
echo "Run a restore drill:        sudo systemctl start meetzo-verify-backup.service"
echo "Inspect the last result:    cat /opt/meetzo/backups/last-status.json"
echo "Send a test alert:          sudo -u ubuntu systemctl start meetzo-alert@meetzo-backup.service"
