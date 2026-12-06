#!/bin/sh
# Run with the project Python environment and frontend dependencies installed.
set -eu
cd "$(dirname "$0")/.."
. ./dev/local-env.sh
docker compose -f compose.local.yaml up -d --build firebase
curl --silent --show-error --fail --retry 25 --retry-delay 2 --retry-connrefused http://127.0.0.1:19099/ -o /dev/null
.venv/bin/python -m pytest -q --no-cov
./frontend/node_modules/.bin/tsc --project frontend/tsconfig.json --noEmit
CI=true npm --prefix frontend test -- --watchAll=false --runInBand
npm --prefix services/study-answers test
