# React Native client

`devscope init` for React Native apps copies these files into the app (as `.ts`, or as `.js`
with the types stripped):

```
clients/native/devscope.ts            the client: XMLHttpRequest (so fetch and axios), a native fetch,
                                      WebSocket, EventSource, React Navigation screens, console, JS
                                      errors, links, push, analytics, payments, WebView messages
clients/native/inspect.ts             wrappers for background push handlers and WebView onMessage
                                      (part of release builds: there they return the handler as is)
clients/native/templates/boot.ts      boot file template (//@@IMPORTS and //@@HOOKS are filled in
                                      from the app's package.json by src/cli/platforms/native/boot.mjs)
clients/native/templates/devscopeConfig.ts
```

Everything else is loaded only behind `if (__DEV__)`, which Metro removes from release bundles
(`devscope doctor --bundle` builds one and checks).

`typecheck/shims.d.ts` and `tsconfig.json` are only for `npm run typecheck:client` (not shipped).
