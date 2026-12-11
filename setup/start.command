#!/bin/sh
# AP Desk for Mac: double-click this file to start the desk. It runs start.sh in the AP Desk folder (the folder
# above this one). The first time it also installs (the packages), and shows each step.
cd "$(dirname "$0")/.." || exit 1
exec sh ./start.sh
