/* Playback speeds: the list both players offer (the phone's Player.svelte and
 * SpeedPanel.svelte, the web's WebPlayer.svelte and its < > keys in
 * web/src/player/shortcuts.js), how they write a speed, and the time of day
 * a title ends at that speed (the phone's Scrubber.svelte, the web's clock
 * button and, on the web, MovieDetail's "ends 22:41"). The TV uses endClock()
 * only (clock.svelte.js). */

/** The playback speeds, slowest first; 1 is listed as "Normal". */
export const SPEEDS = [0.5, 0.75, 1, 1.25, 1.5];

/** A speed as a button and the flash write it: "1.25×".
 * @param {number} rate */
export const speedText = (rate) => Math.round(rate * 100) / 100 + '×';

/** A speed as the list and a screen reader name it: "Normal", else "1.25×".
 * @param {number} rate */
export const speedName = (rate) => (rate === 1 ? 'Normal' : speedText(rate));

/** The wall-clock time ("22:47", 24-hour) at which `leftSec` of media ends
 * when it plays from `nowMs` at `rate` (1.5× ends sooner, 0.5× later).
 * @param {number} nowMs @param {number} leftSec @param {number} rate @returns {string} */
export function endClock(nowMs, leftSec, rate) {
  const d = new Date(nowMs + (Math.max(0, leftSec) / (rate > 0 ? rate : 1)) * 1000);
  return String(d.getHours()).padStart(2, '0') + ':' + String(d.getMinutes()).padStart(2, '0');
}
