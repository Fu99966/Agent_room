#!/bin/bash
# Linux / macOS: start Agent Room from this folder
cd "$(dirname "$0")" || exit 1
if [ -x "./runtime/bin/node" ]; then
  export PATH="$(pwd)/runtime/bin:$PATH"
  exec node cli.js "$@"
fi
if ! command -v node >/dev/null 2>&1; then
  echo "Need Node.js 18 or newer: https://nodejs.org/"
  exit 1
fi
exec node cli.js "$@"
