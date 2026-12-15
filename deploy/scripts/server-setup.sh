#!/usr/bin/env bash
# One-time VPS setup (Ubuntu, run as root):
#   ssh vps "DEPLOY_PUBKEY='$(cat ~/.ssh/thesistrack_gha_deploy.pub)' bash -s" < deploy/scripts/server-setup.sh
# Idempotent: safe to run again. It
#   - installs Docker and the compose plugin (Ubuntu packages), curl and ufw
#   - creates user `deploy` (groups sudo and docker, no password) with the GitHub Actions deploy key
#   - creates /home/deploy/projects/thesistrack owned by deploy
#   - firewall: allow only 22, 80 and 443 in
#   - SSH: root may log in with a key only (no root password login)
set -euo pipefail
[[ $EUID -eq 0 ]] || { echo "Run as root."; exit 1; }
DEPLOY_PUBKEY="${DEPLOY_PUBKEY:-}"
[[ -z "$DEPLOY_PUBKEY" || "$DEPLOY_PUBKEY" == ssh-* ]] || { echo "DEPLOY_PUBKEY does not look like a public key."; exit 1; }

export DEBIAN_FRONTEND=noninteractive
echo "== packages"
apt-get update -qq
apt-get install -y -qq ca-certificates curl ufw docker.io docker-compose-v2 >/dev/null
systemctl enable --now docker >/dev/null
docker --version
docker compose version

echo "== user deploy"
id deploy >/dev/null 2>&1 || adduser --disabled-password --gecos "" deploy >/dev/null
usermod -aG sudo,docker deploy
install -d -m 700 -o deploy -g deploy /home/deploy/.ssh
touch /home/deploy/.ssh/authorized_keys
if [[ -n "$DEPLOY_PUBKEY" ]]; then
	grep -qxF "$DEPLOY_PUBKEY" /home/deploy/.ssh/authorized_keys || echo "$DEPLOY_PUBKEY" >> /home/deploy/.ssh/authorized_keys
else
	echo "No DEPLOY_PUBKEY given: run this again with it to add the GitHub Actions key."
fi
echo "deploy has $(grep -c '^ssh-' /home/deploy/.ssh/authorized_keys) authorized key(s)"
chown deploy:deploy /home/deploy/.ssh/authorized_keys
chmod 600 /home/deploy/.ssh/authorized_keys

echo "== /home/deploy/projects/thesistrack"
install -d -m 750 -o deploy -g deploy /home/deploy/projects /home/deploy/projects/thesistrack /home/deploy/projects/thesistrack/caddy /home/deploy/projects/thesistrack/backup

echo "== firewall"
ufw default deny incoming >/dev/null
ufw default allow outgoing >/dev/null
ufw allow 22/tcp >/dev/null
ufw allow 80/tcp >/dev/null
ufw allow 443/tcp >/dev/null
ufw --force enable >/dev/null
ufw status verbose | sed -n '1,20p'

echo "== ssh: no root password login"
cat > /etc/ssh/sshd_config.d/10-thesistrack.conf <<'CONF'
# Managed by deploy/scripts/server-setup.sh. Root logs in with a key only.
PermitRootLogin prohibit-password
CONF
sshd -t
systemctl reload ssh 2>/dev/null || systemctl reload sshd
sshd -T 2>/dev/null | grep -i '^permitrootlogin'

echo "== done"
