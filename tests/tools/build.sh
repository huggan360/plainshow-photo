#!/bin/sh
# Builds the program without CMake, for quick checks: build.sh <folder>
set -eu
out="$1"; root="$(cd "$(dirname "$0")/../.." && pwd)"; mkdir -p "$out"
{ echo '<RCC><qresource prefix="/app">'; for f in "$root"/dist/app/*; do echo "<file alias=\"$(basename "$f")\">$f</file>"; done
  echo "</qresource><qresource prefix=\"/\"><file alias=\"assets/icon.png\">$root/assets/icon.png</file>"; for f in "$root"/lang/*.json; do [ -f "$f" ] && echo "<file alias=\"lang/$(basename "$f")\">$f</file>"; done; echo '</qresource></RCC>'; } > "$out/r.qrc"
/usr/lib/qt6/rcc "$out/r.qrc" -o "$out/r.cpp"
flags="-std=c++20 -O2 -fPIC $(pkg-config --cflags Qt6WebEngineWidgets Qt6Network) -isystem $root/vendor/onnxruntime/include"
g++ $flags -c "$out/r.cpp" -o "$out/r.o" & g++ $flags -c "$root/desktop/segment.cpp" -o "$out/segment.o" & 
g++ $flags -c "$root/desktop/vault.cpp" -o "$out/vault.o" &
g++ $flags -DAPP_VERSION='"0.1.0"' -c "$root/desktop/main.cpp" -o "$out/main.o"; wait
cp -u "$root"/vendor/onnxruntime/lib/*providers_webgpu.so "$out/"
g++ "$out"/*.o -o "$out/plainshow-photo" -L"$root/vendor/onnxruntime/lib" -lonnxruntime -lqt6keychain -Wl,-rpath,"$root/vendor/onnxruntime/lib" $(pkg-config --libs Qt6WebEngineWidgets Qt6Network)
