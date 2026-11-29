/* The caption of a Movies / Shows grid tile when the year is not the most
 * useful line. A grid ordered by runtime or rating says, per tile, the value
 * it is ordered by. On the web a show that is partly watched (the tile draws
 * its progress bar) says how many episodes are left, except sorted by First
 * aired ('year'), where the year is the value the grid is ordered by.
 * Everything else keeps Tile's own caption (the year): undefined. */
import { yearOf } from '$lib/format.js';
import { runtimeOf } from '../components/detail/detail.js';

/** @param {string} sortId @param {Jf.BaseItemDto} item @returns {string | undefined} "1 h 32 min" / "1990 · ★ 8.7" / "6 episodes left" */
export function sortSub(sortId, item) {
  if (sortId === 'runtime') return runtimeOf(item.RunTimeTicks) || undefined;
  if (sortId === 'rating' && item.CommunityRating) {
    const year = yearOf(item);
    return (year ? year + ' · ' : '') + '★ ' + item.CommunityRating.toFixed(1);
  }
  if (__WEB__ && sortId !== 'year' && item.Type === 'Series') {
    // the condition of Tile's progress bar, so bar and count show together
    const ud = item.UserData;
    const left = ud?.PlayedPercentage && !ud.Played ? ud.UnplayedItemCount || 0 : 0;
    if (left) return left + (left === 1 ? ' episode left' : ' episodes left');
  }
  return undefined;
}
