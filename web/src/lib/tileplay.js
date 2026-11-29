/* Play on the poster under the pointer: the Movies and Shows grids
 * (phone/src/screens/Library.svelte), Home's Recently Added rails
 * (phone/src/screens/Home.svelte) and the library matches of Search
 * (phone/src/screens/Search.svelte), each from its `__WEB__` branch. A click
 * on a tile opens the title's page; the round gold button at the art's
 * bottom-left starts the title in the player instead, and closing the player
 * leaves the screen where it was.
 *
 * DOM work, like the ⋯ (ctxmore.js): the shared Tile markup can't grow an
 * element without moving the phone bundle. The button is made the first time
 * the pointer or focus enters a tile, so a grid of a thousand titles carries
 * none until one is asked for; its name is set again on every entry and by
 * `relabel()` when the screen's titles changed ("Resume X" once a movie has a
 * position). tabindex -1, as the ⋯, where the tile has a menu: the screen
 * keeps one Tab stop per tile, and the keyboard has the same action as the
 * first item of that menu (Shift+F10). Search's tiles have none, so there the
 * button is the Tab stop after its tile (`tab`), as the "+" of a title to
 * add; the arrow keys go on from it (gridkeys.js). tiletips.js turns the
 * aria-label into the tooltip. Look: styles/browse.css, the ring in
 * styles/look.css. */

import { api, errText, itemPath, nextUpPath } from '$lib/api.js';
import { ticksToSec } from '$lib/format.js';
import { S, openItem } from '$lib/nav.svelte.js';
import { P, playItem, playEpisode, startSettled } from '$lib/player.svelte.js';
import { toast } from '$lib/toast.svelte.js';

const ICON = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M7.5 5.3v13.4a1 1 0 0 0 1.5.86l10.9-6.7a1 1 0 0 0 0-1.72L9 4.44a1 1 0 0 0-1.5.86z"></path></svg>';
const BUSY_MS = 300; // a start that takes longer shows on the button

/** 'Resume' / 'Play', or '' for a show with nothing left to watch (its page offers Play again)
 * @param {Jf.BaseItemDto} item a movie or a show */
export function playLabel(item) {
  const ud = item.UserData || {};
  if (item.Type === 'Series') return ud.Played && !ud.UnplayedItemCount ? '' : 'Play';
  return ticksToSec(ud.PlaybackPositionTicks) > 30 && !ud.Played ? 'Resume' : 'Play';
}

/** `itemOf(tile)`: the title a tile shows, or nothing for a tile without the
 * button (a title still downloading, a tile of another kind); `gone()`: the
 * screen was left or destroyed, a start still loading is dropped; `tab`: the
 * button is a Tab stop (a screen whose tiles have no menu).
 * @param {HTMLElement} root the screen's scroller @param {string} selector the tiles under it
 * @param {(tile: Element) => Jf.BaseItemDto | null | undefined} itemOf @param {() => boolean} gone @param {boolean} [tab]
 * @returns {{ play: (item: Jf.BaseItemDto) => Promise<void>, relabel: () => void, stop: () => void }} */
export function tilePlay(root, selector, itemOf, gone, tab = false) {
  /** @param {Element} tile @returns {string} "Resume The Silent Harbor", '' for a tile without the button */
  function labelOf(tile) {
    const it = itemOf(tile);
    const label = it ? playLabel(it) : '';
    return label && label + ' ' + /** @type {Jf.BaseItemDto} */ (it).Name;
  }

  let starting = false;
  /** A movie resumes as its page would; a show plays what its page's Play
   * would, the next episode (none → its page).
   * @param {Jf.BaseItemDto} item */
  async function play(item) {
    if (starting) return;
    starting = true;
    const epoch = S.epoch; // another page while the item loads → don't start
    const off = () => gone() || S.epoch !== epoch;
    // a slow answer: the button under the pointer or on the focused tile turns
    const busy = setTimeout(() => root.setAttribute('data-starting', ''), BUSY_MS);
    try {
      if (item.Type === 'Series') {
        // the series too: its genres pick the episode's audio track, as from its page
        const [series, next] = await Promise.all([
          /** @type {Promise<Jf.BaseItemDto>} */ (api(itemPath(item.Id))),
          /** @type {Promise<Jf.QueryResult>} */ (api(nextUpPath(item.Id)))
        ]);
        if (off()) return;
        const ep = next.Items?.[0];
        if (!ep) return openItem(item.Id, item.Type);
        P.detailItem = series;
        P.series = series;
        if (!(await playEpisode(ep.Id, () => !off()))) return;
      } else {
        /** @type {Jf.BaseItemDto} */
        const full = await api(itemPath(item.Id));
        if (off()) return;
        const sec = ticksToSec(full.UserData?.PlaybackPositionTicks);
        playItem(full, sec > 30 && !full.UserData?.Played ? Math.floor(sec) : 0);
      }
      // busy until the player is up: the stream's own answer can take as long
      await startSettled();
    } catch (e) {
      if (!off()) toast('Couldn’t start “' + item.Name + '” — ' + errText(/** @type {VR.ApiError} */ (e)));
    } finally {
      clearTimeout(busy);
      root.removeAttribute('data-starting');
      starting = false;
    }
  }

  /** @param {Event} e */
  function sync(e) {
    const tile = e.target instanceof Element ? e.target.closest(selector) : null;
    if (!tile || !root.contains(tile) || tile.contains(/** @type {Node | null} */ (/** @type {FocusEvent} */ (e).relatedTarget))) return;
    const frame = tile.querySelector('.tile__frame');
    if (!frame) return;
    let btn = frame.querySelector(':scope > .tileplay');
    const label = labelOf(tile);
    if (!label) {
      btn?.remove();
      return;
    }
    if (!btn) {
      const b = (btn = document.createElement('button'));
      b.type = 'button';
      b.className = 'tileplay';
      b.tabIndex = tab ? 0 : -1;
      b.innerHTML = ICON;
      // not a press or a click on the tile under it: the page stays closed
      b.addEventListener('pointerdown', (ev) => ev.stopPropagation());
      b.addEventListener('click', (ev) => {
        ev.preventDefault();
        ev.stopPropagation();
        // focus to the tile: the player gives it back there on closing, and the
        // arrow keys go on from it
        /** @type {HTMLElement} */ (tile).focus({ preventScroll: true });
        const it = itemOf(tile);
        if (it) play(it);
      });
      frame.append(b);
    }
    btn.setAttribute('aria-label', label);
  }

  /* the titles changed (the player closed, a watched toggle): the buttons
   * that exist say what a click does now, also under a pointer that stayed */
  function relabel() {
    for (const btn of root.querySelectorAll('.tileplay')) {
      const tile = btn.closest(selector);
      const label = tile ? labelOf(tile) : '';
      if (label) btn.setAttribute('aria-label', label);
      else btn.remove();
    }
  }

  root.addEventListener('pointerover', sync, { passive: true });
  root.addEventListener('focusin', sync);
  return {
    play,
    relabel,
    stop() {
      root.removeEventListener('pointerover', sync);
      root.removeEventListener('focusin', sync);
    }
  };
}
