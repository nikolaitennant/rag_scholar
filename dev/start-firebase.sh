#!/bin/sh
set -eu
set -- emulators:start --config /app/firebase.json --project demo-rag-scholar --only auth,firestore,storage --export-on-exit=/data/state
if [ -f /data/state/firebase-export-metadata.json ]; then
  set -- "$@" --import=/data/state
fi
exec firebase "$@"
