#!/usr/bin/env bash
# Installed on the primary. Send only the exact successfully deployed commit.
set -euo pipefail
sha=${1:?commit SHA required}
[[ $sha =~ ^[0-9a-f]{40}$ ]] || { echo 'Invalid SHA' >&2; exit 2; }
cd /opt/meetzo/repo
[[ $(git rev-parse HEAD) == "$sha" ]] || { echo 'Primary HEAD differs from requested commit' >&2; exit 1; }
git merge-base --is-ancestor "$sha" origin/main || { echo 'Commit is not on main' >&2; exit 1; }
source /etc/meetzo-secondary-deploy.env
: "${SECONDARY_HOST:?}" "${SECONDARY_KEY:?}" "${SECONDARY_KNOWN_HOSTS:?}"
git archive --format=tar "$sha" meetzo-server | ssh -T -i "$SECONDARY_KEY" \
  -o BatchMode=yes -o IdentitiesOnly=yes -o StrictHostKeyChecking=yes \
  -o "UserKnownHostsFile=$SECONDARY_KNOWN_HOSTS" -o ConnectTimeout=15 \
  "ubuntu@$SECONDARY_HOST" "deploy $sha"
