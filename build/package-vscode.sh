#!/usr/bin/env bash
set -euo pipefail
SCRIPT_DIR="$(cd -- "$(dirname -- "${BASH_SOURCE[0]}")" && pwd -P)"
ROOT="$(cd -- "$SCRIPT_DIR/.." && pwd -P)"
HOST="$ROOT/hosts/vscode"

if [[ $# -lt 1 || $# -gt 2 || "$1" != /* || "$1" != *.vsix ]]; then
  echo "usage: $0 /absolute/new-output.vsix [/path/to/seamdeck.exe]" >&2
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
args=()
if [[ $# == 2 ]]; then
  file -b "$2" | grep -Eq '^PE32\+ executable.*x86-64' || { echo 'expected a Windows x64 executable' >&2; exit 2; }
  mkdir "$STAGE/server"
  cp "$2" "$STAGE/server/seamdeck.exe"
  (cd "$STAGE" && node -e 'const p = require("./package.json"); p.files.push("server/seamdeck.exe"); require("node:fs").writeFileSync("package.json", JSON.stringify(p));')
  args=(--target win32-x64)
fi
(cd "$STAGE" && "$HOST/node_modules/.bin/vsce" package --no-dependencies "${args[@]}" --out "$OUT")
printf 'Packaged extension: %s\n' "$OUT"
