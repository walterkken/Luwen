#!/bin/bash
# 在 Finder 里双击即可启动 LitReader（第一次会自动安装依赖）
cd "$(dirname "$0")"
if [ ! -d node_modules/electron/dist ]; then
  echo "第一次运行：安装依赖（约 100 MB）…"
  npm install || { echo "npm install 失败，请检查网络"; read -n 1; exit 1; }
fi
npm start
