# Troubleshooting

## `npx` fails in your app (`EOVERRIDE` and other npm errors)

npx reads your app's `package.json` before it runs anything, so an error in that file stops every
npx command in the folder, react-devscope included. A common one is `EOVERRIDE: Override for
zod@^4.6.7 conflicts with direct dependency`: the same package has one version in `dependencies`
and another in `overrides`.

- **Fix it:** make the override follow the dependency, e.g. `"overrides": { "zod": "$zod" }`.
  `init` and `doctor` find these overrides and print the exact edit.
- **Or work around it, from inside the app:** `npx --prefix .. react-devscope init`. `--prefix ..`
  makes npx read the parent folder's package.json instead of yours (it writes nothing there);
  DevScope still sets up the current folder. The same works for `doctor`, `update` and
  `uninstall`. Or pass the app's path from outside: `cd .. && npx react-devscope init ./your-app`.

The MCP server `init` registers already runs npx outside your app (`--prefix` the temp folder), so
it starts even while the error is there.

## The viewer isn't running after `init`

- **You ran `init` from inside Claude Code.** That session opened before the MCP was registered, so
  it does not start the viewer. Run `/mcp` and reconnect devscope, or restart Claude Code.
- **Or start it yourself:** `npx react-devscope serve`, then open http://localhost:7788.

## No events appear

- **Dev server was already running.** Stop it and start it again so it loads DevScope.
- Run `npx react-devscope doctor --bundle` to check the setup.

## Physical devices

- **Android device:** run `adb reverse tcp:7788 tcp:7788`.
- **iPhone, or any phone on Wi-Fi:** it can't reach `127.0.0.1`. Use the opt-in network port
  below.

### Network port for phones on Wi-Fi

1. Start DevScope with `DEVSCOPE_LAN_TOKEN=<a secret of 16+ characters>`.
2. Set the same secret as `token` in the app's `devscopeConfig`.
3. For Claude Code, register it with
   `claude mcp add devscope -e DEVSCOPE_LAN_TOKEN=... -- npx -y react-devscope serve`.

DevScope then also listens on port 7789 (`DEVSCOPE_LAN_PORT`) on your network.

- That port only takes events in: `POST /ingest` with the token, never from a browser page.
- The viewer, its stream and every control stay on `127.0.0.1`.
- The app finds your computer through Metro's address. Your firewall may ask you to allow Node.js
  on private networks.

## Limits

- A body over 10 MB shows as `[body omitted: too large]`.
- The viewer keeps at most 2000 events and about 300 MB of bodies. Beyond that the oldest go
  first, console lines first when they make up over half.
- Only one viewer port: a second DevScope process (another Claude Code session) passes its
  commands to the one already running.
