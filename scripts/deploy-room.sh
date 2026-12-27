#!/bin/bash
# Deploy this checkout to the room.fubob.com host over SSH.
# Required environment:
#   DEPLOY_HOST DEPLOY_USER DEPLOY_PATH DEPLOY_SSH_KEY
set -euo pipefail
ROOT="$(cd "$(dirname "$0")/.." && pwd)"
bash "$ROOT/scripts/check-live-deploy.sh"

: "${DEPLOY_HOST:?DEPLOY_HOST is required}"
: "${DEPLOY_USER:?DEPLOY_USER is required}"
: "${DEPLOY_PATH:?DEPLOY_PATH is required}"
: "${DEPLOY_SSH_KEY:?DEPLOY_SSH_KEY is required}"

key="$(mktemp)"
trap 'rm -f "$key"' EXIT
printf '%s\n' "$DEPLOY_SSH_KEY" > "$key"
chmod 600 "$key"

ssh_opts=(-i "$key" -o StrictHostKeyChecking=accept-new -o IdentitiesOnly=yes)
remote="${DEPLOY_USER}@${DEPLOY_HOST}"

ssh "${ssh_opts[@]}" "$remote" "mkdir -p '$DEPLOY_PATH'"
tar -C "$ROOT" -czf - \
  --exclude .git \
  --exclude data \
  --exclude node_modules \
  --exclude dist-release \
  --exclude dist-desktop \
  --exclude graphify-out \
  cli.js server.js files.js lobby.js package.json LICENSE public skills plugin \
  | ssh "${ssh_opts[@]}" "$remote" "tar -xzf - -C '$DEPLOY_PATH'"

ssh "${ssh_opts[@]}" "$remote" "cd '$DEPLOY_PATH' && (command -v systemctl >/dev/null && systemctl --user restart agent-room || (pkill -f 'node cli.js' || true; nohup node cli.js --no-open --public >/tmp/agent-room-deploy.log 2>&1 &))"
echo "Deployed to ${remote}:${DEPLOY_PATH}"
