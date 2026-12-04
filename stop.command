#!/bin/sh
# AP Desk for Mac: double-click this file to stop the desk. It runs stop.sh in this folder.
cd "$(dirname "$0")" || exit 1
exec sh ./stop.sh
