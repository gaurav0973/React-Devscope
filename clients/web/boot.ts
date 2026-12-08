// DevScope boot (web): imported first by the app entry, so the first API call is captured.
// Dev builds only: in a production build the condition below is false, the bundler removes
// the call, and DevScope's code is left out (check with: devscope doctor --bundle).
import { installDevScope } from './devscope';
import { DEVSCOPE_CONFIG } from './devscopeConfig';

if (/*@@DEV*/) installDevScope(DEVSCOPE_CONFIG);
