#!/usr/bin/env bash
# Deploy the current checkout on the EC2 box: pull, install, build (ADAPTER=node), restart, health
# check. The previous build is kept in web/build.prev and restored automatically if the health
# check fails. Run as the "thesis" user: bash deploy/ec2/deploy.sh [branch | 40-character commit SHA]
# (default: master). CI passes the exact SHA it tested, so that commit is the one deployed.
# Manual rollback: bash deploy/ec2/deploy.sh --rollback
set -euo pipefail

APP_DIR="${APP_DIR:-/opt/thesistracker/app}"
ARG="${1:-master}"
HEALTH_URL="${HEALTH_URL:-http://127.0.0.1:3000/api/health}"
COMMIT_ENV="${COMMIT_ENV:-/opt/thesistracker/commit.env}"
WEB="$APP_DIR/web"

restart() { sudo systemctl restart thesistracker; }

healthy() {
  for _ in $(seq 1 30); do
    if curl -fsS --max-time 5 "$HEALTH_URL" >/dev/null 2>&1; then return 0; fi
    sleep 2
  done
  return 1
}

swap_back() {
  rm -rf "$WEB/build.failed"
  mv "$WEB/build" "$WEB/build.failed"
  mv "$WEB/build.prev" "$WEB/build"
  restart
}

cd "$APP_DIR"

if [ "$ARG" = "--rollback" ]; then
  [ -d "$WEB/build.prev" ] || { echo "No build.prev to roll back to." >&2; exit 1; }
  swap_back
  healthy && echo "Rolled back." || { echo "Rolled back but health check failed." >&2; exit 1; }
  exit 0
fi

git fetch --prune origin
if [[ "$ARG" =~ ^[0-9a-f]{40}$ ]]; then
  git checkout --force --detach "$ARG"
else
  git checkout "$ARG"
  git reset --hard "origin/$ARG"
fi
SHA="$(git rev-parse --short=7 HEAD)"

cd "$WEB"
npm ci
# Keep the running build until the new one has built.
rm -rf build.prev
[ -d build ] && mv build build.prev
if ! ADAPTER=node npm run build; then
  echo "Build failed, restoring the previous build." >&2
  rm -rf build
  [ -d build.prev ] && mv build.prev build
  exit 1
fi

# The Master Tracker runs services/concall/internal.py; keep its venv current.
if [ -f ../services/concall/requirements.txt ]; then
  [ -d ../services/concall/.venv ] || python3 -m venv ../services/concall/.venv
  ../services/concall/.venv/bin/pip install --quiet -r ../services/concall/requirements.txt
fi

echo "GIT_COMMIT=$SHA" > "$COMMIT_ENV"
restart
if healthy; then
  echo "Deployed $SHA, healthy."
elif [ -d build.prev ]; then
  echo "Health check failed, rolling back." >&2
  swap_back
  healthy && echo "Rolled back to previous build." >&2
  exit 1
else
  echo "Health check failed and there is no previous build." >&2
  exit 1
fi
