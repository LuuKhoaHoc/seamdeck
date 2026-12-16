#!/usr/bin/env bash
# Assemble the OpenChamber extension folder: install it from Settings → Extensions by pasting its path.
set -euo pipefail
SCRIPT_DIR="$(cd -- "$(dirname -- "${BASH_SOURCE[0]}")" && pwd -P)"
ROOT="$(cd -- "$SCRIPT_DIR/.." && pwd -P)"
HOST="$ROOT/hosts/openchamber"
ASSETS="$ROOT/ui/dist/openchamber"

if [[ $# -ne 1 || "$1" != /* ]]; then
  echo "usage: $0 /absolute/new-folder" >&2
  exit 2
fi
OUT="$1"
[[ ! -e "$OUT" && ! -L "$OUT" ]] || { echo "output must not already exist: $OUT" >&2; exit 2; }
case "$OUT" in "$ROOT"/*) echo "output must be outside repository: $OUT" >&2; exit 2;; esac
for asset in panel/main.js panel/main.css service/main.js; do
  [[ -s "$ASSETS/$asset" ]] || { echo "missing UI asset: $ASSETS/$asset (run: pnpm -C ui build)" >&2; exit 1; }
done

mkdir -p "$OUT/panel" "$OUT/service"
# The installed copy runs no scripts, so the dev-only `scripts` block stays behind.
node -e 'const p=require(process.argv[1]);delete p.scripts;delete p.private;process.stdout.write(JSON.stringify(p,null,2)+"\n")' "$HOST/package.json" > "$OUT/package.json"
cp "$HOST/icon.svg" "$HOST/README.md" "$ROOT/LICENSE" "$OUT/"
cp "$HOST/panel/index.html" "$ASSETS/panel/main.js" "$ASSETS/panel/main.css" "$OUT/panel/"
cp "$ASSETS/service/main.js" "$OUT/service/"
printf 'Packaged extension: %s\n' "$OUT"
