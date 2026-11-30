/* Playback speeds: the list both players offer (the phone's Player.svelte and
 * SpeedPanel.svelte, the web's WebPlayer.svelte and its < > keys in
 * web/src/player/shortcuts.js) and how they write a speed. Not used by the TV. */

/** The playback speeds, slowest first; 1 is listed as "Normal". */
export const SPEEDS = [0.5, 0.75, 1, 1.25, 1.5];

/** A speed as a button and the flash write it: "1.25×".
 * @param {number} rate */
export const speedText = (rate) => Math.round(rate * 100) / 100 + '×';

/** A speed as the list and a screen reader name it: "Normal", else "1.25×".
 * @param {number} rate */
export const speedName = (rate) => (rate === 1 ? 'Normal' : speedText(rate));
