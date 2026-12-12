#!/bin/bash
# Native viewer build, run in a Python 3.13 venv with requirements.txt installed.
set -euo pipefail
cd "$(dirname "$0")/.."
[[ $(uname -s) = Darwin ]] || { echo "Requires macOS" >&2; exit 1; }
desktop=apps/studio-desktop
build=work/macos
mkdir -p "$build" release
pnpm --dir "$desktop" install --frozen-lockfile
python -m PyInstaller -y --distpath "$build/sidecar" --workpath "$build/pyinstaller" packaging/studio-backend.spec
pnpm --dir "$desktop" run tauri build --bundles app
app="$desktop/src-tauri/target/release/bundle/macos/Endfield-Studio.app"
bin="$app/Contents/MacOS"
resources="$app/Contents/Resources"
mkdir -p "$resources"
install -m 644 LICENSE "$resources/LICENSE"
install -m 755 "$build/sidecar/studio_backend" "$bin/studio_backend"
for folder in assets locales config; do
  ditto "$folder" "$resources/$folder"
done
# Separate native executables are sealed before the containing application.
codesign --force --sign - "$bin/studio_backend"
codesign --force --sign - "$app"
codesign --verify --deep --strict "$app"
smoke=$(mktemp -d "$PWD/$build/smoke.XXXXXX")
printf '%s\n' '{"jsonrpc":"2.0","id":1,"method":"app.info","params":{}}' \
  '{"jsonrpc":"2.0","id":2,"method":"chars.list","params":{}}' | \
  "$bin/studio_backend" --data-root "$smoke" > "$smoke/results.jsonl"
python - "$smoke/results.jsonl" <<'PY'
import json, sys
with open(sys.argv[1]) as f:
    replies = {m['id']: m for m in map(json.loads, f) if 'id' in m}
assert replies[1]['result'] and replies[2]['result']['characters'], replies
PY
ditto -c -k --keepParent "$app" "release/Endfield-Studio-$(uname -m).zip"
echo "$PWD/$app"
