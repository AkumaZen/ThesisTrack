#!/usr/bin/env bash
# One-time setup of a fresh Ubuntu 24.04 EC2 box: Postgres 18 (localhost only), Node 24, nginx,
# Python, swap, the "thesis" user, the app checkout and the systemd units. Safe to re-run.
# Run as the ubuntu user: sudo bash setup.sh [branch]
# Afterwards: fill /etc/thesistracker.env, then run deploy.sh as the thesis user.
set -euo pipefail

BRANCH="${1:-master}"
REPO="https://github.com/AkumaZen/ThesisTrack.git"
APP=/opt/thesistracker/app
export DEBIAN_FRONTEND=noninteractive

# Swap: npm run build peaks near 2 GB.
if ! swapon --show | grep -q /swapfile; then
  fallocate -l 2G /swapfile && chmod 600 /swapfile && mkswap /swapfile && swapon /swapfile
  grep -q '^/swapfile' /etc/fstab || echo '/swapfile none swap sw 0 0' >> /etc/fstab
fi

apt-get update -q
apt-get install -yq ca-certificates curl gnupg git nginx python3-venv python3-pip certbot python3-certbot-nginx unattended-upgrades

# Postgres 18 from the PGDG repository (Ubuntu 24.04 ships 16).
if ! command -v /usr/lib/postgresql/18/bin/postgres >/dev/null; then
  install -d /usr/share/postgresql-common/pgdg
  curl -fsSL https://www.postgresql.org/media/keys/ACCC4CF8.asc -o /usr/share/postgresql-common/pgdg/apt.postgresql.org.asc
  echo "deb [signed-by=/usr/share/postgresql-common/pgdg/apt.postgresql.org.asc] https://apt.postgresql.org/pub/repos/apt noble-pgdg main" > /etc/apt/sources.list.d/pgdg.list
  apt-get update -q
  apt-get install -yq postgresql-18
fi

# Node 24 LTS (Vercel runs nodejs24.x).
if ! node --version 2>/dev/null | grep -q '^v24'; then
  curl -fsSL https://deb.nodesource.com/setup_24.x | bash -
  apt-get install -yq nodejs
fi

id thesis >/dev/null 2>&1 || useradd --system --create-home --shell /bin/bash thesis
install -d -o thesis -g thesis /opt/thesistracker
[ -d "$APP/.git" ] || sudo -u thesis git clone "$REPO" "$APP"
sudo -u thesis git -C "$APP" fetch --prune origin
sudo -u thesis git -C "$APP" checkout "$BRANCH"
sudo -u thesis git -C "$APP" reset --hard "origin/$BRANCH"

# Database: role and database "thesis", password kept in /etc/thesistracker.env only.
ENV_FILE=/etc/thesistracker.env
if [ ! -f "$ENV_FILE" ]; then
  install -m 640 -o root -g thesis "$APP/deploy/ec2/thesistracker.env.example" "$ENV_FILE"
fi
if grep -q 'thesis:CHANGE_ME@' "$ENV_FILE"; then
  PW="$(openssl rand -hex 24)"
  sed -i "s/thesis:CHANGE_ME@/thesis:${PW}@/" "$ENV_FILE"
  if sudo -u postgres psql -tAc "select 1 from pg_roles where rolname='thesis'" | grep -q 1; then
    sudo -u postgres psql -qc "alter role thesis with login password '${PW}'"
  else
    sudo -u postgres psql -qc "create role thesis with login password '${PW}'"
  fi
fi
sudo -u postgres psql -tAc "select 1 from pg_database where datname='thesis'" | grep -q 1 \
  || sudo -u postgres createdb -O thesis thesis

echo 'thesis ALL=(root) NOPASSWD: /usr/bin/systemctl restart thesistracker' > /etc/sudoers.d/thesistracker
chmod 440 /etc/sudoers.d/thesistracker

cd "$APP/deploy/ec2"
cp thesistracker.service cron-*.service cron-*.timer /etc/systemd/system/
systemctl daemon-reload
systemctl enable thesistracker cron-sector-rotation.timer cron-alerts.timer cron-announcements.timer

cp nginx-thesistracker.conf /etc/nginx/sites-available/thesistracker
ln -sf /etc/nginx/sites-available/thesistracker /etc/nginx/sites-enabled/thesistracker
rm -f /etc/nginx/sites-enabled/default
nginx -t && systemctl reload nginx

echo "Setup done. Fill $ENV_FILE, then: sudo -u thesis bash $APP/deploy/ec2/deploy.sh $BRANCH"
