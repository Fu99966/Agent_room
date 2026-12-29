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
remote_archive_path=""
trap 'rm -f "$key" "$known"' EXIT
printf '%s\n' "$DEPLOY_SSH_KEY" > "$key"
printf '%s\n' "$DEPLOY_KNOWN_HOSTS" > "$known"
chmod 600 "$key" "$known"

ssh_opts=(-i "$key" -o UserKnownHostsFile="$known" -o StrictHostKeyChecking=yes -o IdentitiesOnly=yes)
remote="${DEPLOY_USER}@${DEPLOY_HOST}"

remote_path="$(printf '%q' "$DEPLOY_PATH")"
remote_stage="$(printf '%q' ".deploy-next.${deploy_id}")"

# Resolve a relative DEPLOY_PATH before mktemp and the locked swap. The remote
# script changes into that directory, so a relative archive path would miss.
remote_abs="$(ssh "${ssh_opts[@]}" "$remote" "mkdir -p $remote_path && cd $remote_path && pwd -P")"
if [ -z "$remote_abs" ]; then
  echo "Could not resolve DEPLOY_PATH on the remote host." >&2
  exit 1
fi
remote_path="$(printf '%q' "$remote_abs")"
remote_lock="$(printf '%q' "${remote_abs%/}/.deploy.lock")"

cleanup_remote_archive() {
  if [ -n "${remote_archive_path}" ]; then
    ssh "${ssh_opts[@]}" "$remote" "rm -f $(printf '%q' "$remote_archive_path")" >/dev/null 2>&1 || true
  fi
}
trap 'cleanup_remote_archive; rm -f "$key" "$known"' EXIT

# Create the archive in the deploy directory with mktemp, not in world-writable /tmp.
remote_archive_path="$(ssh "${ssh_opts[@]}" "$remote" "umask 077 && mktemp $(printf '%q' "${remote_abs%/}/.deploy-upload.XXXXXX")")"
if [ -z "$remote_archive_path" ]; then
  echo "Could not create a private deploy archive on the remote host." >&2
  exit 1
fi
remote_archive="$(printf '%q' "$remote_archive_path")"

# Upload the archive first. Live files stay in place until the locked swap.
tar -C "$ROOT" -czf - \
  --exclude .git \
  --exclude data \
  --exclude node_modules \
  --exclude dist-release \
  --exclude dist-desktop \
  --exclude graphify-out \
  cli.js server.js files.js lobby.js package.json LICENSE public skills plugin \
  | ssh "${ssh_opts[@]}" "$remote" "umask 077 && test -f $remote_archive && test ! -L $remote_archive && cat > $remote_archive"

ssh "${ssh_opts[@]}" "$remote" "mkdir -p $remote_path && command -v flock >/dev/null && flock -w 180 $remote_lock bash -s -- $remote_path $remote_archive $remote_stage" <<'REMOTE'
set -euo pipefail
deploy_path="$1"
archive="$2"
stage="$3"
cd "$deploy_path"
prev=.deploy-prev
items=(cli.js server.js files.js lobby.js package.json LICENSE public skills plugin)

if [ ! -f "$archive" ] || [ -L "$archive" ]; then
  echo "Deploy archive is missing or is a symlink." >&2
  exit 1
fi
if [ "$(stat -c '%u' "$archive")" != "$(id -u)" ]; then
  echo "Deploy archive is not owned by the deploy user." >&2
  exit 1
fi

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
# Stop the previous unmanaged room, including a leftover server.js from an
# earlier fallback. Match cwd and the script basename so ./cli.js is included,
# and never signal a recycled pid that is no longer this room.
room_pids() {
  local pid cwd arg base
  for pid in $(ps -eo pid=,args= | awk '$2 ~ /(^|\/)node$/ { print $1 }'); do
    cwd="$(readlink "/proc/${pid}/cwd" 2>/dev/null || true)"
    [ "$cwd" = "$deploy_path" ] || continue
    for arg in $(tr '\0' ' ' < "/proc/${pid}/cmdline" 2>/dev/null); do
      base="${arg##*/}"
      if [ "$base" = "cli.js" ] || [ "$base" = "server.js" ]; then
        printf '%s\n' "$pid"
        break
      fi
    done
  done
}
if [ -f .deploy-room.pid ]; then
  old_pid="$(cat .deploy-room.pid || true)"
  if [ -n "${old_pid}" ] && room_pids | grep -qx "${old_pid}"; then
    kill "${old_pid}" || true
  fi
  rm -f .deploy-room.pid
fi
pids="$(room_pids | tr '\n' ' ')"
if [ -n "${pids}" ]; then
  # shellcheck disable=SC2086
  kill ${pids} || true
fi
for _ in $(seq 1 10); do
  [ -z "$(room_pids)" ] && break
  sleep 1
done
pids="$(room_pids | tr '\n' ' ')"
if [ -n "${pids}" ]; then
  # shellcheck disable=SC2086
  kill -9 ${pids} || true
  sleep 1
fi
if [ -n "$(room_pids)" ]; then
  echo "Previous room processes are still running." >&2
  exit 1
fi
# Close inherited descriptors, including the flock fd, so the room process
# cannot keep .deploy.lock after this deploy exits.
(
  for fd in /proc/self/fd/*; do
    fd="${fd##*/}"
    if [ "$fd" -gt 2 ]; then
      eval "exec ${fd}>&-"
    fi
  done
  # Keep cli.js so a crash restarts server.js. Use a bound domain when the
  # file is actually usable; otherwise accept proxy requests without opening
  # a rotating trycloudflare tunnel.
  if node -e 'const d=JSON.parse(require("fs").readFileSync("data/domain.json","utf8")); process.exit(d && d.domain && (d.id || d.token) ? 0 : 1)'; then
    exec node cli.js --no-open --no-beacon --no-reuse
  fi
  exec node cli.js --no-open --no-beacon --behind-proxy --no-reuse
) >"$deploy_path/.deploy-room.log" 2>&1 &
echo $! >"$deploy_path/.deploy-room.pid"
started=0
for _ in $(seq 1 20); do
  if ! kill -0 "$(cat "$deploy_path/.deploy-room.pid")" 2>/dev/null; then
    echo "Room failed to start. See $deploy_path/.deploy-room.log" >&2
    exit 1
  fi
  if curl -fsS -H 'accept: text/html' "http://127.0.0.1:${AIWS_PORT:-4300}/" | grep -q 'AI 协作空间'; then
    started=1
    break
  fi
  sleep 1
done
if [ "$started" -ne 1 ]; then
  echo "Room process is running, but the local room page did not come up." >&2
  exit 1
fi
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
