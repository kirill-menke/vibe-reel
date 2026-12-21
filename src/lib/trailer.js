/* Trailers — played in our own player (openTrailer), with the TV's YouTube app
 * as the fallback (playTrailer).
 *
 * In-app: reel-api fetches the video with yt-dlp and remuxes it to fMP4
 * segments; trailerstream.js preloads a few seconds and feeds them to the
 * <video> through MSE (see there, and playTrailerStream in player.svelte.js).
 * When that fails — yt-dlp broken by a YouTube change, the NAS down — the
 * trailer opens in the YouTube app instead, with a toast saying so.
 *
 * The YouTube-app path:
 *
 * Every trailer this app knows about is a YouTube video: Jellyfin's
 * `RemoteTrailers` (TMDB's list, on a library movie or series), Radarr's
 * `youTubeTrailerId` (mlMetadata's `trailer`, for a movie not in the library)
 * and, for a show neither has one for, reel-api's YouTube search
 * (findShowTrailer below).
 * There are no local trailer files on the NAS (LocalTrailerCount 0 everywhere,
 * measured 2026-09-28), and an embedded player is no option from a file://
 * origin, so the trailer opens in `youtube.leanback.v4` through the
 * applicationManager — the same launch the launcher does, which a web app may
 * call. Measured on the TV: YouTube comes forward, shows its "Who's watching?"
 * picker if it has several profiles, then plays `#/watch?v=…`. Back in YouTube
 * stays in YouTube; relaunching VibeReel resumes it on the same page
 * (lifecycle.js restores focus). */

import { playTrailerStream } from './player.svelte.js';
import { toast } from './toast.svelte.js';
import { mlTrailer } from './medialib.js';

const YT_APP = 'youtube.leanback.v4';

const MORE_TRIED = 2;   // each failed try is a few seconds under the loading card
/* The Trailer button: `title` and `art` (a backdrop URL) dress the loading card
 * and the OSD. `more`: the title's other trailers, best first — tried in turn
 * when one can't be had (a removed or region-blocked video: "This video is not
 * available", 2026-12-20) before the YouTube app is the answer. */
/** @param {string | null | undefined} id YouTube video id (none: a no-op) @param {{ title?: string | null, art?: string | null, more?: string[] }} [dress] */
export function openTrailer(id, { title, art, more = [] } = {}) {
  if (!id) return;
  playTrailerStream({
    id,
    title,
    art,
    more: more.filter((m) => m !== id).slice(0, MORE_TRIED),
    onFail: (/** @type {Error} */ e, /** @type {string | undefined} */ last) => {
      const yt = last || id;
      if (__PHONE__ && __WEB__) {
        // (the desktop player shows its own error card and never gets here —
        // playTrailerStream — but should it: one sentence, the raw yt-dlp
        // error in the console, not an 8-line toast over the page)
        console.warn('Trailer failed:', e);
        toast('This trailer can’t play here — opening it on YouTube');
        playTrailer(yt).then((ok) => ok || toast('Your browser blocked the YouTube tab'));
        return;
      }
      toast('Couldn’t load the trailer here (' + ((e && e.message) || 'error') + ') — opening YouTube');
      playTrailer(yt).then((ok) => ok || toast('Couldn’t open YouTube either'));
    }
  });
}

/* A YouTube video id out of any of the URL shapes TMDB hands out. */
/** @param {string | null | undefined} url @returns {string | null} the 11-character id */
export function youtubeId(url) {
  const m = /(?:youtube\.com\/(?:watch\?(?:.*&)?v=|embed\/|v\/|shorts\/)|youtu\.be\/)([\w-]{11})/.exec(url || '');
  return m ? m[1] : null;
}

/* Every YouTube trailer of a Jellyfin item's RemoteTrailers, best first. TMDB's
 * list mixes in teasers, clips and featurettes, sometimes ahead of the trailer:
 * an "Official Trailer" wins, then any trailer, then a teaser; ties keep TMDB's
 * order. A dub only comes before what's left when no undubbed trailer or teaser
 * is listed: every dubbed trailer stays between a teaser (2) and a clip (0) —
 * 'Official Trailer' dub 1.5, plain 'Trailer' dub 0.5. */
