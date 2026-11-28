/* The caption of a Movies / Shows grid tile under a sort whose value the year
 * does not show: a grid ordered by runtime or rating says, per tile, the
 * value it is ordered by. Every other sort, and a title without the value,
 * keeps Tile's own caption (the year): undefined. */
import { yearOf } from '$lib/format.js';
import { runtimeOf } from '../components/detail/detail.js';

/** @param {string} sortId @param {Jf.BaseItemDto} item @returns {string | undefined} "1 h 32 min" / "1990 · ★ 8.7" */
export function sortSub(sortId, item) {
  if (sortId === 'runtime') return runtimeOf(item.RunTimeTicks) || undefined;
  if (sortId === 'rating' && item.CommunityRating) {
    const year = yearOf(item);
    return (year ? year + ' · ' : '') + '★ ' + item.CommunityRating.toFixed(1);
  }
  return undefined;
}
