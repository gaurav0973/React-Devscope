# react-devscope

[![CI](https://github.com/gaurav0973/React-Devscope/actions/workflows/ci.yml/badge.svg)](https://github.com/gaurav0973/React-Devscope/actions/workflows/ci.yml)
[![npm](https://img.shields.io/npm/v/react-devscope)](https://www.npmjs.com/package/react-devscope)

A local viewer for what your React or React Native app does in development: API calls, screen /
route changes, WebSockets, server-sent events, console output and JS errors, live and in order.
Copy any call as cURL. Claude Code can point the viewer at things through an MCP server; the MCP
tools never return your app's data.

[![DevScope with a React Native app, a React (Vite) app and a Next.js app: each failing call found in the real viewer](docs/devscope-intro.gif)](docs/devscope-intro.mp4)

<sub>15 seconds, one viewer for React Native, React and Next.js. The viewer in it is the real one,
captured from <code>devscope serve</code>. [Watch with sound (MP4)](docs/devscope-intro.mp4).</sub>

- **Works with:** React Native (incl. Expo) and React web (Vite, Create React App, webpack,
  Next.js).
- **Dev builds only:** the code DevScope adds sits behind your bundler's dev check, so production
  builds drop it. `devscope doctor --bundle` makes a real production build and checks.
- **Local only:** the viewer listens on `127.0.0.1`, keeps events in memory, and makes no outbound
  network calls.
- **Runs on:** Windows, macOS and Linux. CI runs every test on all three, with Node 22.13 and
  the current LTS.
- **Needs:** Node.js 22.13+.

## Install

### Recommended: let Claude Code do it

Open Claude Code in your app and say:

> Run `npx react-devscope init --dry-run`, show me the plan, and apply it with
> `npx react-devscope init` if I agree.

Or install the skill once (`npx react-devscope install-skill`) and then, in any React or React
Native project, say **"set up DevScope in this app"**. The skill runs the same `init` and
`doctor` commands, shows you the plan first and waits for your OK.

### Or run it yourself (one command)

```bash
cd your-app
npx react-devscope init --dry-run   # optional: shows every change, writes nothing
npx react-devscope init
```

Either way, `init` does both halves of the setup:

1. **Your app:** adds a `devscope/` folder and a one-line import at the start of your app. On
   React Native it also adds a few marked lines (see the table below). Every edit is marked
   `// devscope` and recorded in `.devscope.json`.
2. **Claude Code (only if the `claude` CLI is installed):**
   - registers the `devscope` MCP server for this project (local scope: stored in your Claude Code
     settings, not in the app)
   - installs the setup skill at `~/.claude/skills/devscope-setup/SKILL.md`

   `--no-mcp` and `--no-skill` skip these. Without Claude Code, `init` prints the commands to run
   later.

Then start your app in dev mode and open **http://localhost:7788**. The viewer runs when Claude
Code is open in the project (it starts the MCP server), or with `npx react-devscope serve`.
`init` checks whether it is running and tells you if it is not.

- **Ran `init` from inside Claude Code?** That session opened before the MCP was registered, so
  it does not start the viewer. Run `/mcp` and reconnect devscope, or restart Claude Code.
- **Dev server already running?** Stop it and start it again, so it loads DevScope.

Check the setup any time with `npx react-devscope doctor --bundle`. To remove DevScope, run
`npx react-devscope uninstall`: it restores every edited file byte for byte.

### If `npx` fails in your app (`EOVERRIDE` and other npm errors)

npx reads your app's `package.json` before it runs anything, so an error in that file stops
every npx command in the folder, react-devscope included. A common one is `EOVERRIDE: Override
for zod@^4.6.7 conflicts with direct dependency`: the same package has one version in
`dependencies` and another in `overrides`.

- **Fix it:** make the override follow the dependency, e.g. `"overrides": { "zod": "$zod" }`.
  `init` and `doctor` find these overrides and print the exact edit.
- **Or work around it, from inside the app:** `npx --prefix .. react-devscope init`. `--prefix ..`
  makes npx read the parent folder's package.json instead of yours (it writes nothing there);
  DevScope still sets up the current folder. The same works for `doctor`, `update` and
  `uninstall`. Or pass the app's path from outside: `cd .. && npx react-devscope init ./your-app`.

The MCP server `init` registers already runs npx outside your app (`--prefix` the temp folder),
so it starts even while the error is there.

## What `init` changes

The kind of app comes from `package.json`: `react-native` means React Native; otherwise `react`
or `next` means React web.

| App | Where DevScope starts | Other edits |
| --- | --- | --- |
| Vite | first line of the entry named in `index.html` (e.g. `src/main.tsx`) | none |
| Create React App / webpack | first line of `src/index.*` / `src/main.*` | none |
| Next.js 15.3+ | `instrumentation-client.ts` (created, or first line added) | none |
| Next.js < 15.3, App Router | `<DevScopeClient />` rendered first in `app/layout` `<body>` | none |
| Next.js < 15.3, Pages Router | first line of `pages/_app` (created if missing) | none |
| React Native / Expo | first line of `index.js` (or `App.tsx`; Expo Router: `app/_layout.tsx`) | one line after each `axios.create()` and navigation ref; push and WebView handlers wrapped |

If your entry file is somewhere else, pass `--entry=<file>`.

## What it captures

**React web:** `fetch` and `XMLHttpRequest` are hooked globally, so anything built on them is
covered (axios, React Query, SWR, Apollo, RTK Query…). Route changes become screens (React
Router, Next.js, TanStack Router, hash routes). The boot file calls `installDevScope()` behind
`import.meta.env.DEV` or `process.env.NODE_ENV === 'development'`.

**React Native:** `XMLHttpRequest` is hooked. React Native's `fetch` and axios both run on it, so
each call shows once. A native `fetch` that bypasses it (such as `expo/fetch`) is hooked too.
Screens come from React Navigation: `init` adds `attachNavigation(navigationRef)` after the ref
you pass to `<NavigationContainer ref={…}>`. Firebase Messaging, Notifee, Firebase Analytics,
Facebook AppEvents, WebEngage and Razorpay are hooked when they're in `package.json`.

The viewer's optional captures (realtime, console, links, analytics, push, payments, WebView) are
off by default. Turn them on in the viewer. On the web, analytics means gtag / Google Tag Manager
(`dataLayer`) and Segment (`window.analytics`).

## What it does not do

- **Next.js server code is not captured:** Server Components, route handlers,
  `getServerSideProps` and Server Actions run on the server, out of DevScope's reach. Only what
  runs in the browser is captured: client fetches, client navigation, and RSC requests.
- **No production use:** DevScope is for dev builds. It's not an APM or a logging service, and it
  doesn't store history: restarting the viewer wipes everything.
- **No masking by default:** tokens, cookies and personal data show as they are (see Privacy).
- **Physical devices need extra steps:** an Android device needs `adb reverse tcp:7788
  tcp:7788`. An iPhone, or any phone on Wi-Fi, needs the opt-in network port (see Privacy).
- **Bodies and history are capped:** a body over 10 MB shows as `[body omitted: too large]`. The
  viewer keeps at most 2000 events and about 300 MB of bodies. Beyond that the oldest go first,
  console lines first when they make up over half.
- **Claude Code is not the only client:** the MCP tools return no app data, but Claude Code can
  still read your project's files, like any agent in your repository.
- **Only one viewer port:** a second DevScope process (another Claude Code session) passes its
  commands to the one already running.

## Commands

```
devscope init [app] [--dry-run] [--entry=<file>] [--no-mcp] [--no-skill]
devscope doctor [app] [--bundle]   check the setup; --bundle also checks a real production build
devscope update [app]              refresh the client files after upgrading react-devscope
devscope uninstall [app]           remove DevScope and restore every edited file
devscope serve                     viewer + MCP server (what Claude Code runs)
devscope install-skill             install only the Claude Code skill
```

`app` defaults to the current folder. Run them with `npx react-devscope <command>`, or install
the package once (`npm i -g react-devscope`) and use `devscope <command>`.

`uninstall` keeps the MCP registration (`claude mcp remove devscope -s local`) and the skill
(delete `~/.claude/skills/devscope-setup`). Remove those by hand if you want them gone.

## Claude Code

With the MCP registered, you can ask Claude things like:

- "show the API calls for the Orders screen" (or "for /orders")
- "open the latest /menu call"
- "show only failed calls"
- "filter the viewer to orders"
- "clear the viewer"

Each MCP tool returns one of a few constant strings, such as `Shown in local viewer.`. No counts,
names, URLs, status codes or bodies reach Claude through these tools. You read the results in the
viewer.

## Privacy and safety

- The viewer listens on `127.0.0.1` only. Events stay in memory and are never written to disk.
  The viewer page loads nothing external (strict Content-Security-Policy).
- Browser pages may send events only if they're served from this computer (`http(s)://localhost`,
  `127.0.0.1`, `[::1]`, any port). Other sites open in your browser are refused. To allow another
  dev origin, set `DEVSCOPE_ORIGINS=http://myapp.test:8080`.
- **Masking is off by default** (`mask: false` in `devscopeConfig`). Set `mask: true` to replace
  sensitive keys in headers, bodies and query strings with `***` in the app, before anything is
  sent. Masking works on key names only: names, addresses and free text stay visible.
- A copied cURL carries live credentials. Re-running a POST, PUT or DELETE repeats its effect.
- If your app sets a Content-Security-Policy, allow `connect-src http://localhost:7788` in dev.
- The port is 7788. Change it with `DEVSCOPE_PORT`.
- **Physical phones on Wi-Fi** can't reach `127.0.0.1`. To opt in, start DevScope with
  `DEVSCOPE_LAN_TOKEN=<a secret of 16+ characters>` and set the same secret as `token` in the
  app's `devscopeConfig`. For Claude Code, register it with
  `claude mcp add devscope -e DEVSCOPE_LAN_TOKEN=... -- npx -y react-devscope serve`.
  - DevScope then also listens on port 7789 (`DEVSCOPE_LAN_PORT`) on your network.
  - That port only takes events in: `POST /ingest` with the token, never from a browser page.
  - The viewer, its stream and every control stay on `127.0.0.1`.
  - The app finds your computer through Metro's address. Your firewall may ask you to allow
    Node.js on private networks.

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

To add a kind of app, add a folder in `src/cli/platforms/` that implements `platform.mjs` and
list it in `platforms/index.mjs`. To add a bundler, add one entry to `platforms/web/flavors.mjs`.

## Development

```bash
npm install
npm test                  # unit, CLI round-trips (Vite, CRA, Next.js 13/14/15, React Native, Expo)
                          # and client e2e (simulated browser and React Native runtime)
npm run typecheck:client  # strict TypeScript check of both clients
npm pack --dry-run        # what would be published
```

## License

MIT
