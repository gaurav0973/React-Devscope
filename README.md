# react-devscope

See, live and in order, everything your app does in development: API calls, screen / route
changes, sockets, server-sent events, console output and JS errors. Works with **React Native**
and **React web** (Vite, Create React App, **Next.js**, webpack). Copy any call as cURL.
Claude Code can drive the viewer, but it never receives the data.

Dev builds only: production / release builds contain no DevScope code (and `devscope doctor
--bundle` proves it with a real build).

## Quick start

```bash
cd your-app
npx react-devscope init --dry-run   # shows every change, writes nothing
npx react-devscope init             # applies it, registers the devscope MCP for Claude Code
npx react-devscope serve            # viewer on http://localhost:7788 (Claude Code starts it for you)
npx react-devscope doctor --bundle  # checks the setup, including a real production build
```

Then run your app in dev mode and open **http://localhost:7788**. Or install it once with
`npm i -g react-devscope` and use `devscope <command>`.

Requires Node.js 22.13+.

## What `init` does

The kind of app is read from `package.json`: `react-native` means React Native; otherwise
`react` / `next` means React web. Every edit is marked `// devscope` and recorded in
`.devscope.json`; `devscope uninstall` restores every file byte for byte.

| App | Where DevScope starts | Other edits |
| --- | --- | --- |
| Vite | first line of the entry in `index.html` (e.g. `src/main.tsx`) | none |
| Create React App / webpack | first line of `src/index.*` / `src/main.*` | none |
| Next.js 15.3+ | `instrumentation-client.ts` (created, or first line added) | none |
| Next.js < 15.3, App Router | `<DevScopeClient />` rendered first in `app/layout` `<body>` | none |
| Next.js < 15.3, Pages Router | first line of `pages/_app` (created if there is none) | none |
| React Native / Expo | first line of `index.js` (or `App.tsx`; Expo Router: `app/_layout.tsx`) | one line after each `axios.create()` and navigation ref; push and WebView handlers wrapped |

Pass `--entry=<file>` if your entry is somewhere else.

**React web** hooks `fetch` and `XMLHttpRequest` globally (so axios, React Query, SWR, Apollo,
RTK Query… are covered with no extra setup), and turns route changes into screens (React Router,
Next.js, TanStack Router, hash routes). The boot file calls `installDevScope()` behind the
bundler's dev check (`import.meta.env.DEV` or `process.env.NODE_ENV === 'development'`), so the
bundler drops it from production builds.

**React Native** hooks `XMLHttpRequest`, which React Native's `fetch` and axios both run on, so
every API call shows once (a native `fetch` that bypasses it, such as `expo/fetch`, is hooked
too). Screens come from React Navigation: `init` adds `attachNavigation(navigationRef)` after the
ref you pass to `<NavigationContainer ref={…}>`. Firebase messaging, Notifee, Firebase Analytics,
Facebook AppEvents, WebEngage and Razorpay are hooked when they are in `package.json`. Android:
run `adb reverse tcp:7788 tcp:7788` (an emulator without it is found at `10.0.2.2`).

The viewer's optional switches (realtime, console, links, analytics, push, payments, WebView)
are off by default; turn them on in the viewer. On the web, analytics means gtag / Google Tag
Manager (`dataLayer`) and Segment (`window.analytics`).

**Next.js:** only browser-side activity is captured (client fetches, client navigation, RSC
requests). Calls made on the server (Server Components, route handlers, `getServerSideProps`)
never run in the browser, so DevScope does not see them.

## Commands

```
devscope init [app] [--dry-run] [--no-mcp] [--entry=<file>]
devscope doctor [app] [--bundle]
devscope update [app]        refresh the client files after upgrading react-devscope
devscope uninstall [app]     remove DevScope and restore every edited file
devscope serve               viewer + MCP server (what Claude Code runs)
devscope install-skill       Claude Code skill: say "set up DevScope in this app"
```

## Claude Code

`init` registers the `devscope` MCP server for the project. Ask Claude things like:

- "show the API calls for the Orders screen" (or "for /orders")
- "open the latest /menu call"
- "show only failed calls"
- "filter the viewer to orders"
- "clear the viewer"

Every MCP tool returns only one of a few constant strings, such as `Shown in local viewer.`:
no counts, names, URLs, status codes or snippets ever reach Claude.

## Privacy and safety

- The viewer listens on `127.0.0.1` only. Events are kept in memory (2000 events, about 300 MB
  of bodies) and never written to disk; restarting wipes everything. No outbound network calls;
  the viewer page loads nothing external (strict CSP).
- Browser pages may send events only if they are served from this computer
  (`http(s)://localhost`, `127.0.0.1`, `[::1]`, any port). Other websites open in your browser
  are refused. To allow another dev origin: `DEVSCOPE_ORIGINS=http://myapp.test:8080`.
- **Masking is off by default** (`mask: false` in `devscopeConfig`): tokens, cookies and personal
  data show as they are, and a copied cURL works as is. Set `mask: true` to replace sensitive
  keys in headers, bodies and query strings with `***` *in the app*, before anything is sent.
  Masking is key-based: names, addresses and free text stay visible.
- A copied cURL carries live credentials. Re-running a POST, PUT or DELETE repeats its effect.
- If your app sets a Content-Security-Policy, allow `connect-src http://localhost:7788` in dev.
- **Physical phones on Wi-Fi** (an iPhone, or Android without USB) cannot reach `127.0.0.1`.
  Opt in by starting DevScope with `DEVSCOPE_LAN_TOKEN=<a secret of 16+ characters>` (for
  Claude Code: `claude mcp add devscope -e DEVSCOPE_LAN_TOKEN=... -- npx -y react-devscope serve`)
  and setting the same secret as `token` in the app's `devscopeConfig`. DevScope then also
  listens on port 7789 (`DEVSCOPE_LAN_PORT`) of your network, which **only takes events in**:
  `POST /ingest` with the token, never from a browser page. The viewer, its stream and every
  control stay on `127.0.0.1`, so nothing on the network can read your data. The app finds the
  computer through Metro's address. Your firewall may ask to allow Node.js on private networks.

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

Adding a kind of app means adding a folder in `src/cli/platforms/` that implements
`platform.mjs`, and listing it in `platforms/index.mjs`. Adding a bundler means adding one entry
to `platforms/web/flavors.mjs`.

## Development

```bash
npm install
npm test                  # unit, CLI round-trips (Vite, CRA, Next.js 13/14/15, React Native, Expo)
                          # and client e2e (simulated browser and React Native runtime)
npm run typecheck:client  # strict TypeScript check of both clients
npm pack --dry-run        # what would be published
```
