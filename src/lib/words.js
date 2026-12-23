/* How the TV words things that its data spells out awkwardly. TV only: activity.svelte.js and
 * lookup.svelte.js are shared with the phone, whose own wording stays as it is. */

/** Sonarr tells a remake from its original with the year: "Legends (2026)". Next to a facts line that
 * opens with the year it only repeats it.
 * @param {string} title @param {string | number | null | undefined} year @returns {string} */
export function plainTitle(title, year) {
  const end = ' (' + year + ')';
  return year && title.endsWith(end) ? title.slice(0, -end.length) : title;
}

/** Sonarr's countdown in a download's status ("1:11:24 left", "2.03:10:00 left") as every other
 * duration in the app reads: "1h 11m left".
 * @param {string} line statLabel()'s or dlTail()'s text @returns {string} */
export function etaWords(line) {
  return line.replace(/(?:(\d+)\.)?(\d+):(\d\d)(?::(\d\d))? left/, (_, d, a, b, c) => {
    const [h, m] = c === undefined ? [0, +a] : [+a, +b];
    if (d) return d + 'd ' + h + 'h left';
    return (h ? h + 'h ' : '') + (h || m ? m + 'm' : 'under a minute') + ' left';
  });
}

/** Where there is no photo of someone: "Cillian Murphy" → "CM".
 * @param {string | null | undefined} name @returns {string} */
export function initials(name) {
  const w = (name || '').split(/\s+/).filter(Boolean);
  return ((w[0]?.[0] || '') + (w.length > 1 ? w[w.length - 1][0] : '')).toUpperCase();
}
