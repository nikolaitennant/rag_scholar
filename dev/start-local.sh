#!/bin/sh
set -eu
cd "$(dirname "$0")/.."
if [ "${1:-}" != "--legacy-stack" ]; then
    exec node dev/start-workspace.cjs
fi
. ./dev/local-env.sh

docker compose -f compose.local.yaml up -d --build
base_model=$(awk '$1 == "FROM" { print $2; exit }' dev/Modelfile)
docker compose -f compose.local.yaml exec -T ollama ollama show "$base_model" >/dev/null 2>&1 ||
    docker compose -f compose.local.yaml exec -T ollama ollama pull "$base_model"
docker compose -f compose.local.yaml exec -T ollama sh -c 'cat > /tmp/library.Modelfile && ollama create rag-scholar-local -f /tmp/library.Modelfile' < dev/Modelfile
if [ ! -x .venv/bin/python ]; then uv venv --python 3.11 .venv; fi
uv pip install --python .venv/bin/python -e ".[hosted]"
.venv/bin/python dev/bundle-encoder.py "$RAG_ENCODER_DIR"
npm ci --prefix frontend --legacy-peer-deps --no-audit --no-fund
.venv/bin/uvicorn rag_scholar.main:app --reload --reload-dir src --host 127.0.0.1 --port 8000 &
api_pid=$!
trap 'kill "$api_pid" 2>/dev/null || true' EXIT
trap 'exit 130' INT TERM
npm start --prefix frontend
