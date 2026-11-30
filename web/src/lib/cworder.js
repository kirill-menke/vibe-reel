/* The order of web Home's one Continue Watching rail (and so its hero, the
 * rail's head): what was watched last comes first, a next episode included.
 * Home.svelte's paintWeb merges the titles in progress (/UserItems/Resume,
 * newest first by their LastPlayedDate) with the next episodes of the other
 * shows (/Shows/NextUp, newest first by the show's last watch). A next
 * episode's own UserData carries no reliable date, so a show's date is that
 * of its episode played last, from Home's `played` answer (played episodes,
 * DatePlayed descending). Where a date is missing on either side the titles
 * in progress keep going first, as before. */

/** @param {string | null | undefined} s @returns {number} 0 when there is none */
const time = (s) => (s && Date.parse(s)) || 0;

/** The last time each show had an episode played.
 * @param {Jf.BaseItemDto[]} played episodes, DatePlayed descending
 * @returns {Map<string, number>} SeriesId → ms */
export function seriesPlayed(played) {
  /** @type {Map<string, number>} */
  const out = new Map();
  for (const ep of played) {
    const t = time(ep.UserData?.LastPlayedDate);
    if (ep.SeriesId && t > (out.get(ep.SeriesId) || 0)) out.set(ep.SeriesId, t);
  }
  return out;
}

/** A stable merge of two lists that are each newest first: a next episode
 * goes ahead of a title in progress only when both dates are known and the
 * show's is later.
 * @param {Jf.BaseItemDto[]} cw titles in progress @param {Jf.BaseItemDto[]} next next episodes
 * @param {Jf.BaseItemDto[]} played episodes, DatePlayed descending
 * @returns {Jf.BaseItemDto[]} */
export function byRecency(cw, next, played) {
  if (!cw.length || !next.length || !played.length) return cw.concat(next);
  const shows = seriesPlayed(played);
  const out = [];
  let i = 0;
  let j = 0;
  while (i < cw.length && j < next.length) {
    const a = time(cw[i].UserData?.LastPlayedDate);
    const b = shows.get(/** @type {string} */ (next[j].SeriesId)) || 0;
    out.push(a && b > a ? next[j++] : cw[i++]);
  }
  return out.concat(cw.slice(i), next.slice(j));
}
