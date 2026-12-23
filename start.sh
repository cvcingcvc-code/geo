#!/usr/bin/env sh
set -eu
cd "$(dirname "$0")"
node scripts/check-node.mjs
npm ci --no-audit --no-fund
npm run db:migrate
npm run build
exec node scripts/run.mjs
