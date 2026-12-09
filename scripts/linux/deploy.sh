#!/usr/bin/env bash
# Deploy Needledrop on a Linux host running it as a systemd user unit: pull, test, restart, check /api/health.
#   scripts/linux/deploy.sh            pull + test + restart
#   scripts/linux/deploy.sh --no-pull  test + restart the working tree as it is
# The unit name defaults to app@needledrop (a template unit: WorkingDirectory=%h/apps/%i, ExecStart=node server.js).
# Override with NEEDLEDROP_UNIT=name.service. The port comes from PORT in .env (default 8150).
# Rooms live in memory: a restart drops them, and each host page re-creates its room when it reconnects.
set -euo pipefail
cd "$(dirname "$0")/../.."
unit=${NEEDLEDROP_UNIT:-app@needledrop}
[[ ${1:-} == --no-pull ]] || git pull --ff-only
node --test tests/game.test.mjs >/dev/null || { echo "[deploy] tests failed: not restarting" >&2; exit 1; }
systemctl --user restart "$unit"
port=$(sed -n 's/^PORT=\([0-9]\+\).*/\1/p' .env 2>/dev/null | head -1); port=${port:-8150}
for _ in $(seq 20); do
  sleep 0.5
  if curl -fsS "http://127.0.0.1:$port/api/health" 2>/dev/null | grep -q '"ok":true'; then
    echo "[deploy] live on port $port ($(git log --oneline -1))"; exit 0
  fi
done
echo "[deploy] not answering on port $port: journalctl --user -u $unit" >&2; exit 1
