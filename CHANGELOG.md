# Changelog

## 0.3.5

- README: shorter, with a modern layout. The quick start shows the Claude Code install.

## 0.3.4

- README is shorter. Troubleshooting (`EOVERRIDE`, physical devices, limits) moved to
  `docs/troubleshooting.md`, and the repository layout and dev notes to `CONTRIBUTING.md`. Both
  ship in the npm package; the intro video and GIF stay out of it.

## 0.3.3

- `init` checks whether the viewer is running. If it is not, it says why (a Claude Code session
  opened before init does not start the new MCP) and how to start it: `/mcp` and reconnect
  devscope, restart Claude Code, or the `serve` command. `doctor` gives the same hint.
- React web: the next steps say to restart a dev server that was already running, so it loads
  DevScope (Next.js reads `instrumentation-client` at startup).
- Skill and README: the same two steps, told before sending the user to the viewer.

## 0.3.2

- `init` and `doctor` find overrides npm rejects with `EOVERRIDE` (an override for a direct
  dependency that is neither the same spec nor `"$name"`) and print the exact edit, e.g. set
  `overrides.zod` to `"$zod"`. `doctor` counts it as a problem; neither changes package.json.
- README and skill: `npx --prefix .. react-devscope init` works from inside an app whose
  package.json npm rejects.
- README: a 15-second intro video (React Native, React and Next.js, with the real viewer).

## 0.3.1

- Fixed: in an app whose package.json npm rejects (e.g. `EOVERRIDE`, an override that conflicts
  with a dependency), the MCP server registered by `init` could not start, because npx read the
  app's package.json first. It is now registered as `npx --prefix <temp folder> …`, which runs
  outside the app.
- README and skill: what to do when npx fails in the app (fix the override with `"$name"`, or
  run `npx react-devscope init <app>` from the parent folder).
- CI (GitHub Actions): every test on Windows, macOS and Linux, with Node 22.13 and the current
  LTS; checks that the packed files use LF only and that the CLI runs from the packed tarball.
  `.gitattributes` keeps every file LF, so a Windows checkout cannot ship a CRLF shebang.
- Fixed: JSON nested too deep is now refused by DevScope's own limit (1000 levels, a 400),
  checked before parsing. It used to depend on how deep the Node version's JSON.parse could go,
  so the same event was refused on one machine and accepted on another (found by CI on macOS,
  Windows and newer Node).
- Fixed (React Native, macOS and Windows): an app opened through a symlink or a Windows short
  name (macOS temp folders under `/var`, `RUNNER~1`) got a boot import that climbed out and back
  in (`'../../../../private/var/…/devscope/boot'`), because the entry file was resolved on disk
  and the app folder was not. The app folder is now resolved the same way. Found by CI.
- CI: failing tests show up as annotations on the run (file, line, OS, Node, error).
- Fixed: a test's stand-in `claude` script needed `dirname`, which is not found on macOS / Linux
  when the test empties PATH.

## 0.3.0

- **One-command install:** `init` now also sets up Claude Code when its CLI is installed: it
  registers the devscope MCP (as before) and installs the setup skill in
  `~/.claude/skills/devscope-setup`. `--no-skill` skips the skill; `--dry-run` lists both.
- README: install section, "What it does not do", and limits stated as they are in the code.
- Viewer: the footer and the empty state no longer say "masked" before any event shows it
  (masking is off by default). ChaiUI review fixes: no shadow on the recent-searches list,
  neutral borders on error boxes, an outlined dialog icon, fewer status colours, labels on the
  search field and icon-only buttons.
- **React Native client restored** (`clients/native/`): API calls through XMLHttpRequest (so
  fetch and axios, each shown once; fetch's Blob responses are read as text), a native fetch,
  WebSocket, EventSource, React Navigation screens (`createNavigationContainerRef`,
  `useNavigationContainerRef`, or a `createRef` / `useRef` read once set), touches as new rounds,
  JS errors (React Native's own handler still runs), links, Firebase messaging, Notifee, Firebase
  Analytics, Facebook AppEvents, WebEngage, Razorpay, WebView messages, and axios instances with
  their own adapter. An Android emulator without `adb reverse` is found at 10.0.2.2.
- Physical phones on Wi-Fi (an iPhone cannot use adb reverse): opt-in network port
  (`DEVSCOPE_LAN_TOKEN`, port 7789) that only takes events in, with the token; `token` in the
  React Native `devscopeConfig`. The viewer stays on 127.0.0.1.
- Run on a real Android emulator (React Native 0.88): calls, screens, sockets reached the viewer.
- Checked in real apps: Vite 8 + React 19 (TypeScript 7), Next.js 16.5 (App Router), and React
  Native 0.88 (typecheck against its own types, Metro dev and release bundles).
- Fixed: the web client failed a new Vite app's `tsc -b` (so `npm run build`) under TypeScript 7
  (WebSocket.send's type); the native client's Linking typing failed against real React Native
  types. Both clients are now type-checked with TypeScript 5 and the latest.
- The React Native template (index.js + App.tsx) gets the TypeScript client (a tie went to JS).
- uninstall: files git rewrote with CRLF (core.autocrlf) count as unchanged.
- Expo Router apps with no index file start from `app/_layout` (package.json is not edited).
- Next.js: when both `app/` and `src/app/` exist, the root one is used, as Next.js does
  (instrumentation-client went into `src/`). Next.js < 15.3 with a Pages Router and no
  `pages/_app` gets Next.js's default `_app` with the import, instead of stopping.
- A second DevScope process (another Claude Code session) can now drive the viewer: its tools
  are passed to the process that owns the port, and still return only constant strings.
- Web: analytics events from gtag / Google Tag Manager (`dataLayer`, also after GTM takes over
  `push`) and Segment (`window.analytics`); named EventSource events (`event: price`).
- Fixed: a response the app cancels (`reader.cancel()`, `body.cancel()`, leaving `for await`)
  was still downloaded up to 10 MB for DevScope's copy; now the download stops.
- Fixed: on Windows, `%NAME%`, `!`, `^` and `&` in arguments passed to npx / npm / claude could be
  changed by cmd.exe; arguments now arrive exactly (`.cmd` files included).
- Fixed: a viewer tab that stopped reading made the server buffer every new event for it; past
  64 MB of backlog the stream is closed, and the viewer reconnects and replays.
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
