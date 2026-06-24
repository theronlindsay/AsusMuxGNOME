#!/usr/bin/env bash
set -euo pipefail

UUID="asusmux@theronlindsay.dev"
REPO="https://github.com/theronlindsay/AsusMuxGNOME"
ARCHIVE_URL="${REPO}/archive/refs/heads/main.tar.gz"
EXT_BASE="${XDG_DATA_HOME:-${HOME}/.local/share}/gnome-shell/extensions"
EXT_DIR="${EXT_BASE}/${UUID}"

echo "Installing ASUS GPU Switcher to ${EXT_DIR}..."
mkdir -p "${EXT_DIR}"

tmp="$(mktemp -d)"
trap 'rm -rf "${tmp}"' EXIT

curl -fsSL "${ARCHIVE_URL}" | tar xz -C "${tmp}" --strip-components=1

for file in extension.js metadata.json; do
  cp "${tmp}/${file}" "${EXT_DIR}/${file}"
done

if command -v gnome-extensions >/dev/null 2>&1; then
  gnome-extensions enable "${UUID}" 2>/dev/null || true
fi

echo "Installation complete."
echo "Log out and log back in (or restart) so GNOME Shell loads the extension."
