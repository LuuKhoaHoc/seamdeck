#!/bin/sh
# Seamdeck installer: one command installs the binary and wires every host it finds.
#
#   curl -fsSL https://github.com/LuuKhoaHoc/seamdeck/releases/latest/download/install.sh | sh
#   sh install.sh --dry-run          show what would happen, change nothing
#   sh install.sh --host antigravity,codex
#
# Options: --host auto|none|<comma list of antigravity, claude-code, codex>   (default auto)
#          --version X.Y.Z   (default: latest release)     --prefix DIR   (default ~/.local)
#          --dry-run
# Environment: SEAMDECK_ASSETS=DIR uses the release files in DIR instead of downloading.
set -eu

REPO="LuuKhoaHoc/seamdeck"
HOSTS=auto
VERSION=latest
PREFIX="${HOME}/.local"
DRY=0

die() { printf 'seamdeck install: %s\n' "$*" >&2; exit 1; }
say() { printf '%s\n' "$*"; }
have() { command -v "$1" >/dev/null 2>&1; }

while [ $# -gt 0 ]; do
  case "$1" in
    --host) [ $# -ge 2 ] || die "--host needs a value"; HOSTS=$2; shift 2 ;;
    --version) [ $# -ge 2 ] || die "--version needs a value"; VERSION=${2#v}; shift 2 ;;
    --prefix) [ $# -ge 2 ] || die "--prefix needs a value"; PREFIX=$2; shift 2 ;;
    --dry-run) DRY=1; shift ;;
    -h|--help) sed -n '2,12p' "$0" | sed 's/^# \{0,1\}//'; exit 0 ;;
    *) die "unknown option: $1 (try --help)" ;;
  esac
done

case "$(uname -s)-$(uname -m)" in
  Linux-x86_64) TRIPLE=x86_64-unknown-linux-gnu; OS=linux-x64 ;;
  Darwin-arm64) TRIPLE=aarch64-apple-darwin; OS=macos-arm64 ;;
  *) die "no prebuilt binary for $(uname -s) $(uname -m). Supported: Linux x86_64 (glibc) and macOS Apple Silicon." ;;
esac

BIN_DIR="$PREFIX/bin"
DATA_DIR="${XDG_DATA_HOME:-$HOME/.local/share}/seamdeck"
WORK=$(mktemp -d "${TMPDIR:-/tmp}/seamdeck-install.XXXXXX")
trap 'rm -rf "$WORK"' EXIT INT TERM

# --- which hosts ---------------------------------------------------------------------------
if [ "$HOSTS" = auto ]; then
  HOSTS=""
  have agy && HOSTS="$HOSTS antigravity"
  have claude && HOSTS="$HOSTS claude-code"
  have codex && HOSTS="$HOSTS codex"
elif [ "$HOSTS" = none ]; then
  HOSTS=""
else
  HOSTS=$(printf '%s' "$HOSTS" | tr ',' ' ')
fi
for h in $HOSTS; do
  case "$h" in antigravity|claude-code|codex) ;; *) die "unknown host: $h" ;; esac
done

# --- fetch ---------------------------------------------------------------------------------
if [ "$VERSION" = latest ]; then
  BASE="https://github.com/$REPO/releases/latest/download"
else
  BASE="https://github.com/$REPO/releases/download/v$VERSION"
fi

fetch() { # fetch NAME -> $WORK/NAME
  if [ -n "${SEAMDECK_ASSETS:-}" ]; then
    [ -f "$SEAMDECK_ASSETS/$1" ] || die "$SEAMDECK_ASSETS/$1 is missing"
    cp "$SEAMDECK_ASSETS/$1" "$WORK/$1"
  else
    have curl || die "curl is required"
    curl -fsSL --retry 2 -o "$WORK/$1" "$BASE/$1" || die "could not download $BASE/$1"
  fi
}

verify() { # verify NAME against SHA256SUMS
  want=$(awk -v f="$1" '$2 == f {print $1}' "$WORK/SHA256SUMS")
  [ -n "$want" ] || die "$1 is not listed in SHA256SUMS"
  if have sha256sum; then got=$(sha256sum "$WORK/$1" | awk '{print $1}')
  else got=$(shasum -a 256 "$WORK/$1" | awk '{print $1}'); fi
  [ "$want" = "$got" ] || die "checksum mismatch for $1"
}

