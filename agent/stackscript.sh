#!/bin/bash
# <UDF name="PANEL_URL" label="Panel URL" />
# <UDF name="SERVER_ID" label="App Platform server ID" />
# <UDF name="ENROLL_TOKEN" label="Enroll token" />
# <UDF name="DEPLOY_TYPE" label="Deploy type" default="docker" />
#
# Linode StackScript bodies must be printable ASCII (no em dashes / smart quotes).
# GVPS App Platform first boot. Installs Docker Engine, Caddy, and the
# agent. Git deploys use Dockerfile or compose -- Nixpacks is not installed.

set -euxo pipefail
export DEBIAN_FRONTEND=noninteractive
mkdir -p /var/log
exec > >(tee -a /var/log/skypanel-firstboot.log) 2>&1

PANEL_URL="${PANEL_URL:-}"
SERVER_ID="${SERVER_ID:-}"
ENROLL_TOKEN="${ENROLL_TOKEN:-}"
DEPLOY_TYPE="${DEPLOY_TYPE:-docker}"

if [ -z "$PANEL_URL" ] || [ -z "$SERVER_ID" ] || [ -z "$ENROLL_TOKEN" ]; then
  echo "PANEL_URL, SERVER_ID, and ENROLL_TOKEN are required" >&2
  exit 1
fi

# Ubuntu cloud images run cloud-init / unattended-upgrades on first boot and
# hold the dpkg lock. Without a wait, apt-get update under set -e aborts
# before Docker and Caddy are installed.
if command -v cloud-init >/dev/null 2>&1; then
  cloud-init status --wait || true
fi

apt_get() {
  apt-get -o DPkg::Lock::Timeout=600 "$@"
}

apt_get update
apt_get install -y ca-certificates curl gnupg debian-keyring debian-archive-keyring apt-transport-https

# Enable root SSH login with the password set at creation. Ubuntu's cloud
# image ships with root password login disabled by default
# (PermitRootLogin prohibit-password), which would silently break the
# panel's password-based SSH tab even though the password is stored
# correctly. Mirrors the panel's general-purpose "ssh-key" StackScript.
SSHD_CONFIG="/etc/ssh/sshd_config"
update_ssh_config() {
  local key=$1
  local value=$2
  if grep -qE "^#?\s*${key}\b" "$SSHD_CONFIG"; then
    sed -i "s|^#\?\s*${key}\b.*|${key} ${value}|" "$SSHD_CONFIG"
  else
    echo "${key} ${value}" >> "$SSHD_CONFIG"
  fi
}
update_ssh_config "PermitRootLogin" "yes"
update_ssh_config "PasswordAuthentication" "yes"
update_ssh_config "PubkeyAuthentication" "yes"
if [ -d /etc/ssh/sshd_config.d ]; then
  # Cloud-image drop-ins are read after sshd_config and can re-disable
  # password auth; neutralize any that do.
  grep -rlE '^\s*(PermitRootLogin|PasswordAuthentication)\s' /etc/ssh/sshd_config.d/*.conf 2>/dev/null \
    | xargs -r sed -i -E 's/^(\s*)(PermitRootLogin|PasswordAuthentication)\s.*/\1# \2 overridden by GVPS App Platform/' || true
fi
systemctl restart ssh || systemctl restart sshd || true

# Swap file: small plans (1-2GB RAM) can OOM under Docker + Caddy + Node +
# app containers without one. Sized to RAM, capped at 4G.
if [ ! -f /swapfile ] && [ "$(free -m | awk '/^Mem:/{print $2}')" -lt 8192 ]; then
  MEM_MB=$(free -m | awk '/^Mem:/{print $2}')
  SWAP_MB=$MEM_MB
  [ "$SWAP_MB" -gt 4096 ] && SWAP_MB=4096
  fallocate -l "${SWAP_MB}M" /swapfile || dd if=/dev/zero of=/swapfile bs=1M count="$SWAP_MB"
  chmod 600 /swapfile
  mkswap /swapfile
  swapon /swapfile
  echo '/swapfile none swap sw 0 0' >> /etc/fstab
  echo 'vm.swappiness=10' >> /etc/sysctl.conf
fi

# Docker Engine
install -m 0755 -d /etc/apt/keyrings
curl -fsSL https://download.docker.com/linux/ubuntu/gpg | gpg --dearmor -o /etc/apt/keyrings/docker.gpg
chmod a+r /etc/apt/keyrings/docker.gpg
. /etc/os-release
echo "deb [arch=$(dpkg --print-architecture) signed-by=/etc/apt/keyrings/docker.gpg] https://download.docker.com/linux/ubuntu ${VERSION_CODENAME} stable" > /etc/apt/sources.list.d/docker.list
apt_get update
apt_get install -y docker-ce docker-ce-cli containerd.io docker-compose-plugin

# Cap the default json-file log driver so a chatty app container can't fill
# the disk -- customer apps' stdout is otherwise unbounded.
mkdir -p /etc/docker
cat > /etc/docker/daemon.json <<'EOF'
{
  "log-driver": "json-file",
  "log-opts": { "max-size": "10m", "max-file": "3" }
}
EOF
systemctl enable --now docker
systemctl restart docker

# Caddy
curl -1sLf 'https://dl.cloudsmith.io/public/caddy/stable/gpg.key' | gpg --dearmor -o /usr/share/keyrings/caddy-stable-archive-keyring.gpg
curl -1sLf 'https://dl.cloudsmith.io/public/caddy/stable/debian.deb.txt' > /etc/apt/sources.list.d/caddy-stable.list
apt_get update
apt_get install -y caddy
systemctl enable --now caddy

# Node.js 22 (agent runtime)
curl -fsSL https://deb.nodesource.com/setup_22.x | bash -
apt_get install -y nodejs

# Scheduled-task output (see app.cron.sync in the agent) -- rotate so it
# doesn't grow unbounded like the container logs above.
cat > /etc/logrotate.d/skypanel-cron <<'EOF'
/var/log/skypanel-cron-*.log {
  weekly
  rotate 4
  compress
  missingok
  notifempty
}
EOF

mkdir -p /var/lib/skypanel/apps /opt/skypanel-agent
BOOTSTRAP_URL="${PANEL_URL%/}/api/platform/agent/bootstrap.sh"
attempt=1
while [ "$attempt" -le 5 ]; do
  if curl -fsSL -H "X-Platform-Enroll: ${ENROLL_TOKEN}" "${BOOTSTRAP_URL}?serverId=${SERVER_ID}" | bash; then
    break
  fi
  if [ "$attempt" -eq 5 ]; then
    echo "bootstrap failed after 5 attempts" >&2
    exit 1
  fi
  sleep $((attempt * 5))
  attempt=$((attempt + 1))
done
