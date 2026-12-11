#!/bin/sh
# AP Desk: one file to start the desk on Linux and macOS. If it already runs, it just opens.
# It answers only on this computer, at http://127.0.0.1 on its own port (3445 unless another program holds it).
#   ./start.sh              runs the desk in this window and opens it; Ctrl+C or setup/stop.sh stops it
#   ./start.sh background   starts the desk with no window and opens it; this window says what happened and closes
# setup/start.command (Mac) runs it in a Terminal window, which shows that the desk runs. The Linux launchers start it in
# the background with setup/background.mjs directly.
# Stop it with setup/stop.sh (setup/stop.command on a Mac), or with Stop AP Desk in the launcher's right-button menu.
cd "$(dirname "$0")" || exit 1

# A problem keeps this window open, with what to do.
fail() {
  echo ""
  echo "$1"
  printf 'Press Enter to close this window. '
  read -r _
  exit 1
}

# 1. Node.js 22.13 or newer.
if ! command -v node >/dev/null 2>&1; then
  fail "AP Desk needs Node.js 22.13 or newer, and it is not installed yet. Get it from https://nodejs.org and run this file again."
fi
node setup/check.mjs node || fail "Get Node.js 22.13 or newer from https://nodejs.org and run this file again."

# 2. The first start installs: the packages, and on Linux the launchers. It shows each step and where things are.
FIRST=no
if ! node setup/check.mjs packages >/dev/null 2>&1; then
  FIRST=yes
  node setup/install-unix.mjs --from-start || fail "The install did not finish. The lines above say why."
fi

# 3. The port: the remembered one, else 3445, else the next free one when another program holds it.
PORT="$(node setup/check.mjs port)" || exit 1
export APD_PORT="$PORT"
URL="http://127.0.0.1:$PORT"

# The desk's one-time link the first time (check.mjs link gives it only once the desk proved it is this desk): the
# browser opened here is the one paired. Then the plain address.
open_desk() {
  LINK="$(node setup/check.mjs link)" || LINK="$URL"
  case "$LINK" in "$URL"/*) ;; *) LINK="$URL/" ;; esac
  if command -v open >/dev/null 2>&1 && [ "$(uname)" = Darwin ]; then open "$LINK"
  elif command -v xdg-open >/dev/null 2>&1; then xdg-open "$LINK" >/dev/null 2>&1
  else echo "Open $LINK in your browser."
  fi
}

# The window waits long enough to read its line; after a first install, until Enter.
done_wait() {
  if [ "$FIRST" = yes ]; then printf 'Press Enter to close this window. '; read -r _; else sleep 6; fi
  exit 0
}

case "${1:-}" in
  background)
    # 4. In the background: setup/background.mjs starts the desk with no window (data/desk.log), shows the tray icon
    # where the desktop has one, and opens the desk once it answers. A desk that already runs is just opened.
    if node setup/check.mjs running >/dev/null 2>&1; then
      node setup/check.mjs status
      open_desk
      done_wait
    fi
    echo "AP Desk is starting. It opens in your browser in a moment."
    node setup/background.mjs open || fail "AP Desk could not start. Run ./start.sh to see why."
    node setup/check.mjs wait >/dev/null 2>&1 || fail "AP Desk did not answer within a minute. What it wrote is in data/desk.log. Run ./start.sh to see it start."
    node setup/check.mjs status
    echo "Stop it with setup/stop.sh, or Stop AP Desk in the launcher's right-button menu."
    done_wait
    ;;
esac

# 4. In this window.
if node setup/check.mjs running >/dev/null 2>&1; then
  node setup/check.mjs status
  open_desk
  exit 0
fi

# A proxy set in HTTPS_PROXY or HTTP_PROXY (any case) is used for the desk's own web calls (Node reads it when
# NODE_USE_ENV_PROXY is 1). This computer itself never goes through the proxy; Node reads no_proxy before NO_PROXY.
if [ -z "${NODE_USE_ENV_PROXY:-}" ] && [ -n "${HTTPS_PROXY:-}${https_proxy:-}${HTTP_PROXY:-}${http_proxy:-}" ]; then
  NODE_USE_ENV_PROXY=1
  NO_PROXY="127.0.0.1,localhost,::1${no_proxy:+,$no_proxy}${NO_PROXY:+,$NO_PROXY}"
  no_proxy="$NO_PROXY"
  export NODE_USE_ENV_PROXY NO_PROXY no_proxy
fi

# 5. Open the browser once the desk answers, show the tray icon, and run the desk in this window.
(node setup/check.mjs wait >/dev/null 2>&1 && open_desk) &
[ -f setup/tray.mjs ] && node setup/tray.mjs start
echo "AP Desk is starting at $URL"
echo "Press Ctrl+C in this window to stop it."
while :; do
  [ -f setup/apply-update.mjs ] && node --no-warnings setup/apply-update.mjs
  node --no-warnings app/server.js
  code=$?
  [ "$code" = 75 ] || break   # 75 means the desk asked to be restarted
done
exit "$code"
