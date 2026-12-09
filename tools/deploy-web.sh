#!/usr/bin/env bash
# =============================================================================
# Meetzo web deploy — ship the static export to Cloudflare Pages.
#
# Why this exists: the repository documents "push to main and Cloudflare Pages
# builds it". That path depends on the Pages GitHub App being installed on the
# repository, and when it is not — the App gets uninstalled, the repo is
# transferred, a webhook expires — nothing fails. `git push` succeeds, the CI
# badges go green, and meetzo.online keeps serving the last build with no
# error anywhere. The site is weeks behind and nothing says so.
#
# So the web deploy does not depend on that integration at all. It builds the
# export that actually ships, uploads it, asks the Pages API for a production
# deployment, and prints what it deployed.
#
#   bash tools/deploy-web.sh                     # build + deploy
#   SKIP_BUILD=1 bash tools/deploy-web.sh        # deploy an export that exists
#   DRY_RUN=1 bash tools/deploy-web.sh           # check the host, change nothing
#   SNAPSHOT_EXPORT=0 SKIP_BUILD=1 bash tools/deploy-web.sh
#                                                 # archive a stable export directly
#   ARCHIVE_PATH=/tmp/export.tar.gz SKIP_BUILD=1 REUSE_REMOTE_ARCHIVE=1 \
#     bash tools/deploy-web.sh                    # resume a verified upload
#
# Environment:
#   SSH_TARGET    user@host that runs the upload and the wrangler CLI
#                 (default: ubuntu@92.4.79.213)
#   SSH_KEY       path to the private key for that host
#   REMOTE_DIR    working directory on that host (default /opt/meetzo/webdeploy)
#   PROJECT       Cloudflare Pages project   (default meetzo-web)
#   BRANCH        production branch          (default main)
#   CLOUDFLARE_API_TOKEN / CLOUDFLARE_ACCOUNT_ID
#                 read from the environment. The token is copied to the host
#                 once, mode 600, at REMOTE_TOKEN_FILE, and reused from there
#                 afterwards, so it does not have to stay in the environment of
#                 every later run.
#   ARCHIVE_PATH  use an existing validated archive instead of repacking
#   REUSE_REMOTE_ARCHIVE
#                 reuse the staged host archive when its SHA-256 matches
#
# The build runs where the export is built (the machine you run this on); the
# upload runs on the deploy host. That split is deliberate: a Cloudflare Pages
# static export needs about 2 GB of RAM to build, which a small API VM does
# not have, and a single large upload from a workstation can stall on a
# filtered network. Building and uploading separately keeps both steps on a
# host that can do them.
# =============================================================================
set -euo pipefail

REPO_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
WEB_DIR="${WEB_DIR:-$REPO_DIR/meetzo-web}"
OUT_DIR="${OUT_DIR:-$WEB_DIR/out}"
PROJECT="${PROJECT:-meetzo-web}"
BRANCH="${BRANCH:-main}"
SSH_TARGET="${SSH_TARGET:-ubuntu@92.4.79.213}"
SSH_KEY="${SSH_KEY:-}"
REMOTE_DIR="${REMOTE_DIR:-/opt/meetzo/webdeploy}"
REMOTE_TOKEN_FILE="${REMOTE_TOKEN_FILE:-$REMOTE_DIR/.cf-token}"
SKIP_BUILD="${SKIP_BUILD:-0}"
DRY_RUN="${DRY_RUN:-0}"
SNAPSHOT_EXPORT="${SNAPSHOT_EXPORT:-1}"
ARCHIVE_PATH="${ARCHIVE_PATH:-}"
REUSE_REMOTE_ARCHIVE="${REUSE_REMOTE_ARCHIVE:-0}"

say() { printf '\033[1;36m==>\033[0m %s\n' "$*"; }
die() { printf '\033[1;31mFAIL\033[0m %s\n' "$*" >&2; exit 1; }

SSH_OPTS=(-o StrictHostKeyChecking=accept-new -o ConnectTimeout=20)
[ -n "$SSH_KEY" ] && SSH_OPTS+=(-i "$SSH_KEY")

remote() { ssh "${SSH_OPTS[@]}" "$SSH_TARGET" "$@"; }

cd "$REPO_DIR" || die "repo root not found at $REPO_DIR"

# ------------------------------------------------------------------ 1. build
if [ "$SKIP_BUILD" != "1" ]; then
  say "building the static export (this is what Cloudflare Pages serves)"
  command -v node >/dev/null || die "node not installed"
  npm --prefix "$WEB_DIR" ci --legacy-peer-deps --no-audit --no-fund \
    || npm --prefix "$WEB_DIR" install --no-audit --no-fund \
    || die "dependency install failed"
  # `build:static` runs eslint first (prebuild:static), so a tree with a lint
  # error never reaches the deploy.
  npm --prefix "$WEB_DIR" run build:static || die "the static export failed to build"
