/* The Downloads list in sections (screens/Downloads.svelte): one per show,
 * its episodes by season and episode, and one "Movies", newest first. The
 * sections are ordered by their newest copy, so what was just saved is on
 * top. An entry carries no numbers: season and episode are read from its
 * `line` ("Show · S1E3"); an entry saved before `series` / `seriesId` existed
 * has the show only there, and joins the section of the show's name.
 * nextSaved() is the same reading for the player: the saved episode that
 * follows the one playing. */

/** @typedef {{ key: string, label: string, added: number, entries: VR.OfflineEntry[] }} DlGroup */

const CODE = /S(\d+)E(\d+)$/;

/** `line` split at its last " · ": the show before it, the code after it.
 * @param {VR.OfflineEntry} e */
const cut = (e) => (e.line || '').lastIndexOf(' · ');

/** The show an episode's section is headed by.
 * @param {VR.OfflineEntry} e */
const showOf = (e) => e.series || (e.line || '').slice(0, Math.max(0, cut(e))) || 'Episodes';

/** An episode's second line under its show's heading: "S1E3".
 * @param {VR.OfflineEntry} e */
export const episodeCode = (e) => (cut(e) < 0 ? e.line : e.line.slice(cut(e) + 3));

/** Season and episode as one number to sort by; an entry without them goes last.
 * @param {VR.OfflineEntry} e */
function place(e) {
  const m = CODE.exec(e.line || '');
  return m ? +m[1] * 1e5 + +m[2] : Infinity;
}

/** @param {VR.OfflineEntry[]} list @returns {DlGroup[]} */
export function groupDownloads(list) {
  /** @type {Map<string, string>} */
  const idOf = new Map(); // show name → seriesId, for the entries that lack one
  for (const e of list) if (e.type === 'Episode' && e.seriesId && !idOf.has(showOf(e))) idOf.set(showOf(e), e.seriesId);
  /** @type {Map<string, DlGroup>} */
  const groups = new Map();
  for (const e of list) {
    const show = e.type === 'Episode' ? showOf(e) : '';
    const key = show ? 's:' + (e.seriesId || idOf.get(show) || show) : 'movies';
    let g = groups.get(key);
    if (!g) groups.set(key, (g = { key, label: show || 'Movies', added: 0, entries: [] }));
    g.entries.push(e);
    g.added = Math.max(g.added, e.added || 0);
  }
  const out = [...groups.values()];
  for (const g of out) g.entries.sort(g.key === 'movies' ? (a, b) => b.added - a.added : (a, b) => place(a) - place(b));
  return out.sort((a, b) => b.added - a.added);
}

/** The finished copy that directly follows `entry` in its show, for the same
 * account: the next episode of its season, or with no later episode of that
 * season saved the first one of the season after it. Never across a gap: an
 * episode in between that is not saved ends the row. Specials (season 0) lead
 * into season 1: Jellyfin lists the Specials season first too.
 * @param {VR.OfflineEntry[]} list @param {VR.OfflineEntry} entry @returns {VR.OfflineEntry | null} */
export function nextSaved(list, entry) {
  const at = CODE.exec(entry.line || '');
  if (entry.type !== 'Episode' || !at) return null;
  const here = place(entry);
  /** @type {VR.OfflineEntry | null} */
  let next = null;
  for (const e of list) {
    if (e.type !== 'Episode' || e.user !== entry.user || e.state !== 'done') continue;
    if (e.seriesId && entry.seriesId ? e.seriesId !== entry.seriesId : showOf(e) !== showOf(entry)) continue;
    const p = place(e);
    if (p > here && p < (next ? place(next) : Infinity)) next = e;
  }
  if (!next) return null;
  const to = /** @type {RegExpExecArray} place() is finite only for a line with a code */ (CODE.exec(next.line));
  const follows = +to[1] === +at[1] ? +to[2] === +at[2] + 1 : +to[1] === +at[1] + 1 && +to[2] === 1;
  return follows ? next : null;
}
