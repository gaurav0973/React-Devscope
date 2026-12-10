# Contributing

## Development

```bash
npm install
npm test                  # unit, CLI round-trips (Vite, CRA, Next.js 13/14/15, React Native, Expo)
                          # and client e2e (simulated browser and React Native runtime)
npm run typecheck:client  # strict TypeScript check of both clients
npm pack --dry-run        # what would be published
```

CI runs every test on Windows, macOS and Linux, with Node 22.13 and the current LTS.

## Repository layout

```
bin/devscope.mjs        the only executable: serve | init | doctor | update | uninstall …
src/shared/             constants shared by server and CLI (port, marks, file names)
src/server/             viewer + MCP server
  event-store.mjs       in-memory events, viewer streams, capture switches
  normalize.mjs         validates and bounds incoming events
  cors.mjs              which browser pages may send events
  http-server.mjs       routes
  mcp-server.mjs        Claude's tools (constant-string results)
  viewer-commands.mjs   what each tool does to the viewer (also run for a second process: POST /cmd)
  viewer-relay.mjs      a second DevScope process passes its tools to the one that owns the port
  viewer/               index.html, styles.css, theme-dark.css, app.js (the viewer page)
src/cli/
  commands/             one file per command
  platforms/            one adapter per app type (platform.mjs is the contract)
    native/             React Native: boot file, code edits, release check
    web/                React web: bundler strategies (flavors.mjs), Next.js, production check
  lib/                  output, args, process, project, js-source, manifest, transpile, mcp
clients/web/            browser client (TypeScript; stripped to JS for JS apps)
clients/native/         React Native client (TypeScript; see its README)
setup/SKILL.md          Claude Code skill
test/                   node:test suites (npm test)
```

## Extending

- **A new kind of app:** add a folder in `src/cli/platforms/` that implements `platform.mjs` and
  list it in `platforms/index.mjs`.
- **A new bundler:** add one entry to `src/cli/platforms/web/flavors.mjs`.
