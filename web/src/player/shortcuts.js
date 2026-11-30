/* The desktop player's keyboard map, speed steps, volume and clock memory, kept
 * free of Svelte and of the engine so test/web can pin them
 * (test/web/shortcuts.web.test.js). The speeds themselves are src/lib/speed.js,
 * shared with the phone's player.
 * WebPlayer.svelte decides what an action does in the current state (a seek
 * only while something plays, Shift+N only with a next episode, …); this file
 * only says which action a key means, and lists the keys for the "?" overlay.
 * Docs: docs/web/ARCHITECTURE.md → the shell → player/WebPlayer.svelte. */
import { SPEEDS } from '$lib/speed.js';

export const SEEK_STEP = 10;
export const VOL_STEP = 0.05;
export const VOL_KEY = 'reel.web.volume';
export const CLOCK_KEY = 'reel.web.clock';

/** The next speed of SPEEDS above (dir > 0) or below `rate`; `rate` itself at
 * either end of the list.
 * @param {number} rate @param {number} dir @returns {number} */
export function stepSpeed(rate, dir) {
  let to = rate;
  for (const s of SPEEDS) {
    if (dir > 0 ? s > rate + 0.001 : s < rate - 0.001) {
      to = s;
      if (dir > 0) break;
    }
  }
  return to;
}

/** @typedef {'close' | 'pause' | 'seek' | 'jump' | 'volume' | 'speed' | 'mute' | 'subs' | 'skip' | 'full' | 'pip' | 'episodes' | 'next' | 'help'} PlayerAct */

/** The action a key press means, or null for a key the player leaves alone
 * (anything with Ctrl, ⌘ or Alt — browser and OS shortcuts stay theirs).
 *   seek    arg = seconds (±SEEK_STEP)
 *   jump    arg = fraction of the runtime (digit keys: 0 = start … 9 = 90 %)
 *   volume  arg = change (±VOL_STEP)
 *   speed   arg = direction (−1 slower, +1 faster)
 * @param {{ key: string, shiftKey?: boolean, ctrlKey?: boolean, metaKey?: boolean, altKey?: boolean }} e
 * @returns {{ act: PlayerAct, arg?: number } | null} */
export function keyAction(e) {
  if (!e || typeof e.key !== 'string' || e.ctrlKey || e.metaKey || e.altKey) return null;
  const k = e.key.length === 1 ? e.key.toLowerCase() : e.key;
  switch (k) {
    case 'Escape':
      return { act: 'close' };
    case ' ':
    case 'k':
      return { act: 'pause' };
    case 'ArrowLeft':
    case 'j':
      return { act: 'seek', arg: -SEEK_STEP };
    case 'ArrowRight':
    case 'l':
      return { act: 'seek', arg: SEEK_STEP };
    case 'ArrowUp':
      return { act: 'volume', arg: VOL_STEP };
    case 'ArrowDown':
      return { act: 'volume', arg: -VOL_STEP };
    case '<':
      return { act: 'speed', arg: -1 };
    case '>':
      return { act: 'speed', arg: 1 };
    case 'm':
      return { act: 'mute' };
    case 'c':
      return { act: 'subs' };
    case 's':
      return { act: 'skip' };
    case 'f':
      return { act: 'full' };
    case 'p':
      return { act: 'pip' };
    case 'n':
      return e.shiftKey ? { act: 'next' } : null;
    case 'e':
      return { act: 'episodes' };
    case '?':
      return { act: 'help' };
  }
  // digits: also typed with Shift on layouts such as AZERTY
  if (/^[0-9]$/.test(k)) return { act: 'jump', arg: Number(k) / 10 };
  return null;
}

/** The "?" overlay's rows: [alternative keys, what they do] — 'Shift+N' is one
 * combination. Keep in step with keyAction. */
/** @type {[string[], string][]} */
export const SHORTCUTS = [
  [['Space', 'K'], 'Play / pause'],
  [['←', 'J'], 'Back 10 s'],
  [['→', 'L'], 'Forward 10 s'],
  [['0–9'], 'Jump to 0 … 90 %'],
  [['<', '>'], 'Slower / faster'],
  [['↑', '↓'], 'Volume'],
  [['M'], 'Mute'],
  [['C'], 'Subtitles on / off'],
  [['S'], 'Skip intro / recap'],
  [['E'], 'Episodes'],
  [['Shift+N'], 'Next episode'],
  [['F'], 'Full screen (or double-click)'],
  [['P'], 'Picture in Picture'],
  [['?'], 'This list'],
  [['Esc'], 'Close a panel or Up Next, then the player']
];

