#!/usr/bin/env bash
# =============================================================================
# Meetzo API deploy — run this ON THE VM (ssh first, then bash it).
#
# Why this exists: tools/deploy-vm.sh only provisions nginx and SSL. Nothing in
# the repo actually shipped code, so `git push` left the running API on whatever
# build was last copied over by hand — which is how a tree can be 8 commits ahead
# of production while /api/health keeps answering 200 with an old version.
#
# What it does, in order: verify the host and that .env still holds every
# signing secret the new build needs, refuse a dirty tree, copy the database
# aside, fetch + fast-forward, install deps, build, run migrations, restart the
# service, and prove the new build answers — with the version the tree says —
# before declaring success. Any step that fails stops the script (set -e) with
# the rollback command printed.
#
#   bash tools/deploy-api.sh                    # deploy origin/main
#   REF=fc1f0bf bash tools/deploy-api.sh        # deploy an exact commit
#   DRY_RUN=1 bash tools/deploy-api.sh          # check the host, change nothing
#
# It preserves signing secrets and runtime settings in meetzo-server/.env,
# syncing only APP_VERSION after backing up the file. It never force-resets the
# checkout: a diverged tree on the box is reported, not crushed, because the
# usual cause is an unreviewed hotfix that would otherwise vanish.
# =============================================================================
set -euo pipefail

REPO_DIR="${REPO_DIR:-/opt/meetzo/repo}"
SERVER_DIR="$REPO_DIR/meetzo-server"
SERVICE="${SERVICE:-meetzo.service}"
REF="${REF:-origin/main}"
HEALTH_URL="${HEALTH_URL:-http://127.0.0.1:8080/readyz}"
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

# The build being deployed refuses to start in production without these four,
# so check before restarting instead of discovering it from a crash loop.
missing_keys=""
for key in JWT_SECRET REFRESH_SECRET INTERNAL_SECRET OTP_SECRET; do
  grep -qE "^[[:space:]]*${key}=..*" "$SERVER_DIR/.env" || missing_keys="$missing_keys $key"
done
if [ -n "$missing_keys" ]; then
  die "$SERVER_DIR/.env has no value for:$missing_keys — this build refuses to boot in production rather than sign tokens with the development secret published in the repo. Add the keys to $SERVER_DIR/.env and re-run; the service is still on the previous build until you do."
fi
say "required signing secrets present"

# A deploy run once with `sudo` leaves the checkout owned by root, and the next
# plain-user deploy then dies partway: `npm install` fails on root-owned
# node_modules, `git fetch` fails with "insufficient permission for adding an
# object to repository database .git/objects", or a checkout stops half-applied
# on a root-owned tracked file. All three leave the box running the previous
# build while the tree says something else — and /api/health keeps answering
# 200, which is how that drift hides. Checked before the fetch, so nothing moves.
CURRENT_USER="$(id -un)"
[ -w "$REPO_DIR/.git" ] || die "$REPO_DIR/.git is not writable by $CURRENT_USER. A deploy was run with sudo; fix it: sudo chown -R $CURRENT_USER $REPO_DIR"
for owned in "$REPO_DIR/.git/objects" "$SERVER_DIR/node_modules"; do
  [ -d "$owned" ] || continue
  FOREIGN="$(find "$owned" -maxdepth 3 ! -user "$CURRENT_USER" 2>/dev/null | head -1)"
  if [ -n "$FOREIGN" ]; then
    die "$owned contains files $CURRENT_USER does not own (first one: $FOREIGN). Fix ownership first: sudo chown -R $CURRENT_USER $REPO_DIR"
  fi
done
say "checkout is owned by $CURRENT_USER"

# ---------------------------------------------------------------- 2. the tree
say "git state before deploy"
git --no-pager log --oneline -1 || true
# The generated sitemap is excluded: a web build rewrites its lastmod dates, so
# it is almost always dirty after a build, and it is not an unreviewed hotfix.
# Everything else counts — that is the point of the check.
DIRTY="$(git status --porcelain --untracked-files=no | grep -v 'meetzo-web/public/sitemap.xml' || true)"
if [ -n "$DIRTY" ]; then
  git --no-pager diff --stat
  die "the checkout has uncommitted changes. Commit or stash them first — a deploy that silently discards a hotfix on the box is how production drifts."
