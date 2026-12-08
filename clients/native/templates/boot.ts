// DevScope boot (React Native): imported first by the app entry, so the first API call is
// captured. Dev builds only: Metro replaces __DEV__ with false in release builds and removes the
// block below, so DevScope's code is left out (check with: devscope doctor --bundle).
// The SDKs imported here are the app's own (found in package.json): DevScope listens to them.
//@@IMPORTS

if (__DEV__) {
  const ds = require('./devscope');
  ds.installDevScope(require('./devscopeConfig').DEVSCOPE_CONFIG);
//@@HOOKS
}
