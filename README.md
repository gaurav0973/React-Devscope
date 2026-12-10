<div align="center">

# 🔭 react-devscope

**See every API call, screen, socket and log your app makes, live, in one local viewer.**

React · Next.js · React Native · Expo

[![npm](https://img.shields.io/npm/v/react-devscope?style=flat-square&color=cb3837)](https://www.npmjs.com/package/react-devscope)
[![CI](https://img.shields.io/github/actions/workflow/status/gaurav0973/React-Devscope/ci.yml?style=flat-square&label=CI)](https://github.com/gaurav0973/React-Devscope/actions/workflows/ci.yml)
[![license](https://img.shields.io/npm/l/react-devscope?style=flat-square)](LICENSE)

[![DevScope with a React Native app, a React (Vite) app and a Next.js app: each failing call found in the real viewer](docs/devscope-intro.gif)](docs/devscope-intro.mp4)

</div>

## Quick start

```bash
cd your-app
npx react-devscope init
```

Start your app in dev mode and open **http://localhost:7788**.

Prefer Claude Code? Tell it: *"Run `npx react-devscope init --dry-run`, show me the plan, and apply
it if I agree."*

## Highlights

- **Everything in order:** API calls, route changes, WebSockets, SSE, console output and JS errors.
- **Copy any call as cURL.**
- **Dev builds only:** production builds drop it. `devscope doctor --bundle` checks.
- **Local only:** `127.0.0.1`, in memory, nothing external.
- **Claude Code aware:** an MCP server lets Claude drive the viewer. Its tools never return your
  app's data.
- Windows, macOS, Linux. Node.js 22.13+.

## What it captures

- **React web:** `fetch` and `XMLHttpRequest` (so axios, React Query, SWR, Apollo…) and route
  changes (React Router, Next.js, TanStack Router).
- **React Native:** `XMLHttpRequest` (so `fetch` and axios), React Navigation screens, and push,
  analytics, payments and WebView when those packages are present.

> [!NOTE]
> Next.js server code (Server Components, route handlers, Server Actions) is not captured, only
> what runs in the browser.

## Commands

| Command | What it does |
| --- | --- |
| `init [app] [--dry-run]` | Set up your app and Claude Code. `--dry-run` writes nothing. |
| `doctor [app] [--bundle]` | Check the setup, and optionally a real production build |
| `update [app]` | Refresh client files after upgrading |
| `uninstall [app]` | Remove DevScope and restore every edited file |
| `serve` | Viewer + MCP server |
| `install-skill` | Install the Claude Code setup skill |

Run with `npx react-devscope <command>`. Every edit `init` makes is marked `// devscope`. Not
working? See [troubleshooting](docs/troubleshooting.md).

## Privacy

- The viewer listens on `127.0.0.1:7788` only (`DEVSCOPE_PORT` to change). Events stay in memory.
- Only pages served from localhost may send events (`DEVSCOPE_ORIGINS` to allow another).
- Phones on Wi-Fi need an opt-in token port: see
  [troubleshooting](docs/troubleshooting.md#network-port-for-phones-on-wi-fi).

> [!WARNING]
> Masking is **off** by default: tokens and personal data show as they are. Set `mask: true` in
> `devscopeConfig` to hide sensitive keys. A copied cURL carries live credentials.

## Contributing

See [CONTRIBUTING.md](CONTRIBUTING.md).

## License

[MIT](LICENSE)
