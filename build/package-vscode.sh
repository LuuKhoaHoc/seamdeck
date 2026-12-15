#!/usr/bin/env bash
set -euo pipefail
SCRIPT_DIR="$(cd -- "$(dirname -- "${BASH_SOURCE[0]}")" && pwd -P)"
ROOT="$(cd -- "$SCRIPT_DIR/.." && pwd -P)"
HOST="$ROOT/hosts/vscode"

if [[ $# -ne 1 || "$1" != /* || "$1" != *.vsix ]]; then
  echo "usage: $0 /absolute/new-output.vsix" >&2
  exit 2
fi
OUT="$1"
[[ ! -e "$OUT" && ! -L "$OUT" ]] || { echo "output must not already exist: $OUT" >&2; exit 2; }
case "$OUT" in "$ROOT"/*) echo "output must be outside repository: $OUT" >&2; exit 2;; esac
ASSETS="$ROOT/ui/dist/vscode"
for asset in seamdeck.js seamdeck.css; do
  [[ -s "$ASSETS/$asset" ]] || { echo "missing UI asset: $ASSETS/$asset (build the VS Code UI first)" >&2; exit 1; }
done
[[ -x "$HOST/node_modules/.bin/vsce" ]] || { echo "@vscode/vsce is not installed; run npm install in $HOST" >&2; exit 1; }
STAGE="$(mktemp -d "${TMPDIR:-/tmp}/seamdeck-vsix.XXXXXXXX")"
trap 'rm -rf -- "$STAGE"' EXIT
mkdir "$STAGE/media"
cp "$HOST"/{package.json,README.md,extension.js,server.js} "$ROOT/LICENSE" "$STAGE/"
cp "$HOST/media/icon.svg" "$ASSETS"/seamdeck.{js,css} "$STAGE/media/"
(cd "$STAGE" && "$HOST/node_modules/.bin/vsce" package --no-dependencies --out "$OUT")
printf 'Packaged extension: %s\n' "$OUT"
