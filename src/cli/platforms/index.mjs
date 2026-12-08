// The app types DevScope supports, most specific first: an app with react-native is React Native
// even though it also has react.
import native from './native/index.mjs';
import web from './web/index.mjs';
import { fail } from '../lib/output.mjs';

const PLATFORMS = [native, web];

export function detectPlatform(deps, ctx) {
  return PLATFORMS.find(p => p.matches(deps, ctx)) || fail('This does not look like a React or React Native app (no react or react-native dependency).');
}

/** The platform a manifest was made for (manifests from before web support are React Native). */
export function platformById(id = 'native') {
  return PLATFORMS.find(p => p.id === id) || fail(`Unknown platform "${id}" in .devscope.json.`);
}