/** The rows that apply right now: S only while a skip chip can show (never
 * for a trailer), < > never for a trailer, E only while an episode plays,
 * Shift+N only with a next episode, C only with subtitles to switch, P only
 * where the browser has Picture in Picture.
 * @param {{ pip?: boolean, skip?: boolean, speed?: boolean, episodes?: boolean, next?: boolean, subs?: boolean }} [now]
 * @returns {[string[], string][]} */
export function shortcutRows({ pip = true, skip = true, speed = true, episodes = true, next = true, subs = true } = {}) {
  /** @type {Record<string, boolean>} */
  const off = { P: !pip, S: !skip, '<': !speed, E: !episodes, 'Shift+N': !next, C: !subs };
  return SHORTCUTS.filter(([keys]) => !off[keys[0]]);
}

/* Wheel and trackpad over the speaker: the volume follows the distance
 * scrolled, not the number of events. A mouse wheel's notch (Chrome ~100 px,
 * Firefox ~48 px or 3 lines) is one step; a trackpad's stream of small pixel
 * deltas adds up, one step per WHEEL_PX — counted per event, a short two-finger
 * swipe (dozens of 2–6 px events) slammed the volume to 0 or 100 %. */
export const WHEEL_PX = 40;
/** @param {number} acc the carried distance (px, from the last call) @param {number} deltaY
 * @param {number} [deltaMode] 0 px, 1 lines, 2 pages
 * @returns {{ steps: number, acc: number }} steps: + louder, − quieter */
export function wheelSteps(acc, deltaY, deltaMode = 0) {
  const px = deltaMode === 1 ? deltaY * WHEEL_PX : deltaMode === 2 ? deltaY * WHEEL_PX * 4 : deltaY;
  if (!px || !Number.isFinite(px)) return { steps: 0, acc };
  // turned round: start over; one event moves at most one notch
  let a = acc && Math.sign(acc) !== Math.sign(px) ? 0 : acc;
  a += Math.max(-WHEEL_PX, Math.min(WHEEL_PX, px));
  const n = Math.trunc(a / WHEEL_PX);
  return { steps: n ? -n : 0, acc: a - n * WHEEL_PX };
}

/** @param {number} v */
export function clampVolume(v) {
  const n = Number(v);
  return Number.isFinite(n) ? Math.max(0, Math.min(1, Math.round(n * 100) / 100)) : 1;
}

/** The volume left from the last visit (0…1), or null for none / unreadable
 * storage (a private window or blocked site data can make the accessor throw). */
export function loadVolume() {
  try {
    const s = globalThis.localStorage.getItem(VOL_KEY);
    if (s == null || s === '') return null;
    const v = Number(s);
    return Number.isFinite(v) && v >= 0 && v <= 1 ? v : null;
  } catch {
    return null;
  }
}

/** @param {number} v */
export function saveVolume(v) {
  try {
    globalThis.localStorage.setItem(VOL_KEY, String(clampVolume(v)));
  } catch {}
}

/** The wall-clock time ("22:47", 24-hour) at which `leftSec` of media ends
 * when it plays from `nowMs` at `rate` (1.5× ends sooner, 0.5× later).
 * @param {number} nowMs @param {number} leftSec @param {number} rate @returns {string} */
export function endClock(nowMs, leftSec, rate) {
  const d = new Date(nowMs + (Math.max(0, leftSec) / (rate > 0 ? rate : 1)) * 1000);
  return String(d.getHours()).padStart(2, '0') + ':' + String(d.getMinutes()).padStart(2, '0');
}

/** Whether the bar's clock was left on time left (true) or time played. */
export function loadClock() {
  try {
    return globalThis.localStorage.getItem(CLOCK_KEY) === 'left';
  } catch {
    return false;
  }
}

/** @param {boolean} left */
export function saveClock(left) {
  try {
    globalThis.localStorage.setItem(CLOCK_KEY, left ? 'left' : 'played');
  } catch {}
}
