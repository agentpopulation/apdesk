#!/bin/sh
# AP Desk installer for Linux and macOS, for this user only and without administrator rights. Run it from the
# unpacked folder: sh setup/install.sh. It shows each step, where everything is, and then waits at three choices.
cd "$(dirname "$0")/.." || exit 1
stay() {
  echo ""
  echo "$1"
  printf 'Press Enter to close this window. '
  read -r _
  exit 1
}
command -v node >/dev/null 2>&1 || stay "AP Desk needs Node.js 22.13 or newer, and it is not installed yet. Get it from https://nodejs.org and run this file again."
node setup/check.mjs node || stay "Get Node.js 22.13 or newer from https://nodejs.org and run this file again."
node setup/install-unix.mjs || stay "The install did not finish. The lines above say why."
exit 0
