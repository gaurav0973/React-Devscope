# react-devscope

[![CI](https://github.com/gaurav0973/React-Devscope/actions/workflows/ci.yml/badge.svg)](https://github.com/gaurav0973/React-Devscope/actions/workflows/ci.yml)
[![npm](https://img.shields.io/npm/v/react-devscope)](https://www.npmjs.com/package/react-devscope)

A local viewer for what your React or React Native app does in development: API calls, screen /
route changes, WebSockets, server-sent events, console output and JS errors, live and in order.
Copy any call as cURL. Claude Code can point the viewer at things through an MCP server; the MCP
tools never return your app's data.

[![DevScope with a React Native app, a React (Vite) app and a Next.js app: each failing call found in the real viewer](docs/devscope-intro.gif)](docs/devscope-intro.mp4)

<sub>[Watch with sound (MP4)](docs/devscope-intro.mp4)</sub>

- **Works with:** React Native (incl. Expo) and React web (Vite, Create React App, webpack,
  Next.js).
- **Dev builds only:** the code DevScope adds sits behind your bundler's dev check, so production
  builds drop it. `devscope doctor --bundle` makes a real production build and checks.
- **Runs on:** Windows, macOS and Linux, with Node.js 22.13+.

## Install

### Let Claude Code do it

Open Claude Code in your app and say:

> Run `npx react-devscope init --dry-run`, show me the plan, and apply it with
> `npx react-devscope init` if I agree.

Or install the skill once (`npx react-devscope install-skill`) and then, in any React or React
Native project, say **"set up DevScope in this app"**. The skill runs the same `init` and
`doctor` commands, shows you the plan first and waits for your OK.

### Or run it yourself

```bash
cd your-app
npx react-devscope init --dry-run   # optional: shows every change, writes nothing
npx react-devscope init
```

`init` adds a `devscope/` folder and a one-line import at the start of your app. On React Native
it also adds a few marked lines. Every edit is marked `// devscope` and recorded in
`.devscope.json`. If the `claude` CLI is installed, it also registers the `devscope` MCP server for
this project and installs the setup skill (`--no-mcp` and `--no-skill` skip these).

Then start your app in dev mode and open **http://localhost:7788**. The viewer runs when Claude
Code is open in the project (it starts the MCP server), or with `npx react-devscope serve`.
`init` checks whether it is running and tells you if it is not.

Something not working? See [troubleshooting](docs/troubleshooting.md), including `npx` errors such
as `EOVERRIDE`.

To remove DevScope, run `npx react-devscope uninstall`: it restores every edited file byte for
byte.

## What `init` changes

The kind of app comes from `package.json`: `react-native` means React Native; otherwise `react`
or `next` means React web. If your entry file is somewhere else, pass `--entry=<file>`.

| App | Where DevScope starts | Other edits |
| --- | --- | --- |
| Vite | first line of the entry named in `index.html` (e.g. `src/main.tsx`) | none |
| Create React App / webpack | first line of `src/index.*` / `src/main.*` | none |
| Next.js 15.3+ | `instrumentation-client.ts` (created, or first line added) | none |
| Next.js < 15.3, App Router | `<DevScopeClient />` rendered first in `app/layout` `<body>` | none |
| Next.js < 15.3, Pages Router | first line of `pages/_app` (created if missing) | none |
| React Native / Expo | first line of `index.js` (or `App.tsx`; Expo Router: `app/_layout.tsx`) | one line after each `axios.create()` and navigation ref; push and WebView handlers wrapped |

## What it captures

**React web:** `fetch` and `XMLHttpRequest` are hooked globally, so anything built on them is
covered (axios, React Query, SWR, Apollo, RTK Query…). Route changes become screens (React
Router, Next.js, TanStack Router, hash routes).

**React Native:** `XMLHttpRequest` is hooked. React Native's `fetch` and axios both run on it, so
each call shows once. A native `fetch` that bypasses it (such as `expo/fetch`) is hooked too.
Screens come from React Navigation: `init` adds `attachNavigation(navigationRef)` after the ref
you pass to `<NavigationContainer ref={…}>`. Firebase Messaging, Notifee, Firebase Analytics,
Facebook AppEvents, WebEngage and Razorpay are hooked when they're in `package.json`.

The viewer's optional captures (realtime, console, links, analytics, push, payments, WebView) are
off by default. Turn them on in the viewer.

**Not captured:** Next.js server code (Server Components, route handlers, `getServerSideProps`,
Server Actions). Only what runs in the browser is captured: client fetches, client navigation and
RSC requests.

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
viewer. Claude Code can still read your project's files, like any agent in your repository.

## Privacy and limits

- The viewer listens on `127.0.0.1` only (port 7788; change it with `DEVSCOPE_PORT`). Events stay
  in memory and are never written to disk, so restarting the viewer wipes everything. The viewer
  page loads nothing external (strict Content-Security-Policy).
- The one opt-in exception is an extra port for phones on Wi-Fi, which only accepts events with a
  secret token. See [troubleshooting](docs/troubleshooting.md#network-port-for-phones-on-wi-fi).
- Browser pages may send events only if they're served from this computer (`http(s)://localhost`,
  `127.0.0.1`, `[::1]`, any port). Other sites open in your browser are refused. To allow another
  dev origin, set `DEVSCOPE_ORIGINS=http://myapp.test:8080`.
- **Masking is off by default** (`mask: false` in `devscopeConfig`): tokens, cookies and personal
  data show as they are. Set `mask: true` to replace sensitive keys in headers, bodies and query
  strings with `***` in the app, before anything is sent. Masking works on key names only: names,
  addresses and free text stay visible.
- A copied cURL carries live credentials. Re-running a POST, PUT or DELETE repeats its effect.
- If your app sets a Content-Security-Policy, allow `connect-src http://localhost:7788` in dev.
- DevScope is for dev builds. It's not an APM or a logging service.
- Large bodies are omitted and history is capped. [Details](docs/troubleshooting.md#limits).

## Contributing

See [CONTRIBUTING.md](CONTRIBUTING.md).

## License

MIT
