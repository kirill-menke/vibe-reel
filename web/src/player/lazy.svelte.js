/* The player's interface (WebPlayer.svelte and what only it draws: scrubber,
 * track and chapter panels, Up Next) is a chunk of its own. App.svelte asks
 * for it while it starts and mounts it when it arrives, so the first screen
 * paints without waiting for it (Home's first paint 208 → 188 ms at 4× CPU,
 * 2026-11-27). It is fetched then and not at the first Play: a start must not
 * wait for it, and a tab left open across a deploy still has it.
 *
 * The engine takes its <video> for granted (leaving the player reads the
 * position from it), and that element is WebPlayer's. Until WebPlayer hands
 * it over, the engine holds a stand-in that is in no document, so a start
 * that got ahead of the chunk (a click within the moment it takes to arrive,
 * or after its request failed) runs and can be left like any other.
 * playerWanted() then settles it: the same start again in the real player
 * once that is mounted, or, when the chunk cannot be had, back to the page
 * with a toast. */
import { tick } from 'svelte';
import { exitPlayer, retryPlayback, setVideoEl } from '$lib/player.svelte.js';
import { toast } from '$lib/toast.svelte.js';
import { S } from '$lib/nav.svelte.js';

const standIn = document.createElement('video');
standIn.volume = 0; // the engine unmutes what it starts
setVideoEl(standIn);

/** @typedef {import('svelte').Component<{ open?: boolean }>} PlayerComponent */

export const PLAYER = $state({ comp: /** @type {PlayerComponent | null} */ (null) });

/** @type {Promise<void> | null} */
let loading = null;

/** Ask for the chunk (once; again after a failure). Resolves either way: PLAYER.comp tells.
 * @param {() => Promise<{ default: PlayerComponent }>} [get] */
export function loadPlayer(get = () => import('./WebPlayer.svelte')) {
  return (loading ??= get().then(
    (m) => {
      PLAYER.comp = m.default;
    },
    () => {
      loading = null;
    }
  ));
}

/** The player was raised while PLAYER.comp is still missing.
 * @param {() => Promise<{ default: PlayerComponent }>} [get] */
export async function playerWanted(get) {
  await loadPlayer(get);
  if (S.screen !== 'player') return;
  if (!PLAYER.comp) {
    exitPlayer();
    toast('Couldn’t open the player. Reload the page.');
    return;
  }
  await tick(); // mounted: the engine has WebPlayer's <video> now
  // whatever the start put into the stand-in ends here, unreported
  standIn.onpause = null;
  standIn.pause();
  standIn.removeAttribute('src');
  standIn.load();
  if (S.screen === 'player') retryPlayback();
}
