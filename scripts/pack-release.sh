#!/bin/bash
# Build a downloadable Agent Room zip.
# Usage:
#   scripts/pack-release.sh                  # source zip, uses the system Node.js
#   scripts/pack-release.sh darwin-arm64     # portable zip with a bundled Node.js
set -euo pipefail

ROOT="$(cd "$(dirname "$0")/.." && pwd)"
VERSION="$(node -p "require('$ROOT/package.json').version")"
PLATFORM="${1:-source}"
NODE_VERSION="${NODE_VERSION:-22.14.0}"
OUT="$ROOT/dist-release"
STAGE="$OUT/stage-$PLATFORM"
NAME="Agent-Room-v${VERSION}-${PLATFORM}"

rm -rf "$STAGE"
mkdir -p "$STAGE/$NAME" "$OUT"

copy_app() {
  local dest="$1"
  tar -C "$ROOT" -cf - \
    --exclude .git \
    --exclude data \
    --exclude node_modules \
    --exclude dist-release \
    --exclude graphify-out \
    --exclude test.js \
    --exclude test-plugin.js \
    cli.js server.js files.js lobby.js package.json LICENSE \
    README.md README.zh-CN.md README.en.md SECURITY.md \
    share.sh "启动 Agent_room.command" "启动 Agent_room.bat" start-agent-room.sh \
    public skills plugin docs \
    | tar -C "$dest" -xf -
  chmod +x "$dest/启动 Agent_room.command" "$dest/start-agent-room.sh" "$dest/cli.js" "$dest/share.sh" || true
}

bundle_node() {
  local platform="$1"
  local dest="$2"
  local url file
  case "$platform" in
    darwin-arm64) file="node-v${NODE_VERSION}-darwin-arm64.tar.gz" ;;
    darwin-x64) file="node-v${NODE_VERSION}-darwin-x64.tar.gz" ;;
    linux-x64) file="node-v${NODE_VERSION}-linux-x64.tar.gz" ;;
    linux-arm64) file="node-v${NODE_VERSION}-linux-arm64.tar.gz" ;;
    win-x64) file="node-v${NODE_VERSION}-win-x64.zip" ;;
    *) echo "unknown platform: $platform" >&2; exit 1 ;;
  esac
  url="https://nodejs.org/dist/v${NODE_VERSION}/${file}"
  echo "Downloading $url"
  curl -fsSL "$url" -o "$OUT/$file"
  mkdir -p "$dest/runtime"
  if [[ "$file" == *.zip ]]; then
    unzip -q "$OUT/$file" -d "$OUT/node-$platform"
    cp "$OUT/node-$platform/node-v${NODE_VERSION}-win-x64/node.exe" "$dest/runtime/node.exe"
  else
    tar -xzf "$OUT/$file" -C "$OUT"
    mkdir -p "$dest/runtime/bin"
    cp "$OUT/node-v${NODE_VERSION}-${platform}/bin/node" "$dest/runtime/bin/node"
    chmod +x "$dest/runtime/bin/node"
  fi
}

copy_app "$STAGE/$NAME"
if [ "$PLATFORM" != "source" ]; then
  bundle_node "$PLATFORM" "$STAGE/$NAME"
fi

(
  cd "$STAGE"
  if command -v zip >/dev/null 2>&1; then
    zip -qry "$OUT/${NAME}.zip" "$NAME"
  else
    node -e "const {execFileSync}=require('child_process'); execFileSync('powershell', ['-NoProfile','-Command', 'Compress-Archive -Path ${NAME} -DestinationPath ${OUT}/${NAME}.zip -Force'], {stdio:'inherit'})"
  fi
)

echo "$OUT/${NAME}.zip"
