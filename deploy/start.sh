#!/bin/sh
set -eu
if [ "${DARKLABS_DEMO:-0}" != 0 ]; then
  echo "The deployment image cannot run in demo mode." >&2
  exit 1
fi
node --import tsx src/ops/check.ts
exec "$@"
