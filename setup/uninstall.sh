#!/bin/sh
# Removes AP Desk's launchers for this user on Linux, after stopping the desk. The AP Desk folder and your data
# stay; delete the folder yourself when you no longer want it.
cd "$(dirname "$0")/.." || exit 1
command -v node >/dev/null 2>&1 || { echo "Node.js is not installed, so nothing was removed."; exit 1; }
node setup/install-unix.mjs uninstall
code=$?
printf 'Press Enter to close this window. '
read -r _
exit "$code"
