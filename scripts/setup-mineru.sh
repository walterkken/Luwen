#!/bin/bash
# 在本机安装 MinerU（本地 PDF 版面解析模型），供 LitReader 的“MinerU 解析”使用。
# 装在 ~/.litreader/mineru-env，不影响系统 Python；模型下载到 ~/.cache（几 GB）。
# 用法：bash scripts/setup-mineru.sh [standard|basic]
set -e
TIER="${1:-standard}"
ENV="$HOME/.litreader/mineru-env"
command -v uv >/dev/null || { echo "需要 uv：brew install uv"; exit 1; }
[ -x "$ENV/bin/python" ] || uv venv --python 3.12 "$ENV"
uv pip install --python "$ENV/bin/python" "mineru[all]>=4.3,<5" "pymupdf>=1.24"
M="$ENV/bin/mineru"
"$M" server start || true
"$M" telemetry disable || true                     # 不上传使用统计
"$ENV/bin/mineru-kit" models download --tier "$TIER"
"$M" config set parse_server.local.mode managed
echo "完成。在 LitReader 设置 → PDF 解析引擎 里选 MinerU。"
