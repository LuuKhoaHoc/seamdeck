# Claude Desktop MCPB package

Build with `build/package-harnesses.sh /absolute/new-output-path` (the destination must not exist and must be outside the checkout). The recipe creates `seamdeck-insight.mcpb` for Linux, containing the CLI and single-file Insight app.

Install the `.mcpb` through Claude Desktop's Extensions UI and enter the absolute Git project root when prompted. Start a fresh session after changing project roots. The command invokes `seamdeck mcp --project <absolute-git-root> --app-html <absolute-html-outside-root>`.

Build-time validation/packing uses `@anthropic-ai/mcpb@2.1.2`; the generated MCPB is local output, not tracked. The manifest declares MCPB 0.3 and Linux only. Validate tools and MCP Apps rendering separately: package validity does not prove rendering on every Claude Desktop build/provider. Claude Desktop Linux platform support is limited to the officially documented Ubuntu/Debian requirements; other distributions are not asserted supported.
