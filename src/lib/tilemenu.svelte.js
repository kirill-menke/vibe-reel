/* The menu a held OK opens on a library tile: Home's Continue Watching, Next Up
 * and Recently Added rails, and the Movies / Shows grids. One menu for the app
 * (TileMenu.svelte, mounted by App.svelte), modal for the D-pad like the tab
 * row's dropdowns: focus.js finds #tile-menu, Back closes it onto the tile
 * (Keys.svelte), and leaving the screen drops it.
 *
 * Every row runs with the menu closed and focus back on the tile, so what it
 * starts finds the tile where a plain OK would have: openItem() remembers it for
 * Back, the player and a trailer return to it, a removal moves on from it. */
import { S, openItem } from './nav.svelte.js';
import { api, errText, imgUrl, itemPath, nextUpPath } from './api.js';
import { fmtTime, ticksToSec, yearOf } from './format.js';
import { focusKey, recoverFocus } from './focus.js';
import { playFromTile } from './player.svelte.js';
import { setPlayed } from './played.js';
import { toast } from './toast.svelte.js';
import { findShowTrailer, openTrailer, pickTrailer, trailerIds } from './trailer.js';

/** @type {VR.TileMenuState} */
export const TM = $state(/** @satisfies {VR.TileMenuState} */ ({ open: null }));

/* The tile under the menu keeps its focus look (.menued, style.css). */
/** @type {Element | null} */
let tile = null;

/** Take the menu down without moving focus (the screen under it is changing). */
export function dropTileMenu() {
  TM.open = null;
  tile?.classList.remove('menued');
  tile = null;
}

/** Close it onto its tile, or next to where that was if a refresh dropped it. */
export async function closeTileMenu() {
  const m = TM.open;
  if (!m) return;
  dropTileMenu();
  if (!(await focusKey(m.key))) await recoverFocus();
}

/** OK on a row. A `confirm` row asks for a second press first.
 * @param {VR.TileMenuRow} row */
export async function pressRow(row) {
  const m = TM.open;
  if (!m) return;
  if (row.confirm && m.armed !== row.id) {
    m.armed = row.id;
    return;
  }
  await closeTileMenu();
  row.run();
}

/** @param {Jf.BaseItemDto} item
 * @param {Element} el its tile
 * @param {VR.TileMenuOptions} [opts] */
