#!/usr/bin/env bash
# =============================================================================
# Meetzo API deploy — run this ON THE VM (ssh first, then bash it).
#
# Why this exists: tools/deploy-vm.sh only provisions nginx and SSL. Nothing in
# the repo actually shipped code, so `git push` left the running API on whatever
# build was last copied over by hand — which is how a tree can be 8 commits ahead
# of production while /api/health keeps answering 200 with an old version.
#
# What it does, in order: verify the host, refuse a dirty tree, copy the database
# aside, fetch + fast-forward, install deps, build, run migrations, restart the
# service, and prove the new build answers before declaring success. Any step
# that fails stops the script (set -e) with the rollback command printed.
#
#   bash tools/deploy-api.sh                    # deploy origin/main
#   REF=fc1f0bf bash tools/deploy-api.sh        # deploy an exact commit
#   DRY_RUN=1 bash tools/deploy-api.sh          # check the host, change nothing
#
# It never touches meetzo-server/.env (that file is not in git) and it never
# force-resets the checkout: a diverged tree on the box is reported, not crushed,
# because the usual cause is an unreviewed hotfix that would otherwise vanish.
# =============================================================================
set -euo pipefail

REPO_DIR="${REPO_DIR:-/opt/meetzo/repo}"
SERVER_DIR="$REPO_DIR/meetzo-server"
SERVICE="${SERVICE:-meetzo.service}"
REF="${REF:-origin/main}"
HEALTH_URL="${HEALTH_URL:-http://127.0.0.1:8080/api/health}"
DRY_RUN="${DRY_RUN:-0}"
BACKUP_DIR="${BACKUP_DIR:-/opt/meetzo/deploy-backups}"

say() { printf '\033[1;36m==>\033[0m %s\n' "$*"; }
die() { printf '\033[1;31mFAIL\033[0m %s\n' "$*" >&2; exit 1; }

cd "$REPO_DIR" || die "no $REPO_DIR — set REPO_DIR to the checkout that holds meetzo-server/"

# ---------------------------------------------------------------- 1. the host
say "checking the host"
[ -d "$SERVER_DIR" ] || die "$SERVER_DIR missing"
command -v git >/dev/null || die "git not installed"
command -v node >/dev/null || die "node not installed"
node -e 'const [maj]=process.versions.node.split(".").map(Number); if (maj < 22) { console.error("too old"); process.exit(1) }' \
  || die "node 22 required (better-sqlite3 and the ws engine are built against it); found $(node -v)"

if [ ! -f "$SERVER_DIR/.env" ]; then
  die "$SERVER_DIR/.env is missing. The unit only sets paths and NODE_ENV, so without it the API refuses to boot (no JWT_SECRET). Restore it before deploying."
fi

# Keep a readable copy of the values that must survive; never print the secrets.
say "env keys present: $(grep -cE '^[A-Z0-9_]+=' "$SERVER_DIR/.env") (values not shown)"

# ---------------------------------------------------------------- 2. the tree
say "git state before deploy"
git --no-pager log --oneline -1 || true
if [ -n "$(git status --porcelain --untracked-files=no)" ]; then
  git --no-pager diff --stat
  die "the checkout has uncommitted changes. Commit or stash them first — a deploy that silently discards a hotfix on the box is how production drifts."
fi

PREVIOUS="$(git rev-parse HEAD)"
say "current commit: $PREVIOUS"

if [ "$DRY_RUN" = "1" ]; then
  say "DRY_RUN=1 — stopping here. Nothing was fetched, built or restarted."
  exit 0
fi

# ---------------------------------------------------------------- 3. the data
# AUTO_MIGRATE=true runs migrations at boot as well; taking the copy here means
# a bad migration can be undone without the nightly backup timer.
say "copying live databases"
mkdir -p "$BACKUP_DIR"
STAMP="$(date +%Y%m%d-%H%M%S)"
for db in meetzo.db chat.db; do
  src="$SERVER_DIR/data/$db"
  [ -f "$src" ] || { echo "   (no $db — skipping)"; continue; }
  # The backup API is sqlite's own consistent snapshot; fall back to cp for a
  # machine that has no sqlite3 binary.
  if command -v sqlite3 >/dev/null; then
    sqlite3 "$src" ".backup '$BACKUP_DIR/$db.$STAMP'"
  else
    cp -a "$src" "$BACKUP_DIR/$db.$STAMP"
  fi
  echo "   $db -> $BACKUP_DIR/$db.$STAMP"
done
if [ -f "$SERVER_DIR/.env" ]; then
  cp -a "$SERVER_DIR/.env" "$BACKUP_DIR/env.$STAMP"
  chmod 600 "$BACKUP_DIR/env.$STAMP"
fi

# --------------------------------------------------------------- 4. the code
say "fetching and checking out $REF"
git fetch --prune origin
case "$REF" in
  remotes/*|origin/*|upstream/*)
    # Stay on a real branch: a detached deploy clone is how the next person
    # "fixes something on the box" and loses it on the following deploy.
    BRANCH="${REF#*/}"
    git checkout "$BRANCH"
    git merge --ff-only "$REF"
    ;;
  *)
    # An explicit commit or tag: deploy it detached, exactly as asked.
    git checkout "$REF"
    ;;
esac
NOW="$(git rev-parse --short HEAD)"
say "on commit $NOW (was $PREVIOUS)"

say "installing dependencies"
(cd "$SERVER_DIR" && npm ci --no-audit --no-fund)

say "building"
(cd "$SERVER_DIR" && npm run build)

# Migrations run explicitly, so a failing one stops the script instead of
# crash-looping the service after the restart. AUTO_MIGRATE stays on as a
# second line of defence for a host that boots without this script.
say "applying migrations"
(cd "$SERVER_DIR" && node dist/migrate.mjs)

# ---------------------------------------------------------------- 5. the swap
say "restarting $SERVICE"
sudo systemctl restart "$SERVICE"

say "waiting for the API to answer"
ok=""
for _ in $(seq 1 30); do
  sleep 2
  if curl -fsS --max-time 5 "$HEALTH_URL" >/tmp/meetzo-health 2>/dev/null; then ok=1; break; fi
  if ! systemctl is-active --quiet "$SERVICE"; then break; fi
done

if [ -z "$ok" ]; then
  echo
  printf '\033[1;31mThe service did not come up.\033[0m Last log lines:\n'
  sudo journalctl -u "$SERVICE" -n 40 --no-pager || true
  echo
  echo "Roll back to the previous commit and restart:"
  echo "    cd $REPO_DIR && git checkout $PREVIOUS && (cd meetzo-server && npm ci && npm run build) && sudo systemctl restart $SERVICE"
  echo "Databases were copied to $BACKUP_DIR/$STAMP if a migration needs undoing."
  exit 1
fi

say "healthy: $(cat /tmp/meetzo-health)"
systemctl is-active --quiet "$SERVICE" && say "$SERVICE active"
say "deployed $NOW to production"
echo
echo "Optional follow-ups:"
echo "  smoke test            cd $SERVER_DIR && npm run smoke"
echo "  verify alerting works sudo -u ubuntu systemctl start meetzo-alert@meetzo-backup.service"
echo "  prune old copies      ls -1 $BACKUP_DIR | tail -n +8 | xargs -I{} rm -f $BACKUP_DIR/{}"
