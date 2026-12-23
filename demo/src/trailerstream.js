/* Demo stand-in for src/lib/trailerstream.js (demo/vite.config.js swaps it in).
 * The real one has reel-api fetch the trailer from YouTube and feeds its fMP4
 * segments to a MediaSource; in the demo every library title's trailer is
 * already a file (media/<id>.mp4), so the player gets its URL as is. A trailer
 * the demo doesn't have fails, and the app falls back to YouTube as it would
 * when yt-dlp breaks. Same contract: { url, stop }, onInfo / onFail. */

/** @param {string} id YouTube video id @param {VR.TrailerSourceHooks} hooks @returns {VR.TrailerSource} */
export function createTrailerSource(id, { onFail, onInfo }) {
  const t = /** @type {any} */ (globalThis).__vrDemo?.trailerByYoutube(id);
  // after the caller's startPlayback(): onFail/onInfo expect the run to have started
  if (!t) {
    queueMicrotask(() => onFail(new Error('This trailer isn’t part of the demo')));
    return { url: '', stop() {} };
  }
  queueMicrotask(() => onInfo(/** @type {any} */ ({ id, state: 'ready', complete: true, duration: t.duration, width: t.width, height: t.height, codecs: 'avc1.64001e,mp4a.40.2', hdr: null, subs: null })));
  return { url: t.url, stop() {} };
}
