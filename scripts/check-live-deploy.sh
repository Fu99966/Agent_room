#!/bin/bash
# Refuse to replace room.fubob.com when the live site is newer than this checkout.
set -euo pipefail
LIVE_URL="${LIVE_URL:-https://room.fubob.com/}"
ROOT="$(cd "$(dirname "$0")/.." && pwd)"
live="$(curl -fsSL -H 'accept: text/html' "$LIVE_URL")"
local_index="$(cat "$ROOT/public/index.html")"

live_ver="$(printf '%s' "$live" | sed -n 's/.*styles\.css?v=\([0-9][0-9]*\).*/\1/p' | head -1)"
local_ver="$(printf '%s' "$local_index" | sed -n 's/.*styles\.css?v=\([0-9][0-9]*\).*/\1/p' | head -1)"

if [ -z "$live_ver" ] || [ -z "$local_ver" ]; then
  echo "Could not read the UI version from the live site or this checkout." >&2
  exit 1
fi

if [ "$live_ver" -gt "$local_ver" ]; then
  echo "Live site UI is v${live_ver}, this checkout is v${local_ver}." >&2
  echo "Refusing to deploy, because that would replace the newer room.fubob.com pages." >&2
  exit 2
fi

echo "Live UI v${live_ver} is not newer than this checkout v${local_ver}."
