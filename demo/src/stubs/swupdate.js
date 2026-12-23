/* Demo stand-in for phone/src/lib/swupdate.js (demo/vite.config.js swaps it in):
 * the demo's service worker is its own (public/sw.js, registered by boot.js)
 * and never updates the app under the visitor. Same exports. */
/** @param {(why: VR.UpdateReloadReason) => void} _fn */
export function onBeforeUpdateReload(_fn) {}
export function updateReloading() {
  return false;
}
export function initUpdates() {}
