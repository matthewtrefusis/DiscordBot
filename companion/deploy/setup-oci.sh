#!/usr/bin/env bash
set -euo pipefail

# Installs Matthew's Bot Gateway Companion on Oracle Cloud Always Free VMs
# Supports Ubuntu (22.04/24.04) and Oracle Linux (8/9) on both ARM64 & AMD64.

INSTALL_DIR="/opt/matthews-bot-companion"
SERVICE_USER="matthewsbot"
SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
SRC_DIR="$(cd "${SCRIPT_DIR}/.." && pwd)"

if [[ "${EUID}" -ne 0 ]]; then
  echo "Run this script with sudo: sudo bash $0" >&2
  exit 1
fi

install_node22() {
  if command -v node >/dev/null 2>&1; then
    local major
    major="$(node -p 'process.versions.node.split(".")[0]')"
    if [[ "${major}" -ge 22 ]]; then
      echo "Node.js $(node -v) already installed."
      return
    fi
  fi

  if command -v apt-get >/dev/null 2>&1; then
    apt-get update -y
    apt-get install -y curl ca-certificates gnupg
    curl -fsSL https://deb.nodesource.com/setup_22.x | bash -
    apt-get install -y nodejs
  elif command -v dnf >/dev/null 2>&1; then
    dnf install -y curl ca-certificates
    curl -fsSL https://rpm.nodesource.com/setup_22.x | bash -
    dnf install -y nodejs
  else
    echo "Unsupported package manager. Install Node.js 22+ manually, then re-run." >&2
    exit 1
  fi
}

install_node22

if ! id -u "${SERVICE_USER}" >/dev/null 2>&1; then
  useradd --system --no-create-home --home-dir "${INSTALL_DIR}" --shell /usr/sbin/nologin "${SERVICE_USER}"
fi

mkdir -p "${INSTALL_DIR}"
cp "${SRC_DIR}/package.json" "${INSTALL_DIR}/"
if [[ -f "${SRC_DIR}/package-lock.json" ]]; then
  cp "${SRC_DIR}/package-lock.json" "${INSTALL_DIR}/"
fi
cp "${SRC_DIR}/tsconfig.json" "${INSTALL_DIR}/"
rm -rf "${INSTALL_DIR}/src" "${INSTALL_DIR}/dist" "${INSTALL_DIR}/node_modules" "${INSTALL_DIR}/.npm-cache"
cp -r "${SRC_DIR}/src" "${INSTALL_DIR}/src"

if [[ ! -f "${INSTALL_DIR}/.env" ]]; then
  cp "${SRC_DIR}/.env.example" "${INSTALL_DIR}/.env"
  chmod 600 "${INSTALL_DIR}/.env"
  chown "${SERVICE_USER}:${SERVICE_USER}" "${INSTALL_DIR}/.env"
  echo "Created ${INSTALL_DIR}/.env — edit it with your secrets before starting the service."
fi

chown -R "${SERVICE_USER}:${SERVICE_USER}" "${INSTALL_DIR}"

if [[ -f "${INSTALL_DIR}/package-lock.json" ]]; then
  sudo -u "${SERVICE_USER}" env HOME="${INSTALL_DIR}" npm_config_cache="${INSTALL_DIR}/.npm-cache" npm ci --prefix "${INSTALL_DIR}"
else
  sudo -u "${SERVICE_USER}" env HOME="${INSTALL_DIR}" npm_config_cache="${INSTALL_DIR}/.npm-cache" npm install --prefix "${INSTALL_DIR}"
fi
sudo -u "${SERVICE_USER}" env HOME="${INSTALL_DIR}" npm_config_cache="${INSTALL_DIR}/.npm-cache" npm run build --prefix "${INSTALL_DIR}"
rm -rf "${INSTALL_DIR}/.npm-cache"

cp "${SCRIPT_DIR}/matthews-bot-companion.service" /etc/systemd/system/matthews-bot-companion.service
systemctl daemon-reload
systemctl enable matthews-bot-companion

echo ""
echo "Setup complete!"
echo "1. Edit ${INSTALL_DIR}/.env with DISCORD_BOT_TOKEN, WORKER_BASE_URL, and COMPANION_SYNC_SECRET"
echo "2. Start the companion: sudo systemctl restart matthews-bot-companion"
echo "3. View logs:           sudo journalctl -u matthews-bot-companion -f"
