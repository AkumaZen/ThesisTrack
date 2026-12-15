#!/usr/bin/env bash
# deploy.sh <commit-sha> [--drill] [--allow-empty]
# Runs on the VPS as user deploy, from /home/deploy/projects/thesistrack (GitHub Actions copies it here and calls it
# after logging in to GHCR). Steps: pull the commit's images, start Postgres, apply migrations,
# start the new version, then wait for /api/health to report that commit. If it never does, put
# the previous version back and fail. --drill makes the new web container fail on purpose to
# prove the rollback works. --allow-empty lets the migrations build a fresh schema on an empty
# database (first start without imported data); without it an empty database stops the deploy.
set -euo pipefail
cd "$(dirname "$0")"

NEW="${1:?usage: deploy.sh <commit-sha> [--drill] [--allow-empty]}"
shift
DRILL=""
ALLOW_EMPTY=0
for arg in "$@"; do
	case "$arg" in
		--drill) DRILL="--drill" ;;
		--allow-empty) ALLOW_EMPTY=1 ;;
		*) echo "unknown option $arg"; exit 2 ;;
	esac
done
HEALTH_URL="${HEALTH_URL:-http://127.0.0.1/api/health}"
HEALTH_TRIES="${HEALTH_TRIES:-40}"   # x 3 s = 2 minutes
PREV="$(sed -n 's/^IMAGE_TAG=//p' release.env 2>/dev/null || true)"

[[ -f .env ]] || { echo "Missing /home/deploy/projects/thesistrack/.env (see deploy/README.md)."; exit 1; }

compose() { docker compose --env-file .env --env-file release.env -f docker-compose.prod.yml "$@"; }
set_release() { printf 'IMAGE_TAG=%s\n' "$1" > release.env; }
log() { echo "[deploy $(date -u '+%H:%M:%S')] $*"; }

healthy() {
	local want="${1:0:7}" body
	for ((i = 1; i <= HEALTH_TRIES; i++)); do
		if body="$(curl -fsS -m 5 "$HEALTH_URL" 2>/dev/null)" && [[ "$body" == *"\"commit\":\"$want\""* ]]; then
			log "healthy: $body"
			return 0
		fi
		sleep 3
	done
	return 1
}

log "deploying ${NEW:0:7} (previous: ${PREV:-none})"
set_release "$NEW"
compose pull --quiet postgres caddy web concall cron   # migrate uses the web image

compose up -d --wait postgres
log "applying migrations"
if ! compose run --rm -e MIGRATE_ALLOW_EMPTY="$ALLOW_EMPTY" migrate || ! compose run --rm migrate node scripts/db-roles.mjs; then
	log "migrations or role setup failed; the running version was not touched"
	[[ -n "$PREV" ]] && set_release "$PREV"
	exit 1
fi

files=(-f docker-compose.prod.yml)
if [[ "$DRILL" == "--drill" ]]; then
	log "ROLLBACK DRILL: starting a web container that fails on purpose"
	files+=(-f docker-compose.drill.yml)
fi
docker compose --env-file .env --env-file release.env "${files[@]}" up -d --remove-orphans
compose exec -T caddy caddy reload --config /etc/caddy/Caddyfile >/dev/null 2>&1 || true

if healthy "$NEW"; then
	log "deploy of ${NEW:0:7} succeeded"
	# Keep the images of this and the previous release (for rollback); drop older ones.
	docker images --format '{{.Repository}}:{{.Tag}}' | grep '^ghcr.io/akumazen/thesistrack-' \
		| grep -v -e ":$NEW\$" ${PREV:+-e ":$PREV\$"} | xargs -r docker rmi >/dev/null 2>&1 || true
	docker image prune -f >/dev/null 2>&1 || true
	exit 0
fi

log "new version did not become healthy; last web log lines:"
compose logs --tail 40 web || true
if [[ -z "$PREV" ]]; then
	log "no previous release to roll back to"
	exit 1
fi
log "rolling back to ${PREV:0:7}"
set_release "$PREV"
compose up -d --remove-orphans
if healthy "$PREV"; then
	log "rolled back to ${PREV:0:7}; it is healthy"
else
	log "ROLLBACK ALSO UNHEALTHY - check ./dc ps and ./dc logs web"
fi
exit 1