unpack_zip() { # unpack_zip NAME DEST  (the zip has one top folder)
  rm -rf "$2.new"; mkdir -p "$2.new"
  if have unzip; then unzip -q "$WORK/$1" -d "$2.new"
  elif have python3; then python3 -m zipfile -e "$WORK/$1" "$2.new"
  else die "unzip or python3 is required"; fi
  top=$(ls "$2.new" | head -n 1)
  chmod +x "$2.new/$top/bin/seamdeck" "$2.new/$top/seamdeck" 2>/dev/null || true
  rm -rf "$2"; mv "$2.new/$top" "$2"; rm -rf "$2.new"
}

if [ "$DRY" = 1 ]; then
  say "dry run: no files are downloaded or changed."
  say "  platform : $OS ($TRIPLE)"
  say "  version  : $VERSION"
  say "  binary   : $BIN_DIR/seamdeck"
  say "  hosts    : ${HOSTS:-none found (agy, claude, codex not on PATH)}"
  exit 0
fi

fetch SHA256SUMS
BIN_ARCHIVE="seamdeck-$TRIPLE.tar.gz"
fetch "$BIN_ARCHIVE"; verify "$BIN_ARCHIVE"

mkdir -p "$BIN_DIR" "$DATA_DIR"
tar -xzf "$WORK/$BIN_ARCHIVE" -C "$WORK" seamdeck
cp "$WORK/seamdeck" "$BIN_DIR/seamdeck.new"; chmod 755 "$BIN_DIR/seamdeck.new"
mv "$BIN_DIR/seamdeck.new" "$BIN_DIR/seamdeck"
SD="$BIN_DIR/seamdeck"
say "installed   $("$SD" --version) -> $SD"

FAILED=0
ok() { say "wired       $1"; }
bad() { say "NOT wired   $1"; FAILED=1; }

say ""

for h in $HOSTS; do
  case "$h" in
    antigravity)
      zip="seamdeck-antigravity-$OS.zip"
      fetch "$zip"; verify "$zip"
      unpack_zip "$zip" "$DATA_DIR/antigravity"
      if agy plugin install "$DATA_DIR/antigravity" >"$WORK/agy.log" 2>&1; then
        ok "antigravity(installed; in Antigravity open Plugins, turn Seamdeck on and enter your project root)"
      else
        bad "antigravity($(tail -n 1 "$WORK/agy.log"))"
      fi ;;
    claude-code)
      zip="seamdeck-claude-code-$OS.zip"
      fetch "$zip"; verify "$zip"
      MP="$DATA_DIR/claude-code-marketplace"
      rm -rf "$MP"; mkdir -p "$MP/.claude-plugin"
      unpack_zip "$zip" "$MP/plugin"
      cat >"$MP/.claude-plugin/marketplace.json" <<'JSON'
{
  "name": "seamdeck",
  "owner": { "name": "Seamdeck" },
  "description": "Seamdeck for Claude Code.",
  "plugins": [
    { "name": "seamdeck", "source": "./plugin", "description": "Repo-local project context, checks, delivery gates and a Seamdeck pane." }
  ]
}
JSON
      claude plugin marketplace add "$MP" >"$WORK/cc.log" 2>&1 || claude plugin marketplace update seamdeck >>"$WORK/cc.log" 2>&1 || true
      if claude plugin install seamdeck@seamdeck >>"$WORK/cc.log" 2>&1 || claude plugin update seamdeck@seamdeck >>"$WORK/cc.log" 2>&1; then
        ok "claude-code(start a new session; run /seamdeck)"
      else
        bad "claude-code($(tail -n 1 "$WORK/cc.log"))"
      fi ;;
    codex)
      codex mcp remove seamdeck >/dev/null 2>&1 || true
      if codex mcp add seamdeck -- "$SD" mcp >"$WORK/cx.log" 2>&1; then
        ok "codex(restart Codex; the seamdeck tools are available to the agent)"
      else
        bad "codex($(tail -n 1 "$WORK/cx.log"))"
      fi ;;
  esac
done

[ -z "$HOSTS" ] && say "no agent host found (agy, claude, codex): only the CLI was installed. Re-run with --host once one is on PATH."
case ":$PATH:" in *":$BIN_DIR:"*) ;; *) say "note        add $BIN_DIR to your PATH to run seamdeck from a shell" ;; esac
say "Claude Desktop: download seamdeck-claude-desktop-linux-x64.mcpb from the release and open it (Linux only)."
[ "$FAILED" = 0 ]
