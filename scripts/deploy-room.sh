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
deploy_id="${GITHUB_RUN_ID:-$$}-$(date +%s)"
remote_archive_path="/tmp/agent-room-deploy-${deploy_id}.tgz"
trap 'rm -f "$key" "$known"' EXIT
printf '%s\n' "$DEPLOY_SSH_KEY" > "$key"
printf '%s\n' "$DEPLOY_KNOWN_HOSTS" > "$known"
chmod 600 "$key" "$known"

ssh_opts=(-i "$key" -o UserKnownHostsFile="$known" -o StrictHostKeyChecking=yes -o IdentitiesOnly=yes)
remote="${DEPLOY_USER}@${DEPLOY_HOST}"

remote_path="$(printf '%q' "$DEPLOY_PATH")"
remote_lock="$(printf '%q' "${DEPLOY_PATH%/}/.deploy.lock")"
remote_archive="$(printf '%q' "$remote_archive_path")"
remote_stage="$(printf '%q' ".deploy-next.${deploy_id}")"

cleanup_remote_archive() {
  ssh "${ssh_opts[@]}" "$remote" "rm -f $remote_archive" >/dev/null 2>&1 || true
}
trap 'cleanup_remote_archive; rm -f "$key" "$known"' EXIT

# Upload the archive first. Live files stay in place until the locked swap.
tar -C "$ROOT" -czf - \
  --exclude .git \
  --exclude data \
  --exclude node_modules \
  --exclude dist-release \
  --exclude dist-desktop \
  --exclude graphify-out \
  cli.js server.js files.js lobby.js package.json LICENSE public skills plugin \
  | ssh "${ssh_opts[@]}" "$remote" "cat > $remote_archive"

ssh "${ssh_opts[@]}" "$remote" "mkdir -p $remote_path && command -v flock >/dev/null && flock -w 180 $remote_lock bash -s -- $remote_path $remote_archive $remote_stage" <<'REMOTE'
set -euo pipefail
deploy_path="$1"
archive="$2"
stage="$3"
cd "$deploy_path"
prev=.deploy-prev
items=(cli.js server.js files.js lobby.js package.json LICENSE public skills plugin)

recover_interrupted() {
  if [ ! -d "$prev" ]; then
    return 0
  fi
  for item in "${items[@]}"; do
    if [ ! -e "$item" ] && [ -e "$prev/$item" ]; then
      mv "$prev/$item" "$item"
    fi
  done
  local missing=0
  for item in "${items[@]}"; do
    if [ ! -e "$item" ]; then
      missing=1
    fi
  done
  if [ "$missing" -eq 0 ]; then
    rm -rf "$prev"
    return 0
  fi
  echo "Interrupted deploy left an incomplete live tree." >&2
  exit 1
}

restore() {
  for item in "${items[@]}"; do
    if [ -e "$prev/$item" ]; then
      rm -rf "$item"
      mv "$prev/$item" "$item"
    fi
  done
}

recover_interrupted

rm -rf "$stage"
mkdir -p "$stage"
tar -xzf "$archive" -C "$stage"
rm -f "$archive"

for item in "${items[@]}"; do
  if [ ! -e "$stage/$item" ]; then
    echo "Staged deploy is missing $item" >&2
    rm -rf "$stage"
    exit 1
  fi
done

rm -rf "$prev"
mkdir -p "$prev"
trap restore EXIT
for item in "${items[@]}"; do
  if [ -e "$item" ]; then
    mv "$item" "$prev/$item"
  fi
done
for item in "${items[@]}"; do
  mv "$stage/$item" "$item"
done
trap - EXIT
rm -rf "$prev" "$stage"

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
