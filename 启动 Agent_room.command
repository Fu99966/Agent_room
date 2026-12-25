#!/bin/bash
# macOS：在访达里双击这个文件即可启动（第一次可能要右键 → 打开）
cd "$(dirname "$0")" || exit 1
if [ -x "./runtime/bin/node" ]; then
  export PATH="$(pwd)/runtime/bin:$PATH"
  exec node cli.js "$@"
fi
if ! command -v node >/dev/null 2>&1; then
  echo "需要先安装 Node.js 18 或更新版本：https://nodejs.org/"
  echo "安装完成后，再双击这个文件。"
  read -r -p "按回车键关闭…"
  exit 1
fi
exec node cli.js "$@"
