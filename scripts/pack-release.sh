#!/bin/bash
# Build a downloadable Agent Room zip.
# Usage:
#   scripts/pack-release.sh                  # source zip, uses the system Node.js
#   scripts/pack-release.sh darwin-arm64     # portable zip with a bundled Node.js
set -euo pipefail

ROOT="$(cd "$(dirname "$0")/.." && pwd)"
cd "$ROOT"
VERSION="$(node -p "require('./package.json').version")"
PLATFORM="${1:-source}"
NODE_VERSION="${NODE_VERSION:-22.14.0}"
OUT="$ROOT/dist-release"
STAGE="$OUT/stage-$PLATFORM"
NAME="Agent-Room-v${VERSION}-${PLATFORM}"

win_path() {
  if command -v cygpath >/dev/null 2>&1; then
    cygpath -w "$1"
  else
    printf '%s\n' "$1"
  fi
}

extract_zip() {
  local archive="$1"
  local dest="$2"
  mkdir -p "$dest"
  if command -v unzip >/dev/null 2>&1; then
    unzip -q "$archive" -d "$dest"
  elif tar -tf "$archive" >/dev/null 2>&1; then
    tar -xf "$archive" -C "$dest"
  else
    powershell -NoProfile -Command "Expand-Archive -LiteralPath '$(win_path "$archive")' -DestinationPath '$(win_path "$dest")' -Force"
  fi
}

is_zip() {
  node -e "const fs=require('fs'); const b=fs.readFileSync(process.argv[1]); process.exit(b.length>=2 && b[0]===0x50 && b[1]===0x4b ? 0 : 1)" "$1"
}

make_zip() {
  local srcdir="$1"
  local destzip="$2"
  rm -f "$destzip"
  if command -v zip >/dev/null 2>&1; then
    (cd "$srcdir" && zip -qry "$destzip" "$NAME")
  else
    powershell -NoProfile -Command "Compress-Archive -Path '$(win_path "$srcdir/$NAME")' -DestinationPath '$(win_path "$destzip")' -Force"
  fi
  if ! is_zip "$destzip"; then
    echo "release archive is not a zip: $destzip" >&2
    exit 1
  fi
}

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
  local url file extracted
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
    extract_zip "$OUT/$file" "$OUT/node-$platform"
    extracted="$OUT/node-$platform/node-v${NODE_VERSION}-win-x64"
    cp -R "$extracted"/. "$dest/runtime/"
  else
    tar -xzf "$OUT/$file" -C "$OUT"
    extracted="$OUT/node-v${NODE_VERSION}-${platform}"
    cp -R "$extracted"/. "$dest/runtime/"
    chmod +x "$dest/runtime/bin/node" "$dest/runtime/bin/npm" "$dest/runtime/bin/npx" || true
  fi
}

copy_app "$STAGE/$NAME"
if [ "$PLATFORM" != "source" ]; then
  bundle_node "$PLATFORM" "$STAGE/$NAME"
fi

make_zip "$STAGE" "$OUT/${NAME}.zip"
echo "$OUT/${NAME}.zip"