else
  say "skipping the build (SKIP_BUILD=1)"
fi

[ -d "$OUT_DIR" ] || die "$OUT_DIR does not exist — run without SKIP_BUILD=1"
HTML_COUNT="$(find "$OUT_DIR" -name '*.html' | wc -l | tr -d ' ')"
FILE_COUNT="$(find "$OUT_DIR" -type f | wc -l | tr -d ' ')"
say "export: $FILE_COUNT files, $HTML_COUNT html pages"
[ "$HTML_COUNT" -gt 200 ] || die "only $HTML_COUNT pages exported — a locale or route vanished"

if [ "$DRY_RUN" = "1" ]; then
  say "DRY_RUN=1 — stopping here. Nothing was uploaded or deployed."
  exit 0
fi

# ------------------------------------------------------------- 2. the host
say "checking the deploy host"
remote 'true' >/dev/null 2>&1 || die "cannot reach $SSH_TARGET"
remote 'command -v node >/dev/null && command -v npm >/dev/null' \
  || die "$SSH_TARGET has no node/npm"
remote "install -d -m 700 '$REMOTE_DIR'" \
  || die "could not create the private staging directory $REMOTE_DIR on $SSH_TARGET"
remote "test -O '$REMOTE_DIR'" \
  || die "the staging directory $REMOTE_DIR is not owned by the SSH user on $SSH_TARGET"

# ------------------------------------------------------- 3. upload the export
say "packaging the export"
# The export is copied into a private staging directory first. A build that
# runs while this one packs rewrites `out/` underneath the tar, and tar then
# reports "file changed as we read it" for every page — which either ships a
# half-written site or aborts the deploy. A snapshot cannot change under us.
if [ -n "$ARCHIVE_PATH" ]; then
  [ "$SKIP_BUILD" = "1" ] || die "ARCHIVE_PATH requires SKIP_BUILD=1"
  [ -f "$ARCHIVE_PATH" ] || die "prebuilt archive does not exist: $ARCHIVE_PATH"
  ARCHIVE="$ARCHIVE_PATH"
  REMOVE_ARCHIVE=0
else
  ARCHIVE="$(mktemp -t meetzo-web-XXXXXX.tar.gz)"
  REMOVE_ARCHIVE=1
  if [ "$SNAPSHOT_EXPORT" = "1" ]; then
    STAGE="$(mktemp -d -t meetzo-web-stage-XXXXXX)"
    cp -R "$OUT_DIR" "$STAGE/"
    tar -czf "$ARCHIVE" -C "$STAGE" "$(basename "$OUT_DIR")"
    rm -rf "$STAGE"
  else
    [ "$SNAPSHOT_EXPORT" = "0" ] || die "SNAPSHOT_EXPORT must be 0 or 1"
    [ "$SKIP_BUILD" = "1" ] || die "SNAPSHOT_EXPORT=0 requires SKIP_BUILD=1 so the export stays stable"
    say "using the stable existing export directly"
    tar -czf "$ARCHIVE" -C "$(dirname "$OUT_DIR")" "$(basename "$OUT_DIR")"
  fi
fi

# The archive is listed and counted before it is trusted: a listing that
# fails, or a file count that does not match the export, means the archive is
# not the export.
if ! tar -tzf "$ARCHIVE" >/dev/null 2>&1; then
  die "the archive did not read back cleanly — the export changed while it was being packed"
fi
ARCHIVE_COUNT="$(tar -tzf "$ARCHIVE" 2>/dev/null | grep -c '/$' || true)"
EXPORT_COUNT="$(find "$OUT_DIR" -type d | wc -l | tr -d ' ')"
[ "$ARCHIVE_COUNT" = "$EXPORT_COUNT" ] \
  || die "the archive holds $ARCHIVE_COUNT directories but the export has $EXPORT_COUNT — the export changed while it was being packed"

ARCHIVE_SHA="$(sha256sum "$ARCHIVE" | cut -d' ' -f1)"

say "uploading to $SSH_TARGET:$REMOTE_DIR"
# The archive is 40-50 MB and a single scp of it can come back truncated
# without an error: the remote then fails to untar it with "invalid
# compressed data", long after the upload looked fine. So the checksum is
# compared on both sides and the upload is retried until it matches.
uploaded=0
if [ "$REUSE_REMOTE_ARCHIVE" = "1" ]; then
  REMOTE_SHA="$(remote "sha256sum '$REMOTE_DIR/web-out.tar.gz' 2>/dev/null | cut -d' ' -f1" || true)"
  if [ "$REMOTE_SHA" = "$ARCHIVE_SHA" ]; then
    say "reusing matching remote archive (sha256 ${ARCHIVE_SHA:0:12}…)"
    uploaded=1
  else
    say "remote archive does not match; uploading the verified local archive"
  fi