fi
if [ -n "$(git status --porcelain --untracked-files=no -- meetzo-web/public/sitemap.xml)" ]; then
  say "note: the generated sitemap is dirty on the box - it will be left as it is"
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
say "copying the live database"
mkdir -p "$BACKUP_DIR"
STAMP="$(date +%Y%m%d-%H%M%S)"

# One SQLite file holds profiles, matches and chat messages. Its path is read
# from the .env the service actually uses rather than guessed, because a copy of
# the wrong file looks exactly like a successful backup.
DB_FILE="$(grep -E '^[[:space:]]*DB_PATH=' "$SERVER_DIR/.env" | tail -1 | cut -d= -f2- | tr -d '"' || true)"
[ -n "$DB_FILE" ] || DB_FILE="$SERVER_DIR/data/meetzo.db"
case "$DB_FILE" in /*) : ;; *) DB_FILE="$SERVER_DIR/$DB_FILE" ;; esac
NAME="$(basename "$DB_FILE")"

if [ -f "$DB_FILE" ]; then
  if command -v sqlite3 >/dev/null; then
    # sqlite's own online backup: consistent while the service keeps writing.
    sqlite3 "$DB_FILE" ".backup '$BACKUP_DIR/$NAME.$STAMP'"
    echo "   $NAME -> $BACKUP_DIR/$NAME.$STAMP (sqlite3 .backup)"
  else
    # A cold copy of a WAL database without its -wal is missing the newest rows,
    # so the sidecars go with it. Install sqlite3 to get a single-file snapshot.
    cp -a "$DB_FILE" "$BACKUP_DIR/$NAME.$STAMP"
    for sidecar in -wal -shm; do
      if [ -f "$DB_FILE$sidecar" ]; then
        cp -a "$DB_FILE$sidecar" "$BACKUP_DIR/$NAME.$STAMP$sidecar"
      fi
    done
    echo "   $NAME -> $BACKUP_DIR/$NAME.$STAMP (+wal/shm; install sqlite3 for a consistent snapshot)"
  fi
else
  say "no database at $DB_FILE — nothing to copy (first boot creates it)"
fi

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

# Prove both historical platform feature-flag table shapes migrate before
# touching the production database.
say "feature flag migration self-test"
(cd "$SERVER_DIR" && npm run --silent test:feature-flag-migration | tail -3)

# Migrations run explicitly, so a failing one stops the script instead of
# crash-looping the service after the restart. AUTO_MIGRATE stays on as a
# second line of defence for a host that boots without this script.
say "applying migrations"
(cd "$SERVER_DIR" && node dist/migrate.mjs)

# The API health endpoint prefers APP_VERSION from .env. Keeping that override
# in sync with the checked-out package prevents a successful rollout from
# continuing to advertise the previous release number.
say "aligning APP_VERSION with the deployed package"
DEPLOY_VERSION="$(node -e 'const fs=require("node:fs");console.log(JSON.parse(fs.readFileSync(process.argv[1],"utf8")).version)' "$SERVER_DIR/package.json")"
if grep -qE '^[[:space:]]*APP_VERSION=' "$SERVER_DIR/.env"; then
  sed -i -E "s/^[[:space:]]*APP_VERSION=.*/APP_VERSION=$DEPLOY_VERSION/" "$SERVER_DIR/.env"
else
  printf '\nAPP_VERSION=%s\n' "$DEPLOY_VERSION" >> "$SERVER_DIR/.env"
fi

# The Google ID-token verifier is the difference between a phone signing in and
# a 401 with "Invalid Google credential", and it is pure computation with its own
# certificates stubbed — so prove it before putting a build that uses it in front
# of users.
say "token verifier self-test"
(cd "$SERVER_DIR" && npm run --silent test:google-token | tail -3)

# The payment signature is the gate that decides whether a client's "I paid"
# claim grants a plan, and the coupon catalogue decides how much is charged.
# Both are pure computation, and after the PayU checkout was removed the
# payment path was left with no coverage at all - so a regression in it would
# take money without access, silently.
say "payment surface self-test"
(cd "$SERVER_DIR" && npm run --silent test:payment-surface | tail -3)

# The discovery ranker decides who the deck shows. It is pure computation with
# an in-memory database, and a wrong deck is the failure nobody reports.
say "discovery ranker self-test"
(cd "$SERVER_DIR" && npm run --silent test:match-rank | tail -3)

