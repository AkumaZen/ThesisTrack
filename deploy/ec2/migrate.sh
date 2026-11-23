#!/usr/bin/env bash
# Apply every web/drizzle/*.sql migration not yet applied to the local database, in order, each in
# its own transaction. Applied files are recorded in public._ec2_migrations.
# Run as the thesis user: bash deploy/ec2/migrate.sh
set -euo pipefail

APP_DIR="${APP_DIR:-/opt/thesistracker/app}"
DATABASE_URL="$(grep -E '^DATABASE_URL=' /etc/thesistracker.env | cut -d= -f2-)"
PSQL=(psql "$DATABASE_URL" -v ON_ERROR_STOP=1 -qtA)

"${PSQL[@]}" -c "create table if not exists public._ec2_migrations (name text primary key, applied_at timestamptz not null default now())"

for file in "$APP_DIR"/web/drizzle/*.sql; do
  name="$(basename "$file")"
  if [ -n "$("${PSQL[@]}" -c "select 1 from public._ec2_migrations where name = '$name'")" ]; then
    continue
  fi
  { echo 'begin;'; sed 's/^--> statement-breakpoint$//' "$file"; echo ';'
    echo "insert into public._ec2_migrations (name) values ('$name');"; echo 'commit;'; } | "${PSQL[@]}"
  echo "Applied $name"
done
echo "Migrations up to date."
