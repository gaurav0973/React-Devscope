// The contract every app type (React Native, React web…) implements. Commands talk only to
// this interface, so a new kind of app is a new folder here, with no change to any command.
//
// @typedef {object} Platform
// @property {string} id                       stored in .devscope.json ("native", "web")
// @property {string} name                     for messages
// @property {(deps: object, ctx) => boolean} matches        is this app of this kind?
// @property {(ctx, pkg, deps) => Plan} plan                 what init adds and edits (no writes)
// @property {(ctx, manifest) => {path: string, body: string}[]} clientFiles
//           files that belong to DevScope (refreshed by update, compared by doctor)
// @property {(ctx, pkg, report) => boolean} handWired      no manifest: is DevScope wired by hand?
//           (reports what it finds, including missing DevScope files)
// @property {(ctx, manifest, report) => void} doctor       platform-specific checks
// @property {(ctx, pkg, deps, report) => void} bundleCheck  builds for production and checks no
//           DevScope code is in it
// @property {(ctx, report) => void} [environment]           extra doctor checks (adb…)
// @property {(meta) => string[]} nextSteps                 what to do after init
//
// Plan (see lib/manifest.mjs) also carries, for printing: label (one line about the app) and
// hooks (what will be captured).

/** Fails early, with a clear message, if a platform module misses part of the contract. */
export function definePlatform(p) {
  for (const k of ['id', 'name', 'matches', 'plan', 'clientFiles', 'handWired', 'doctor', 'bundleCheck', 'nextSteps']) {
    if (!(k in p)) throw new Error(`platform ${p.id || '?'}: missing ${k}`);
  }
  return Object.freeze(p);
}
