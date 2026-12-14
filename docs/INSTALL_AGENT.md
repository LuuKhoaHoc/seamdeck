# Install Seamdeck (guide for a coding agent)

Goal: Seamdeck installed and wired into the agent hosts on this machine, checked, with nothing else changed.

1. Run the installer. It needs only `curl` and `tar` (plus `unzip` or `python3`), and it checks every download against `SHA256SUMS`.

   ```sh
   curl -fsSL https://github.com/LuuKhoaHoc/seamdeck/releases/latest/download/install.sh | sh
   ```

   Add `--dry-run` first if the user wants to see what will happen. Add `--host antigravity,claude-code,codex` to wire only some hosts. By default it wires every host whose CLI is on `PATH`: `agy` (Antigravity), `claude` (Claude Code), `codex`.
2. Read its output. Each host is reported as `wired` or `NOT wired` with the reason. A non-zero exit means at least one host was not wired.
3. Check: `~/.local/bin/seamdeck --version` prints the release version. If `~/.local/bin` is not on `PATH`, tell the user; do not edit their shell profile.
4. Tell the user the one step that is theirs:
   - **Antigravity:** open Plugins, turn Seamdeck on, enter the absolute path of a Git repository as the project root, restart if asked.
   - **Claude Code:** start a new session and run `/seamdeck`.
   - **Codex:** restart Codex; the `seamdeck_*` tools appear.
   - **Claude Desktop:** download `seamdeck-claude-desktop-linux-x64.mcpb` from the release page and open it (Linux only; the Code tab does not show Seamdeck yet).

Supported: Linux x86_64 (glibc) and macOS on Apple Silicon. On anything else, stop and say so.

Do not: edit the user's agent configuration by hand, turn on write access for a host (it is off until the user enables it in Seamdeck Settings), or print tokens from `~/.config/seamdeck/secrets.env`.

Update: run the same command again. Uninstall: remove `~/.local/bin/seamdeck` and `~/.local/share/seamdeck`, then `agy plugin uninstall seamdeck`, `claude plugin uninstall seamdeck@seamdeck`, `codex mcp remove seamdeck` for the hosts that were wired.
