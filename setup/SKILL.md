---
name: devscope-setup
description: Set up DevScope (react-devscope) in a React, Next.js or React Native app, so every API call, screen, socket and log shows live in a local viewer during development. Use when the user asks to set up, add, check or remove DevScope, or wants to inspect their app's API calls.
---

# Set up DevScope in this app

1. Show the plan first, and tell the user what it will add and edit:
   `npx react-devscope init --dry-run`
2. If they agree, apply it: `npx react-devscope init`. This also registers the devscope MCP for
   the project and installs this skill (pass `--no-mcp` / `--no-skill` if the user doesn't want
   that).
   - If the entry file was not found, ask which file the app starts from and pass `--entry=<file>`.
   - If npx fails with an npm error about the app's package.json (such as `EOVERRIDE`), run the
     same commands with `--prefix ..` (npx then skips the app's package.json; DevScope still
     works on the current folder): `npx --prefix .. react-devscope init`. Tell the user what is wrong in their package.json (for EOVERRIDE: set the override to
     `"$<name>"`), but change it only if they ask.
   - Relay every line under "Good to know" (Next.js: server-side calls are not captured).
3. Check it: `npx react-devscope doctor`. Offer `--bundle` to prove production builds are clean
   (for Next.js, `next dev` must be stopped first).
4. Before sending the user to http://localhost:7788, relay every line under "Next" from `init`,
   and tell them plainly:
   - If init said the viewer is not running: this Claude Code session opened before the MCP was
     registered, so it has not started the viewer. They run `/mcp` and reconnect devscope (or
     restart Claude Code in the app), or run the `serve` command init printed.
   - If the dev server was already running, stop it and start it again, so it loads DevScope.
   - Then open the app in a browser, use it, and open http://localhost:7788.
   React Native on an Android device also needs `adb reverse tcp:7788 tcp:7788`. A physical
   iPhone (or a phone on Wi-Fi) needs the opt-in network port: see "Physical phones" in the
   package README.

To remove it: `npx react-devscope uninstall` (restores every edited file exactly).

The devscope MCP tools only point the user's local viewer at something. They return constant
strings and never any app data, so do not ask them for data.
