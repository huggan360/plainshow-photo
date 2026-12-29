#!/bin/sh
# Runs a command on an invisible KWin screen with the real graphics card: screen.sh command...
name="plainshow-test-$$"
kwin_wayland --virtual --no-lockscreen --no-global-shortcuts --width "${SCREEN_WIDTH:-1440}" --height 900 --socket "$name" >/dev/null 2>&1 &
screen=$!
trap 'kill $screen 2>/dev/null' EXIT INT TERM
i=0; while [ ! -S "$XDG_RUNTIME_DIR/$name" ] && [ $i -lt 50 ]; do sleep .1; i=$((i+1)); done
[ -S "$XDG_RUNTIME_DIR/$name" ] || { echo "no virtual screen"; exit 4; }
WAYLAND_DISPLAY="$name" QT_QPA_PLATFORM=wayland "$@"