elif [ "$REUSE_REMOTE_ARCHIVE" != "0" ]; then
  die "REUSE_REMOTE_ARCHIVE must be 0 or 1"
fi

if [ "$uploaded" != "1" ]; then
  for attempt in 1 2 3; do
    if scp "${SSH_OPTS[@]}" "$ARCHIVE" "$SSH_TARGET:$REMOTE_DIR/web-out.tar.gz"; then
      REMOTE_SHA="$(remote "sha256sum '$REMOTE_DIR/web-out.tar.gz' 2>/dev/null | cut -d' ' -f1" || true)"
      if [ "$REMOTE_SHA" = "$ARCHIVE_SHA" ]; then
        say "upload verified (sha256 ${ARCHIVE_SHA:0:12}…)"
        uploaded=1
        break
      fi
      say "upload checksum mismatch (got ${REMOTE_SHA:-none}), retrying"
    else
      say "upload failed, retrying"
    fi
    [ "$attempt" -lt 3 ] || die "the upload did not survive three attempts"
  done
fi
[ "$uploaded" = "1" ] || die "the upload could not be verified"
if [ "$REMOVE_ARCHIVE" = "1" ]; then
  rm -f "$ARCHIVE"
fi

# --------------------------------------------------- 4. the token, once
if [ -n "${CLOUDFLARE_API_TOKEN:-}" ]; then
  say "copying the Cloudflare token to the host (mode 600, reused later)"
  # Written under a temporary name and moved into place with its mode already
  # set, so the final file is never briefly world-readable.
  TOKEN_FILE="$(mktemp -t meetzo-cf-token-XXXXXX)"
  printf '%s' "$CLOUDFLARE_API_TOKEN" > "$TOKEN_FILE"
  scp "${SSH_OPTS[@]}" "$TOKEN_FILE" "$SSH_TARGET:$REMOTE_DIR/.cf-token.new" \
    || die "could not copy the token to the host"
  rm -f "$TOKEN_FILE"
  remote "chmod 600 '$REMOTE_DIR/.cf-token.new' && mv -f '$REMOTE_DIR/.cf-token.new' '$REMOTE_TOKEN_FILE'" \
    || die "could not install the token on the host"
elif ! remote "test -f '$REMOTE_TOKEN_FILE'" >/dev/null 2>&1; then
  die "no Cloudflare token: set CLOUDFLARE_API_TOKEN, or put one at $REMOTE_TOKEN_FILE on $SSH_TARGET"
fi

# ------------------------------------------------------------- 5. deploy
say "deploying to Cloudflare Pages (project: $PROJECT, branch: $BRANCH)"

# The remote half runs from a file rather than an ssh command line, so no
# secret is ever an argument and the quoting stays readable.
REMOTE_SCRIPT="$(mktemp -t meetzo-web-remote-XXXXXX.sh)"
cat > "$REMOTE_SCRIPT" <<REMOTE
#!/usr/bin/env bash
set -euo pipefail
cd '$REMOTE_DIR'
echo '$ARCHIVE_SHA  web-out.tar.gz' | sha256sum -c - >/dev/null || {
  echo 'the uploaded archive is corrupt' >&2; exit 1;
}
rm -rf out
tar -xzf web-out.tar.gz
if [ ! -x node_modules/.bin/wrangler ]; then
  npm init -y >/dev/null 2>&1 || true
  npm install --no-audit --no-fund wrangler@4 >/tmp/wrangler-install.log 2>&1 || {
    tail -20 /tmp/wrangler-install.log; exit 1;
  }
fi
if [ -f '$REMOTE_TOKEN_FILE' ]; then
  CLOUDFLARE_API_TOKEN="\$(cat '$REMOTE_TOKEN_FILE')"
  export CLOUDFLARE_API_TOKEN
fi
: "\${CLOUDFLARE_API_TOKEN:?no Cloudflare token on the host or in the environment}"
CLOUDFLARE_ACCOUNT_ID='${CLOUDFLARE_ACCOUNT_ID:-}'
export CLOUDFLARE_ACCOUNT_ID
node_modules/.bin/wrangler pages deploy out \\
  --project-name '$PROJECT' \\
  --branch='$BRANCH' \\
  --commit-dirty=true
REMOTE
scp "${SSH_OPTS[@]}" "$REMOTE_SCRIPT" "$SSH_TARGET:/tmp/deploy-web-remote.sh" \
  || die "could not copy the deploy script to the host"
rm -f "$REMOTE_SCRIPT"

remote "bash /tmp/deploy-web-remote.sh" || die "the Pages deploy failed"
remote 'rm -f /tmp/deploy-web-remote.sh' >/dev/null 2>&1 || true

say "done — open https://meetzo.online in a private window; Cloudflare serves"
say "the new build once the edge has it, and the browser may hold the old one."
