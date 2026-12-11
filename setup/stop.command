#!/bin/sh
# AP Desk for Mac: double-click this file to stop the desk. It runs setup/stop.sh from the AP Desk folder.
cd "$(dirname "$0")/.." || exit 1
exec sh ./setup/stop.sh
