#!/usr/bin/env bash
# =============================================================================
# Install/refresh the Meetzo systemd units from the repository.
#
# The units used to exist only on the VM: a rebuilt host had no backup timer,
# no restore drill and no failure alert, and nothing in git said so. Run this
# after a checkout is in place (deploy-api.sh does not touch units, so a code
# deploy cannot silently replace operator configuration).
#
#   sudo bash tools/install-systemd.sh
#   RESTART_SERVICE=1 sudo bash tools/install-systemd.sh   # also restart API
#   REPO_DIR=/opt/meetzo/repo sudo -E bash tools/install-systemd.sh
# =============================================================================
set -euo pipefail

REPO_DIR="${REPO_DIR:-/opt/meetzo/repo}"
UNIT_SRC="$REPO_DIR/meetzo-server/deploy/systemd"
UNIT_DST="/etc/systemd/system"

say() { printf '\033[1;36m==>\033[0m %s\n' "$*"; }
die() { printf '\033[1;31mFAIL\033[0m %s\n' "$*" >&2; exit 1; }

[ "$(id -u)" = "0" ] || die "run this with sudo"
[ -d "$UNIT_SRC" ] || die "$UNIT_SRC not found — set REPO_DIR to the checkout"

say "installing units from $UNIT_SRC"
for unit in meetzo.service meetzo-alert@.service \
            meetzo-backup.service meetzo-backup.timer \
            meetzo-verify-backup.service meetzo-verify-backup.timer \
            meetzo-backup-check.service meetzo-backup-check.timer; do
  [ -f "$UNIT_SRC/$unit" ] || die "missing $UNIT_SRC/$unit"
  install -m 0644 "$UNIT_SRC/$unit" "$UNIT_DST/$unit"
  echo "   $unit"
done

say "reloading systemd"
systemctl daemon-reload

say "enabling backup, restore-drill and freshness timers"
systemctl enable --now meetzo-backup.timer meetzo-verify-backup.timer meetzo-backup-check.timer
systemctl enable meetzo.service

if [ "${RESTART_SERVICE:-0}" = "1" ]; then
  say "restarting meetzo.service"
  systemctl restart meetzo.service
fi

say "timer state"
systemctl list-timers --all --no-pager 'meetzo-*' || true
