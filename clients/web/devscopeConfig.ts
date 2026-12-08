// DevScope settings for this app (web). Used in dev builds only.
import type { DevScopeWebConfig } from './devscope';

export const DEVSCOPE_CONFIG: DevScopeWebConfig = {
  // Where the DevScope viewer listens (start it from Claude Code, or run: devscope serve).
  url: 'http://localhost:7788',
  // false: tokens, cookies and personal data show as they are (and a copied cURL works as is).
  // true: sensitive keys in headers, bodies and query strings become *** in the page,
  // before anything is sent.
  mask: false,
  // More keys to mask when mask is true, e.g. ['customerId'].
  sensitiveKeys: [],
  // Calls to leave out: part of the URL, or a RegExp, e.g. ['google-analytics.com'].
  ignoreUrls: [],
  // Screen names come from the URL path (/orders/42 -> /orders/:id). To name them yourself:
  // screenName: loc => loc.pathname.split('/')[1] || 'home',
};
