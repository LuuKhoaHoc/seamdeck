#!/usr/bin/env bash
# Assemble the OpenChamber extension folder: install it from Settings → Extensions by pasting its path.
set -euo pipefail
SCRIPT_DIR="$(cd -- "$(dirname -- "${BASH_SOURCE[0]}")" && pwd -P)"
ROOT="$(cd -- "$SCRIPT_DIR/.." && pwd -P)"
HOST="$ROOT/hosts/openchamber"
ASSETS="$ROOT/ui/dist/openchamber"

if [[ $# -lt 1 || $# -gt 2 || "$1" != /* ]]; then
  echo "usage: $0 /absolute/new-folder [/path/to/seamdeck.exe]" >&2
  exit 2
fi
OUT="$1"
[[ ! -e "$OUT" && ! -L "$OUT" ]] || { echo "output must not already exist: $OUT" >&2; exit 2; }
case "$OUT" in "$ROOT"/*) echo "output must be outside repository: $OUT" >&2; exit 2;; esac
for asset in panel/main.js panel/main.css service/main.js; do
  [[ -s "$ASSETS/$asset" ]] || { echo "missing UI asset: $ASSETS/$asset (run: pnpm -C ui build)" >&2; exit 1; }
done

if [[ $# == 2 ]]; then
  file -b "$2" | grep -Eq '^PE32\+ executable.*x86-64' || { echo 'expected a Windows x64 executable' >&2; exit 2; }
  mkdir -p "$OUT/service/server"
  cp "$2" "$OUT/service/server/seamdeck.exe"
fi
mkdir -p "$OUT/panel" "$OUT/service"
# The installed copy runs no scripts, so the dev-only `scripts` block stays behind.
node -e 'const p=require(process.argv[1]);delete p.scripts;delete p.private;if(process.argv[2])delete p.openchamber.contributes.service.permissions;process.stdout.write(JSON.stringify(p,null,2)+"\n")' "$HOST/package.json" "${2:-}" > "$OUT/package.json"
cp "$HOST/icon.svg" "$HOST/README.md" "$ROOT/LICENSE" "$OUT/"
cp "$HOST/panel/index.html" "$ASSETS/panel/main.js" "$ASSETS/panel/main.css" "$OUT/panel/"
cp "$ASSETS/service/main.js" "$OUT/service/"
printf 'Packaged extension: %s\n' "$OUT"
