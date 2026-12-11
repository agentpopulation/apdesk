#!/bin/sh
# AP Desk: one file to stop the desk on Linux and macOS, also when it runs in the background.
# Your data stays in the data folder. The window says what happened in one line and closes after a few seconds;
# when the desk does not stop, it stays open with what to do. It works from the AP Desk folder, the one above setup.
cd "$(dirname "$0")/.." || exit 1
if ! command -v node >/dev/null 2>&1; then
  echo "Node.js is not installed, so AP Desk cannot be running from this folder."
  sleep 6
  exit 0
fi
echo "Stopping AP Desk ..."
node setup/check.mjs stop
code=$?
# 0 stopped, 1 was not running, 2 it still answers
if [ "$code" = 0 ]; then
  echo "AP Desk has stopped. Your data is kept."
  sleep 6
  exit 0
fi
if [ "$code" = 1 ]; then
  echo "AP Desk was not running."
  sleep 6
  exit 0
fi
echo "AP Desk did not stop. It still answers after 25 seconds."
echo "Restart the computer to stop it, then try again."
printf 'Press Enter to close this window. '
read -r _
exit 1
