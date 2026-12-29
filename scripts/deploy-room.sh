#!/bin/bash
# Deploy this checkout to the room.fubob.com host over SSH.
# Required environment:
#   DEPLOY_HOST DEPLOY_USER DEPLOY_PATH DEPLOY_SSH_KEY DEPLOY_KNOWN_HOSTS
set -euo pipefail
ROOT="$(cd "$(dirname "$0")/.." && pwd)"
bash "$ROOT/scripts/check-live-deploy.sh"

: "${DEPLOY_HOST:?DEPLOY_HOST is required}"
: "${DEPLOY_USER:?DEPLOY_USER is required}"
: "${DEPLOY_PATH:?DEPLOY_PATH is required}"
: "${DEPLOY_SSH_KEY:?DEPLOY_SSH_KEY is required}"
: "${DEPLOY_KNOWN_HOSTS:?DEPLOY_KNOWN_HOSTS is required}"

key="$(mktemp)"
known="$(mktemp)"
trap 'rm -f "$key" "$known"' EXIT
printf '%s\n' "$DEPLOY_SSH_KEY" > "$key"
printf '%s\n' "$DEPLOY_KNOWN_HOSTS" > "$known"
chmod 600 "$key" "$known"

ssh_opts=(-i "$key" -o UserKnownHostsFile="$known" -o StrictHostKeyChecking=yes -o IdentitiesOnly=yes)
remote="${DEPLOY_USER}@${DEPLOY_HOST}"

ssh "${ssh_opts[@]}" "$remote" "mkdir -p '$DEPLOY_PATH' && rm -rf '$DEPLOY_PATH/public' '$DEPLOY_PATH/skills' '$DEPLOY_PATH/plugin' && rm -f '$DEPLOY_PATH/cli.js' '$DEPLOY_PATH/server.js' '$DEPLOY_PATH/files.js' '$DEPLOY_PATH/lobby.js' '$DEPLOY_PATH/package.json' '$DEPLOY_PATH/LICENSE'"
tar -C "$ROOT" -czf - \
  --exclude .git \
  --exclude data \
  --exclude node_modules \
  --exclude dist-release \
  --exclude dist-desktop \
  --exclude graphify-out \
  cli.js server.js files.js lobby.js package.json LICENSE public skills plugin \
  | ssh "${ssh_opts[@]}" "$remote" "tar -xzf - -C '$DEPLOY_PATH'"

ssh "${ssh_opts[@]}" "$remote" "cd $(printf '%q' "$DEPLOY_PATH") && bash -s" <<'REMOTE'
set -euo pipefail
if command -v systemctl >/dev/null && systemctl --user cat agent-room >/dev/null 2>&1; then
  systemctl --user restart agent-room
  systemctl --user --quiet is-active agent-room
  echo "Restarted systemd user service agent-room"
  exit 0
fi
# Match the room process by exact argv so this SSH shell is not killed.
pids="$(ps -eo pid=,args= | awk '$2 ~ /(^|\/)node$/ && $3 ~ /(^|\/)cli\.js$/ { print $1 }')"
if [ -n "${pids}" ]; then
  # shellcheck disable=SC2086
  kill ${pids} || true
  sleep 1
fi
nohup node cli.js --no-open --public >/tmp/agent-room-deploy.log 2>&1 &
echo $! >/tmp/agent-room.pid
REMOTE

live_url="${LIVE_URL:-https://room.fubob.com/}"
for _ in $(seq 1 20); do
  if curl -fsSL -H 'accept: text/html' "$live_url" | grep -q 'styles.css'; then
    echo "Deployed to ${remote}:${DEPLOY_PATH}"
    exit 0
  fi
  sleep 2
done
echo "Deploy finished, but ${live_url} did not come back." >&2
exit 1
