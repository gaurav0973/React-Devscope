// DevScope wrappers for app handlers that run outside the normal app start: background push
// handlers (Firebase, Notifee) and WebView onMessage props. devscope init wraps them in the app's
// code, so this file IS part of release builds: there each wrapper returns the handler itself,
// and DevScope's client is only loaded behind __DEV__ (Metro drops it from release bundles).
declare const __DEV__: boolean;
declare const require: (id: string) => any;

type Handler<A extends unknown[], R> = (...args: A) => R;

function client(): any {
  try {
    return __DEV__ ? require('./devscope') : null;
  } catch {
    return null;
  }
}

/** Reports each background push message ('firebase' or 'notifee'), then runs the app's handler. */
export function inspectPushHandler<A extends unknown[], R>(source: string, handler: Handler<A, R>): Handler<A, R> {
  if (!__DEV__ || typeof handler !== 'function') return handler;
  return function (this: unknown, ...args: A): R {
    const ds = client();
    if (ds) ds.pushEvent(source, 'background', args[0]);
    return handler.apply(this, args);
  };
}

/** Reports each message a WebView posts to the app, then runs the app's onMessage. */
export function inspectWebViewMessage<A extends unknown[], R>(screen: string, handler: Handler<A, R>): Handler<A, R> {
  if (!__DEV__ || typeof handler !== 'function') return handler;
  return function (this: unknown, ...args: A): R {
    const ds = client();
    if (ds) ds.webViewEvent(screen, args[0]);
    return handler.apply(this, args);
  };
}
