/* The streaming quality for this device, remembered per network (phone and web).
 *
 * The NAS answers GET /net.json with {"via":"lan"} at home and {"via":"tunnel"}
 * through the Cloudflare tunnel; no /net.json (the dev server, the phone app's
 * tailnet address) counts as home, no answer at all as wherever it was last. Each network keeps its own pick (localStorage
 * reel.web.qualityBy = {"lan":…, "tunnel":…}); a network without one gets its
 * default: Original at home, 8 Mbit/s away. At start, and when the tab comes
 * back after more than a minute on another network, that value becomes the
 * engine's cap (the phone's one per-device setting, localStorage
 * reel.qualityCellular, via getQualityCap/setQualityCap). A stream already
 * playing keeps its cap; the next one takes the new value.
 *
 * Every explicit pick is remembered for the network it was made on: Settings
 * and the player's slow-link "Switch to …" button call pickQuality(), and any
 * option in the player's Quality column is watched here, at the DOM edge. The
 * phone app had one cap for every network until 2026-12-30: it carries over to
 * both. The keys of the old rule (one
 * pick held on every network: reel.web.qualityChosen / qualityAuto) are
 * dropped, and with them a pick made under it, once: keeping it would keep
 * the trap.
 *
 * NET is reactive, so Settings shows the network and the cap as they change. */
import { getQualityCap, setQualityCap, QUALITY_CAPS } from '$lib/player.svelte.js';

const STORE_KEY = 'reel.web.qualityBy';
const OLD_KEYS = ['reel.web.qualityAuto', 'reel.web.qualityChosen'];
/** @type {{ lan: number | 'original', tunnel: number | 'original' }} */
const DEFAULT_CAP = { lan: 'original', tunnel: 8000000 };
const RECHECK_AFTER = 60000; // lifecycle.js's REVALIDATE_AFTER

/** @typedef {'lan' | 'tunnel' | null} Via */
/** @typedef {{ lan?: number | 'original', tunnel?: number | 'original' }} Picks */

export const NET = $state({ via: /** @type {Via} */ (null), cap: /** @type {number | 'original'} */ (getQualityCap()) });

/** @param {Via} via @returns {'lan' | 'tunnel'} the slot a network's pick lives in */
const slot = (via) => (via === 'tunnel' ? 'tunnel' : 'lan');

/* The cap for a network: its stored pick, else its default. */
/** @param {Via} via @param {Picks | null} stored @returns {number | 'original'} */
export function capFor(via, stored) {
  const s = slot(via);
  const v = stored?.[s];
  return v != null && QUALITY_CAPS.includes(v) ? v : DEFAULT_CAP[s];
}

/** @returns {Picks} */
function load() {
  try {
    const v = JSON.parse(localStorage.getItem(STORE_KEY) || '{}');
    return v && typeof v === 'object' ? v : {};
  } catch {
    return {};
  }
}

/** @param {number | 'original'} v */
function remember(v) {
  const picks = load();
  picks[slot(NET.via)] = v;
  try {
    localStorage.setItem(STORE_KEY, JSON.stringify(picks));
  } catch {}
  NET.cap = v;
}

/** @param {number | 'original'} v */
function apply(v) {
  setQualityCap(v);
  NET.cap = getQualityCap();
}

/** @returns {Promise<Via | undefined>} undefined: nobody answered */
async function where() {
  try {
    const r = await fetch('/net.json', { cache: 'no-store', signal: AbortSignal.timeout(5000) });
    if (!r.ok || !/json/i.test(r.headers.get('content-type') || '')) return null;
    const j = await r.json();
    return j && (j.via === 'lan' || j.via === 'tunnel') ? j.via : null;
  } catch {
    return undefined;
  }
}

let known = false; // the network, at least once since the start
let checking = false;
/** @type {number | 'original' | undefined} a pick made while /net.json is asked */
let pickedMeanwhile;

/* Ask where we are; apply that network's cap (the first time always, later
 * only when the network changed). A pick made while asking belongs to the
 * network the answer names. Without an answer the cap stays as it was. */
async function check() {
  if (checking) return;
  checking = true;
  const now = await where();
  checking = false;
  let moved = false;
  if (now !== undefined) {
    moved = !known || slot(now) !== slot(NET.via);
    known = true;
    NET.via = now;
  }
  if (pickedMeanwhile !== undefined) {
    remember(pickedMeanwhile);
    pickedMeanwhile = undefined;
  } else if (moved) {
    apply(capFor(NET.via, load()));
  }
}

/* An explicit pick: the cap now, and remembered for this network. */
/** @param {number | 'original'} v */
export function pickQuality(v) {
  apply(v);
  if (checking) pickedMeanwhile = NET.cap;
  else remember(NET.cap);
}

/* Once at start; never blocks the first paint. */
export function initQuality() {
  try {
    for (const k of OLD_KEYS) localStorage.removeItem(k);
    // once: from here on the cap may just as well be a network's default
    if (!__WEB__ && !localStorage.getItem(STORE_KEY)) {
      const one = getQualityCap();
      localStorage.setItem(STORE_KEY, JSON.stringify(one === 'original' ? {} : { lan: one, tunnel: one }));
    }
  } catch {}
  // the player's Quality column (TrackPanel's .vr-quality options): the
  // option's own handler (pmSetQuality) runs later in this dispatch, so the
  // cap it wrote is read once the click is over
  document.addEventListener('click', (e) => {
    if (/** @type {Element} */ (e.target).closest?.('.vr-quality .option')) setTimeout(() => pickQuality(getQualityCap()));
  }, true);
  let hiddenAt = 0;
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'hidden') {
      hiddenAt = Date.now();
      return;
    }
    const away = hiddenAt ? Date.now() - hiddenAt : 0;
    hiddenAt = 0;
    if (away >= RECHECK_AFTER) check();
  });
  addEventListener('online', () => check());
  return check();
}
