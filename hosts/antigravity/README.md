# Antigravity package

The build recipe creates this local plugin directory with `bin/seamdeck` and `assets/insight.html`.

1. Build via `build/package-harnesses.sh /absolute/new-output-path [absolute-project-root]` (the destination must not exist and must be outside the checkout).
2. Pass an absolute Git project root to bind it into the packaged plugin; omit it to have Antigravity prompt for the required project root.
3. Copy the resulting `antigravity/` directory wherever you keep local plugins; install with `agy plugin install /path/to/antigravity`.
4. Validate with `agy plugin validate --strict /path/to/antigravity`.

The plugin's `mcp_config.json` uses `PLUGIN_ROOT` for packaged files and the configured project root for the required `--project`. The command is `seamdeck mcp --project <absolute-git-root> --app-html <absolute-html-outside-root>`. The CLI's app-mode UI is available only where the host advertises the supported MCP Apps capability; ordinary tools remain available otherwise. This package recipe validates the plugin but does not install it into a user profile.
