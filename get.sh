#!/bin/sh
# DocuGate for Herdr in one command (Linux and macOS):
#
#   curl -fsSL https://raw.githubusercontent.com/ITK-ALLIANCE-GROUP/docugate-herdr/main/get.sh | sh
#
# 1. Herdr, with its own installer, if `herdr-app` is not there yet.
# 2. Node.js, which the pack needs: with Homebrew on macOS; on Linux it says how.
# 3. The DocuGate pack (layouts and mods), from GitHub. Running it again updates it.
set -eu
say() { printf '%s\n' "$*"; }
export PATH="$HOME/.local/bin:$PATH"

if ! command -v herdr-app >/dev/null 2>&1 && [ ! -d "$HOME/Applications/Herdr.app" ] && [ ! -d /Applications/Herdr.app ]; then
  say "Installing Herdr..."
  curl -fsSL https://releases.herdr.dev/app/install.sh | sh
fi

if ! command -v node >/dev/null 2>&1; then
  if command -v brew >/dev/null 2>&1; then say "Installing Node.js..."; brew install node
  else
    say "DocuGate needs Node.js 18 or newer. Install it (https://nodejs.org, or your package manager:"
    say "  sudo apt install nodejs npm   or   sudo dnf install nodejs), then run this again."
    exit 1
  fi
fi

# Herdr makes its home on first open; the pack goes in now so it is there when Herdr opens.
mkdir -p "${HERDR_APP_HOME:-$HOME/.config/herdr-app}"
say "Installing DocuGate..."
npx -y https://codeload.github.com/ITK-ALLIANCE-GROUP/docugate-herdr/tar.gz/main --update
say "Done. Open Herdr, press Ctrl+Shift+L until you see DocuGate, and sign in."
