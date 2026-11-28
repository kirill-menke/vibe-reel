/* The show page's Download action (phone only; SeriesDetail keeps it out of
 * the web build): one tap saves what is left to watch of the shown season.
 *   seasonToSave(eps)   the episodes a tap would save: the unwatched ones (all
 *                       of them when the whole season is watched) that are
 *                       neither saved nor on their way on this iPhone; a
 *                       failed copy counts as not saved
 *   seasonAction(eps)   the ActionBar entry: Download → the Download sheet
 *                       for that set; Downloading (with the running copy's
 *                       ring) / Waiting / Paused while a copy of the season is
 *                       unfinished, Downloaded once nothing is left to save,
 *                       each leading to Downloads; null without episodes */
import { cfg } from '$lib/config.js';
import { OFF } from './offline.svelte.js';
import { openSheet, push } from './router.svelte.js';

/** This account's copies of these episodes that count as saved or on their way. */
/** @param {Jf.BaseItemDto[]} eps @returns {Map<string, VR.OfflineEntry>} */
function copiesOf(eps) {
  const ids = new Set(eps.map((e) => e.Id));
  return new Map(OFF.list.filter((d) => d.user === cfg.userId && d.state !== 'error' && ids.has(d.id)).map((d) => [d.id, d]));
}

/** @param {Jf.BaseItemDto[]} eps @returns {Jf.BaseItemDto[]} */
export function seasonToSave(eps) {
  const copies = copiesOf(eps);
  const unwatched = eps.filter((e) => !e.UserData?.Played);
  return (unwatched.length ? unwatched : eps).filter((e) => !copies.has(e.Id));
}

/** @param {Jf.BaseItemDto[]} eps @returns {VR.BarAction | null} */
export function seasonAction(eps) {
  if (!eps.length) return null;
  const open = [...copiesOf(eps).values()].filter((d) => d.state !== 'done');
  const toDownloads = () => push('downloads');
  if (open.length) {
    const run = open.find((d) => d.state === 'downloading');
    return {
      id: 'download',
      icon: 'download',
      label: run ? 'Downloading' : open.some((d) => d.state === 'queued') ? 'Waiting' : 'Paused',
      /* a getter, as on the movie page: the ring ticks per segment, the action list must not */
      get p() {
        return run && run.total ? run.done / run.total : null;
      },
      onclick: toDownloads
    };
  }
  const items = seasonToSave(eps);
  if (items.length) return { id: 'download', icon: 'download', label: 'Download', onclick: () => openSheet('offline', { items }) };
  return { id: 'download', icon: 'check-circle', label: 'Downloaded', on: true, onclick: toDownloads };
}
