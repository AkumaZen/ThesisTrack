#!/usr/bin/env bash
# One-time data move: Neon -> the VPS Postgres. Run on the VPS as deploy, from /home/deploy/projects/thesistrack:
#   ./scripts/restore-from-neon.sh <baseline> <image-sha>
#     <baseline>   last migration number the Neon database already has, e.g. 0037
#     <image-sha>  a commit whose web image is in GHCR (to record the baseline with migrate.mjs)
# Before running, put Neon's DIRECT connection string (not the -pooler host) in
# /home/deploy/projects/thesistrack/neon.url (chmod 600). This script never prints it. Delete the file afterwards.
#
# Read-only on Neon. On the VPS it refuses to touch a database that already has tables, so it can
# never overwrite production data. It dumps the public and valuation schemas, restores them,
# compares exact row counts for every table on both sides and records the migration baseline.
set -euo pipefail
cd "$(dirname "$0")/.."
BASELINE="${1:?usage: restore-from-neon.sh <baseline e.g. 0037> <image-sha>}"
SHA="${2:?usage: restore-from-neon.sh <baseline e.g. 0037> <image-sha>}"
[[ -f neon.url ]] || { echo "Put the Neon direct connection string in $(pwd)/neon.url first."; exit 1; }
chmod 600 neon.url
PGPASSWORD="$(sed -n 's/^POSTGRES_PASSWORD=//p' .env | tr -d '"'"'"'\r')"
[[ -n "$PGPASSWORD" ]] || { echo "POSTGRES_PASSWORD is missing from .env."; exit 1; }
export PGPASSWORD

compose() { IMAGE_TAG="$SHA" docker compose --env-file .env -f docker-compose.prod.yml "$@"; }
NETWORK=thesistrack_default
TARGET="postgresql://thesis@postgres:5432/thesis"
COUNT_SQL="select table_schema||'.'||table_name, (xpath('/row/c/text()', query_to_xml(format('select count(*) as c from %I.%I', table_schema, table_name), false, true, '')))[1]::text from information_schema.tables where table_schema in ('public','valuation') and table_type='BASE TABLE' order by 1"

neon() { # neon <image> <command...>: run a client command against Neon without echoing the URL
	local image="$1"; shift
	docker run --rm --user "$(id -u):$(id -g)" -v "$PWD/neon.url:/run/neon.url:ro" -v "$PWD/backup:/backup" "$image" \
		sh -c 'url="$(cat /run/neon.url)"; set -- "$@"; exec "$@" "$url"' sh "$@"
}
vps() { # vps <image> <command...>: run a client command against the VPS database
	local image="$1"; shift
	docker run --rm --user "$(id -u):$(id -g)" --network "$NETWORK" -e PGPASSWORD -v "$PWD/backup:/backup" "$image" "$@" "$TARGET"
}

echo "== VPS database"
compose up -d --wait postgres
tables="$(vps postgres:16 psql -Atc "select count(*) from information_schema.tables where table_schema in ('public','valuation')" -d)"
[[ "$tables" == "0" ]] || { echo "The VPS database already has $tables tables. Refusing to restore over it."; exit 1; }

echo "== Neon server version"
major="$(neon postgres:16 psql -Atc 'show server_version_num' -d)"
major="${major:0:2}"
CLIENT="postgres:$(( major > 16 ? major : 16 ))"
echo "Neon is Postgres $major; using $CLIENT client tools."

echo "== dump (public and valuation schemas)"
neon "$CLIENT" pg_dump --format=custom --no-owner --no-acl --schema=public --schema=valuation -f /backup/neon.dump
ls -lh backup/neon.dump

echo "== restore"
vps postgres:16 psql -q -c 'create extension if not exists pg_trgm; create extension if not exists btree_gin;' -d
set +e
docker run --rm --user "$(id -u):$(id -g)" --network "$NETWORK" -e PGPASSWORD -v "$PWD/backup:/backup" "$CLIENT" \
	pg_restore --no-owner --no-acl -d "$TARGET" /backup/neon.dump 2> backup/restore-errors.log
set -e
echo "pg_restore messages (an 'already exists' for schema public or the extensions is expected):"
grep -E 'ERROR|error:' backup/restore-errors.log | head -20 || echo "  none"

echo "== row counts (Neon vs VPS)"
neon "$CLIENT" psql -At -F ' ' -c "$COUNT_SQL" -d > backup/counts-neon.txt
vps postgres:16 psql -At -F ' ' -c "$COUNT_SQL" -d > backup/counts-vps.txt
sort -o backup/counts-neon.txt backup/counts-neon.txt
sort -o backup/counts-vps.txt backup/counts-vps.txt
join -a1 -a2 -e MISSING -o 0,1.2,2.2 backup/counts-neon.txt backup/counts-vps.txt \
	| awk 'BEGIN{bad=0; printf "%-50s %12s %12s\n","table","neon","vps"} {flag=($2==$3)?"":"  <-- differs"; if(flag!="")bad++; printf "%-50s %12s %12s%s\n",$1,$2,$3,flag} END{print (bad? bad" table(s) differ" : "All tables match."); exit bad>0}' \
	| tee backup/counts-compare.txt

echo "== migration baseline through $BASELINE"
compose run --rm migrate node scripts/migrate.mjs --baseline "$BASELINE"
compose run --rm migrate node scripts/migrate.mjs --status
echo "Done. Delete neon.url now: rm $(pwd)/neon.url"