/** @param {Jf.BaseItemDto | null | undefined} item @returns {string[]} YouTube ids */
export function trailerIds(item) {
  /** @type {{ id: string, score: number }[]} */
  const all = [];
  for (const t of (item && item.RemoteTrailers) || []) {
    const id = youtubeId(t.Url);
    if (!id || all.some((x) => x.id === id)) continue;
    const n = (t.Name || '').toLowerCase();
    let score = 0;
    if (/trailer/.test(n)) score += 4;
    if (/official/.test(n)) score += 1;
    if (/teaser/.test(n)) score += 2;
    if (/\bdub/.test(n)) score -= 3.5;
    all.push({ id, score });
  }
  // Array.prototype.sort is stable: ties keep TMDB's order
  return all.sort((a, b) => b.score - a.score).map((x) => x.id);
}

/* The best of them (the Trailer button), or null. */
/** @param {Jf.BaseItemDto | null | undefined} item @returns {string | null} a YouTube id */
export function pickTrailer(item) {
  return trailerIds(item)[0] || null;
}

/* A show's trailer where Jellyfin's TMDB list has none: a show not in the
 * library (LookupDetail — Sonarr's metadata has no trailers), or one TMDB lists
 * no YouTube trailer for (SeriesDetail). reel-api searches YouTube for it and
 * answers only a result that is certainly this show's official trailer
 * (mlTrailer; backend showtrailers.py), else null — then there is no button.
 * Asked in idle time: a fetch costs the TV 3–9 ms of main thread, unwanted on
 * the navigation task. `onFound(id)` runs only with an id, and never after the
 * returned cancel (a screen's onMount teardown): a late answer writes nothing. */
/** @param {string | null | undefined} tvdbId @param {(id: string) => void} onFound @returns {() => void} cancel */
export function findShowTrailer(tvdbId, onFound) {
  if (!tvdbId) return () => {};
  let live = true;
  const ask = () => mlTrailer('tv', tvdbId).then((t) => live && t && onFound(t));
  let idleId = 0;
  /** @type {ReturnType<typeof setTimeout> | undefined} */
  let timer;
  if (typeof requestIdleCallback === 'function') idleId = requestIdleCallback(ask, { timeout: 1000 });
  else timer = setTimeout(ask, 0);
  return () => {
    live = false;
    if (idleId) cancelIdleCallback(idleId);
    clearTimeout(timer);
  };
}

/* Open the trailer in YouTube. Resolves true once the launch was accepted. */
/** @param {string} id YouTube video id @returns {Promise<boolean>} */
export function playTrailer(id) {
  if (!id) return Promise.resolve(false);
  if (__PHONE__) {
    /* iPhone: the YouTube web page (a universal link — the YouTube app takes it
     * if installed). This runs after the in-app attempt failed, i.e. outside the
     * tap, where Safari may block a popup: then navigate instead — a standalone
     * web app shows off-origin pages in an in-app browser sheet with Done. */
    const web = 'https://www.youtube.com/watch?v=' + id;
    let w = null;
    try {
      w = window.open(web, '_blank');   // no 'noopener': that makes open() return null always
    } catch {}
    // desktop: never navigate the app itself away — a blocked tab is a "no"
    if (!w && __WEB__) return Promise.resolve(false);
    if (!w) {
      try {
        location.href = web;
      } catch {
        return Promise.resolve(false);
      }
    }
    return Promise.resolve(true);
  }
  const url = 'https://www.youtube.com/tv?v=' + id;
  if (typeof window.PalmServiceBridge !== 'function') {
    // Dev in a desktop browser: the web page is the closest thing.
    window.open('https://www.youtube.com/watch?v=' + id, '_blank');
    return Promise.resolve(true);
  }
  return new Promise((resolve) => {
    let done = false;
    const finish = (/** @type {boolean} */ ok) => {
      if (done) return;
      done = true;
      resolve(ok);
    };
    try {
      // typeof-checked above; the narrowing doesn't reach into this executor
      const bridge = new (/** @type {NonNullable<typeof window.PalmServiceBridge>} */ (window.PalmServiceBridge))();
      bridge.onservicecallback = (msg) => {
        let r = null;
        try {
          r = JSON.parse(msg);
        } catch {}
        finish(!!(r && r.returnValue));
      };
      bridge.call(
        'luna://com.webos.applicationManager/launch',
        JSON.stringify({ id: YT_APP, params: { contentTarget: url } })
      );
    } catch {
      finish(false);
    }
    // No answer is not a failure we can report honestly — YouTube may still
    // come up — but the button must not stay "Opening…" forever.
    setTimeout(() => finish(true), 5000);
  });
}
