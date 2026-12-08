# React Native client

`devscope init` for React Native apps copies these files into the app:

```
clients/native/devscope.ts            the client (hooks fetch, axios, WebSocket, navigation…)
clients/native/inspect.ts             wrappers for push handlers and WebView messages
clients/native/templates/boot.ts      boot file template (//@@IMPORTS and //@@HOOKS are filled in)
clients/native/templates/devscopeConfig.ts
```

They are not in this copy yet. Until they are, `devscope init` stops with a clear message
for React Native apps, while React web apps are unaffected.
