// DevScope settings for this app (React Native). Used in dev builds only.
import type { DevScopeConfig } from './devscope';

export const DEVSCOPE_CONFIG: DevScopeConfig = {
  // Where the DevScope viewer listens (start it from Claude Code, or run: devscope serve).
  // Leave it out to use http://localhost:7788 (iOS simulator; Android after
  // "adb reverse tcp:7788 tcp:7788"), or 10.0.2.2:7788 on an Android emulator without adb reverse.
  // url: 'http://localhost:7788',
  // false: tokens, cookies and personal data show as they are (and a copied cURL works as is).
  // true: sensitive keys in headers, bodies and query strings become *** in the app,
  // before anything is sent.
  mask: false,
  // More keys to mask when mask is true, e.g. ['customerId'].
  sensitiveKeys: [],
  // Calls to leave out: part of the URL, or a RegExp, e.g. ['google-analytics.com'].
  ignoreUrls: [],
};
