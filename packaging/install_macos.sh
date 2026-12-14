#!/bin/bash
# Install the local build in one stable location. Leave development builds alone.
set -euo pipefail
cd "$(dirname "$0")/.."
[[ $(uname -s) = Darwin ]] || { echo "Requires macOS" >&2; exit 1; }
name=Endfield-Studio.app
source_app="apps/studio-desktop/src-tauri/target/release/bundle/macos/$name"
destination=$(cd "${1:-/Applications}" && pwd -P)
target="$destination/$name"

check_app() {
  [[ -d "$1" && ! -L "$1" && -x "$1/Contents/MacOS/studio-desktop" &&
     $(plutil -extract CFBundleIdentifier raw "$1/Contents/Info.plist") == com.endfield.studio ]] ||
    { echo "Unexpected application at $1" >&2; exit 1; }
  codesign --verify --deep --strict "$1"
}

check_app "$source_app"
stage=$(mktemp -d "$destination/.endfield.XXXXXXXX")
cleanup() {
  # Restore the installed copy if the second rename failed or was interrupted.
  if [[ -d "$stage/previous.app" && ! -e "$target" ]]; then
    mv "$stage/previous.app" "$target" || return 1
  fi
  rm -rf "$stage"
}
trap cleanup EXIT
ditto "$source_app" "$stage/$name"
check_app "$stage/$name"

if [[ -e "$target" || -L "$target" ]]; then
  check_app "$target"
  if ps -axo comm= | grep -Fx "$target/Contents/MacOS/studio-desktop" >/dev/null; then
    echo "Quit $target with Command-Q before updating." >&2
    exit 1
  fi
  mkdir -p release/archive
  archive=$(mktemp -d "release/archive/$(date +%Y%m%d-%H%M%S).XXXXXXXX")
  ditto -c -k --keepParent "$target" "$archive/Endfield-Studio.zip"
  unzip -tq "$archive/Endfield-Studio.zip"
  echo "Archived $archive/Endfield-Studio.zip"
  mv "$target" "$stage/previous.app"
fi
mv "$stage/$name" "$target"
echo "Installed $target"
