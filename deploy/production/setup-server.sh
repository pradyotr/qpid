#!/usr/bin/env bash
# Prepares a new Ubuntu or Debian server. Run it once, as root:
#   ssh root@<server> 'bash -s' < deploy/production/setup-server.sh
set -euo pipefail
export DEBIAN_FRONTEND=noninteractive
apt-get update -q
apt-get install -yq ca-certificates curl ufw unattended-upgrades fail2ban
command -v docker > /dev/null || curl -fsSL https://get.docker.com | sh
ufw allow OpenSSH
ufw allow 80/tcp
ufw allow 443
ufw --force enable
systemctl enable --now unattended-upgrades fail2ban docker
if ! swapon --show | grep -q .; then
  fallocate -l 2G /swapfile && chmod 600 /swapfile && mkswap /swapfile && swapon /swapfile
  echo '/swapfile none swap sw 0 0' >> /etc/fstab
fi
mkdir -p /opt/qpid/backups
chmod 700 /opt/qpid
echo "Ready. If you sign in with an SSH key, turn off passwords: set PasswordAuthentication no in /etc/ssh/sshd_config."
