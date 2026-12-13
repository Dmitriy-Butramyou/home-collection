#!/usr/bin/env bash
set -euo pipefail

# Reusable production update script for Home Collection (systemd + PostgreSQL + Caddy)
# Safe for both interactive SSH and non-interactive GitHub Actions SSH deployments.
#
# Usage:
#   ./deploy/update.sh
#   SERVICE_NAME=home-collection BRANCH=main ./deploy/update.sh

SCRIPT_DIR="$(cd -- "$(dirname -- "${BASH_SOURCE[0]}")" && pwd)"
APP_DIR="${APP_DIR:-$(cd -- "${SCRIPT_DIR}/.." && pwd)}"
BRANCH="${BRANCH:-main}"
SERVICE_NAME="${SERVICE_NAME:-home-collection}"

# Ensure Node/npm are on PATH in non-interactive SSH sessions (supports system Node & nvm)
export PATH="/usr/local/bin:/usr/bin:/bin:${HOME}/.local/bin:${PATH}"
if ! command -v npm >/dev/null 2>&1 && [ -s "${HOME}/.nvm/nvm.sh" ]; then
  # shellcheck disable=SC1091
  . "${HOME}/.nvm/nvm.sh"
fi

if ! command -v npm >/dev/null 2>&1; then
  echo "Error: npm not found in PATH for user $(whoami)." >&2
  exit 1
fi

cd "$APP_DIR"

if [ ! -f ".env" ]; then
  echo "Error: ${APP_DIR}/.env not found. Create it from .env.example before deploying." >&2
  exit 1
fi

# Read PORT from .env (default 3000) without executing arbitrary shell code
APP_PORT="$(grep -E '^PORT=' .env | tail -n 1 | cut -d '=' -f2- | tr -d ' "\r' || true)"
APP_PORT="${APP_PORT:-3000}"

echo "==> Updating repository (${BRANCH}) in ${APP_DIR}..."
git fetch origin "$BRANCH"
git checkout "$BRANCH"
git pull --ff-only origin "$BRANCH"

echo "==> Installing dependencies..."
npm ci

echo "==> Building frontend and server bundle..."
npm run build

echo "==> Applying any pending PostgreSQL migrations..."
npm run db:migrate

echo "==> Restarting systemd service (${SERVICE_NAME})..."
if [ "$(id -u)" -eq 0 ]; then
  systemctl restart "$SERVICE_NAME"
else
  sudo -n systemctl restart "$SERVICE_NAME"
fi

echo "==> Waiting for health check on http://127.0.0.1:${APP_PORT}/api/health..."
for i in $(seq 1 15); do
  if curl -fsS "http://127.0.0.1:${APP_PORT}/api/health" >/dev/null 2>&1; then
    echo "Update complete! ${SERVICE_NAME} is healthy on port ${APP_PORT}."
    exit 0
  fi
  sleep 1
done

echo "Error: ${SERVICE_NAME} failed health check after restart. Recent logs:" >&2
if [ "$(id -u)" -eq 0 ]; then
  journalctl -u "$SERVICE_NAME" -n 30 --no-pager >&2 || true
else
  sudo -n journalctl -u "$SERVICE_NAME" -n 30 --no-pager >&2 || true
fi
exit 1