export async function openTileMenu(item, el, { kind, onwatched, onremove } = {}) {
  const key = 'tile-' + item.Id;
  const isEp = item.Type === 'Episode';
  const isShow = item.Type === 'Series';
  const ud = item.UserData || {};
  const watched = !!ud.Played && !ud.UnplayedItemCount;
  const num = 'S' + (item.ParentIndexNumber ?? 0) + ':E' + (item.IndexNumber ?? 0);

  /* Continue Watching / Next Up items arrive complete; a grid or Recently Added
   * tile is a poster's worth of fields, so its item is fetched (usually already
   * warm: Tile.svelte prefetches it after 350 ms of focus, a hold takes 500). */
  let full = kind ? item : null;

  /* A title someone is watching again resumes although an earlier run marked it
   * watched, as its tile in Continue Watching and its page do. */
  /** @param {Jf.BaseItemDto} it @returns {number} seconds, 0 = from the start */
  const resumeAt = (it) => {
    const sec = ticksToSec(it.UserData?.PlaybackPositionTicks);
    return sec > 30 ? Math.floor(sec) : 0;
  };

  /** @param {boolean} [over] from the start */
  async function start(over = false) {
    const epoch = S.epoch;
    // Back, another tab or Search while the item loads: don't play over it
    const left = () => S.epoch !== epoch || S.screen !== S.base || S.search;
    try {
      let it = full || /** @type {Jf.BaseItemDto} */ (await api(itemPath(item.Id)));
      if (isShow) {
        const next = /** @type {Jf.QueryResult} */ (await api(nextUpPath(item.Id))).Items?.[0];
        if (left()) return;
        if (!next) return openItem(item.Id, item.Type);
        const ep = /** @type {Jf.BaseItemDto} */ (await api(itemPath(next.Id)));
        // the show's genres pick an anime's Japanese track (see playEpisode)
        if (!ep.Genres?.length) ep.Genres = it.Genres;
        it = ep;
      }
      if (left()) return;
      playFromTile(it, key, over ? 0 : resumeAt(it));
    } catch (e) {
      if (!left()) toast('Couldn’t start “' + item.Name + '”: ' + errText(/** @type {VR.ApiError} */ (e)));
    }
  }

  async function mark() {
    const want = kind ? true : !watched;
    /** @type {Jf.UserItemData} */
    let now;
    try {
      now = await setPlayed(item.Id, want);
    } catch (e) {
      toast('Couldn’t update: ' + errText(/** @type {VR.ApiError} */ (e)));
      return;
    }
    toast((isEp ? num : '“' + item.Name + '”') + (want ? ' marked watched' : ' marked unwatched'));
    if (onwatched) return onwatched();
    // a show's tile counts its unwatched episodes, which only the item says
    if (isShow)
      now = await /** @type {Promise<Jf.BaseItemDto>} */ (api(itemPath(item.Id))).then(
        (it) => it.UserData || now,
        () => now
      );
    item.UserData = now || { ...ud, Played: want, PlayedPercentage: 0, PlaybackPositionTicks: 0 };
  }

  const at = resumeAt(item);
  /** @type {VR.TileMenuRow[]} */
  const rows = [];
  // a show with nothing left to watch: its page offers Watch again
  if (!(isShow && watched))
    rows.push({ id: 'play', icon: 'play', label: at ? 'Resume · ' + fmtTime(at) : isShow ? 'Play next episode' : 'Play', run: () => start() });
  if (at) rows.push({ id: 'restart', icon: 'restart', label: 'Start over', run: () => start(true) });
  const show = isEp && item.SeriesId;
  if (show) rows.push({ id: 'show', icon: 'tv', label: 'Go to show', run: () => openItem(show, 'Series') });
  else if (kind) rows.push({ id: 'info', icon: 'film', label: 'More info', run: () => openItem(item.Id, item.Type) });
  rows.push({
    id: 'watched',
    icon: 'checkthin',
    label: 'Mark ' + (isShow ? 'all ' : '') + (kind || !watched ? 'watched' : 'unwatched'),
    confirm: isShow,   // it rewrites every episode, resume points included
    run: mark
  });
  if (onremove)
    rows.push({ id: 'remove', icon: 'minus', label: 'Remove from ' + (kind === 'cw' ? 'Continue Watching' : 'Next Up'), run: onremove });

  const r = (el.querySelector('.poster') || el).getBoundingClientRect();
  dropTileMenu();
  tile = el;
  el.classList.add('menued');
  TM.open = {
    key,
    title: (isEp && item.SeriesName) || item.Name || '',
    sub: isEp ? num + (item.Name ? ' · ' + item.Name : '') : String(yearOf(item)),
    rows,
    armed: null,
    more: !full,
    at: { left: r.left, right: r.right, top: r.top }
  };
  const m = TM.open;
  await focusKey('tm-' + rows[0].id);
  if (full) return;

  /* The Trailer row comes last and joins when the item says there is one, so
   * nothing above it moves. */
  try {
    full = /** @type {Jf.BaseItemDto} */ (await api(itemPath(item.Id)));
  } catch {
    return;   // Play asks again, and says what is wrong
  }
  const it = full;
  /** @param {string} id YouTube video id */
  const addTrailer = (id) => {
    if (TM.open !== m) return;
    m.rows.push({
      id: 'trailer',
      icon: 'trailer',
      label: 'Trailer',
      run: () => openTrailer(id, { title: it.Name, art: imgUrl(it, 'Backdrop', { w: 1920 }), more: trailerIds(it) })
    });
  };
  const id = pickTrailer(it);
  if (id) addTrailer(id);
  else if (isShow) findShowTrailer(it.ProviderIds?.Tvdb, addTrailer);
}