# The referral offer is app-only: only an invite applied from the app mints
# the Premium month. That decision is a request header, and a browser can set
# a header - so the gate also checks the request's origin, which it cannot.
# A wrong gate here gives away the product for free.
say "referral platform self-test"
(cd "$SERVER_DIR" && npm run --silent test:referral | tail -3)

# Deleting an account is the promise that the data goes with it, and the
# statements are written by hand. This checks the coverage instead of trusting
# the memory of whoever added the next table.
say "account deletion self-test"
(cd "$SERVER_DIR" && npm run --silent test:account-deletion | tail -3)

# Account erasure must clear private uploads before removing their owner, and
# storage pagination failures must stop deletion rather than leave media behind.
say "account media self-test"
(cd "$SERVER_DIR" && npm run --silent test:account-media | tail -3)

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

# /readyz is the proof a deploy landed and its database, migrations, and media
# storage are usable, so the version it reports has to be
# the version that was just built. Three copies of that number lived
# independently — host APP_VERSION, meetzo-server/package.json, and each client's
# src/lib/version.ts — and they said 2.20.0, 2.19.0 and 2.18.0 at the same time,
# which made "is the new build live?" unanswerable from the outside.
WANT_VERSION="$(node -e 'const fs=require("node:fs");console.log(JSON.parse(fs.readFileSync(process.argv[1],"utf8")).version)' "$SERVER_DIR/package.json")"
GOT_VERSION="$(node -e 'let s="";process.stdin.on("data",d=>s+=d);process.stdin.on("end",()=>{try{console.log(JSON.parse(s).version||"nothing")}catch{console.log("nothing")}})' < /tmp/meetzo-health)"
ENV_VERSION="$(grep -E '^[[:space:]]*APP_VERSION=' "$SERVER_DIR/.env" | tail -1 | cut -d= -f2- | tr -d '"' || true)"
if [ "$GOT_VERSION" != "$WANT_VERSION" ]; then
  die "health reports '$GOT_VERSION' but $SERVER_DIR/package.json is '$WANT_VERSION' (host APP_VERSION='${ENV_VERSION:-unset}'). The new code is running — only what it advertises is wrong. Set APP_VERSION=$WANT_VERSION in $SERVER_DIR/.env and restart, and use the same number in the client version.ts files; node tools/deps-check.cjs checks the repository half of that."
fi
say "version agrees everywhere: health, manifest and APP_VERSION=${ENV_VERSION:-$WANT_VERSION}"

systemctl is-active --quiet "$SERVICE" && say "$SERVICE active"
say "deployed $NOW to production"

# Every deploy snapshots the database and .env before touching the tree, which
# is exactly right until the directory has years of snapshots on the same disk
# as the database. Keep the ten newest of each; the nightly verified backups
# are the long-term copy. Prune by timestamp, not by file: a cold copy also
# wrote -wal/-shm sidecars that must disappear with their database, never on
# their own.
say "pruning old deploy backups (keep 10)"
prune_deploy_sets() {
  local prefix="$1" file stamp
  local -A stamps=()
  while IFS= read -r file; do
    stamp="${file#"$prefix".}"
    stamp="${stamp%%-wal}"
    stamp="${stamp%%-shm}"
    stamps["$stamp"]=1
  done < <(find "$BACKUP_DIR" -maxdepth 1 -type f -name "$prefix.*" -printf '%f\n')
  [ "${#stamps[@]}" -ge 1 ] || return 0
  local sorted=()
  mapfile -t sorted < <(printf '%s\n' "${!stamps[@]}" | sort -r)
  if [ "${#sorted[@]}" -gt 10 ]; then
    for stamp in "${sorted[@]:10}"; do
      find "$BACKUP_DIR" -maxdepth 1 -type f \
        \( -name "$prefix.$stamp" -o -name "$prefix.$stamp-wal" -o -name "$prefix.$stamp-shm" \) -delete
    done
    echo "   $prefix: kept 10 of ${#sorted[@]} snapshots"
  fi
}
prune_deploy_sets "$NAME"
prune_deploy_sets "env"

echo
echo "Optional follow-ups:"
echo "  smoke test            cd $SERVER_DIR && npm run smoke"
echo "  check backup health   cd $SERVER_DIR && node scripts/check-backup.cjs"
echo "  restore drill         cd $SERVER_DIR && node scripts/verify-backup.cjs"
echo "  verify alerting works sudo -u ubuntu systemctl start meetzo-alert@meetzo-backup.service"
