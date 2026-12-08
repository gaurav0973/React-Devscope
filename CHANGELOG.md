# Changelog

## Unreleased

- **Changed:** the viewer port is set with `DEVSCOPE_PORT` (was `PORT`, which dev setups often
  export for the app's own server, so DevScope took the app's port).
- **Changed:** unknown flags are errors (a typo such as `--dryrun` used to be ignored and write
  files). `--entry <file>` now also works with a space.
- Fixed: one malformed request (e.g. `GET //[`, which any website can send) crashed the viewer and
  MCP server. Oversized bodies now get their 413; request headers count toward the memory limit.
- Fixed: the web client could break the app (install throwing, unhandled rejections), mixed up
  reused XHRs, buffered long downloads whole, and missed masking in URL fragments, the referrer,
  console output, multipart Request bodies, deep JSON and loose form bodies, while over-masking
  keys such as `author`.
- Fixed: the viewer's "Copy cURL" could run a command hidden in the method or a file name; plain
  text with braces was shown as "repaired" JSON with text dropped; the viewer kept unbounded memory.
- Fixed: init no longer cuts code that shares a line with `axios.create(…)`, no longer edits
  files in `node_modules`, detects Next.js `^14` and CRA-with-Vite correctly, and uninstall no
  longer deletes app code added since setup. Manifests use `/` paths on every OS.

## 0.2.0

- **React web support**: Vite, Create React App, webpack and Next.js (15.3+ through
  `instrumentation-client`; older versions through `app/layout` or `pages/_app`). The browser
  client hooks `fetch`, `XMLHttpRequest`, WebSocket and EventSource, turns route changes into
  screens, and captures console output and JS errors.
- The viewer accepts events from browser pages served from this computer (localhost / 127.0.0.1
  / [::1], any port, or `DEVSCOPE_ORIGINS`); other websites are refused.
- `doctor --bundle` makes a real production build for web apps and checks it has no DevScope code.
- Published as the `react-devscope` npm package with one `devscope` command (`serve`, `init`,
  `doctor`, `update`, `uninstall`, `install-skill`).
- Code split into modules: `src/server/`, `src/cli/` (commands, platform adapters, lib),
  `clients/`. The viewer page is now real HTML / CSS / JS files.
- Windows: `npx`, `npm` and `claude` are now found (they are `.cmd` files).
- Test suite (`npm test`).

## 0.1.0

- React Native: viewer, MCP server, `init` / `doctor` / `update` / `uninstall`.
