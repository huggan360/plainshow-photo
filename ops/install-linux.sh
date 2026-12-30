#!/bin/sh
# Installs the extracted archive for this person: sh ops/install-linux.sh
set -eu
cd "$(dirname "$0")/.."
dest="$HOME/.local/opt/plainshow-photo"
share="${XDG_DATA_HOME:-$HOME/.local/share}"
test -x bin/plainshow-photo && test -f bin/libonnxruntime.so.1
mkdir -p "$dest" "$HOME/.local/bin" "$share/applications"
install -m755 bin/plainshow-photo "$dest/plainshow-photo.new"
mv -f "$dest/plainshow-photo.new" "$dest/plainshow-photo"
install -m644 bin/libonnxruntime.so.1 bin/libonnxruntime_providers_webgpu.so share/licenses/plainshow-photo/* "$dest/"
for icon in share/icons/hicolor/*/apps/plainshow-photo.png; do
  mkdir -p "$share/$(dirname "${icon#share/}")"
  install -m644 "$icon" "$share/${icon#share/}"
done
# PlainShow Desktop finds the program here.
ln -sfn "$dest/plainshow-photo" "$HOME/.local/bin/plainshow-photo"
python3 - "$dest" "$share" <<'PY'
from pathlib import Path
import sys
exe = str(Path(sys.argv[1]) / "plainshow-photo").replace("%", "%%").replace('"', '\\"')
desktop = Path("share/applications/plainshow-photo.desktop").read_text()
(Path(sys.argv[2]) / "applications/plainshow-photo.desktop").write_text(desktop.replace("Exec=plainshow-photo", f'Exec="{exe}"'))
PY
command -v update-desktop-database >/dev/null && update-desktop-database "$share/applications" || true
# Tell the running desktop: it remembers icons it could not find before.
touch "$share/icons/hicolor"
command -v kbuildsycoca6 >/dev/null && kbuildsycoca6 >/dev/null 2>&1 || true
command -v dbus-send >/dev/null && dbus-send --session --type=signal /KIconLoader org.kde.KIconLoader.iconChanged int32:0 2>/dev/null || true
printf 'Installed in %s\n' "$dest"
