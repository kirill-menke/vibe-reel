/* phone/src/lib/sortsub.js: the caption of a Movies / Shows grid tile follows
 * the sort. Runtime shows the runtime, Rating the year and the rating; a show
 * that is partly watched says how many episodes are left to watch ("6 to
 * watch", the phone's short form; test/web/sortsub.web.test.js holds the
 * web's), except sorted by First aired. Every other case and a title without
 * the value keep the tile's own caption (the year), which the helper signals
 * with undefined. */
import { describe, it, expect, beforeEach } from 'vitest';
import { freshImport } from '../helpers/modules.js';

const TICKS = 10_000_000;
const film = { Id: 'm1', Name: 'Glass Meridian', ProductionYear: 1990, RunTimeTicks: 92 * 60 * TICKS, CommunityRating: 8.72 };
const show = {
  Id: 's1', Name: 'Paper Kingdom', Type: 'Series', ProductionYear: 2010, RunTimeTicks: 47 * 60 * TICKS, CommunityRating: 8.1,
  UserData: { Played: false, PlayedPercentage: 50, UnplayedItemCount: 6 }
};
const ud = (/** @type {Record<string, any>} */ o) => ({ ...show, UserData: { ...show.UserData, ...o } });

/** @type {any} */
let S;
beforeEach(async () => {
  ({ S } = await freshImport({ modules: { S: 'phone/src/lib/sortsub.js' } }));
});

describe('sortSub', () => {
  it('Runtime: the runtime as the title page writes it, with and without hours', () => {
    expect(S.sortSub('runtime', film)).toBe('1 h 32 min');
    expect(S.sortSub('runtime', { ...film, RunTimeTicks: 47 * 60 * TICKS })).toBe('47 min');
    expect(S.sortSub('runtime', { ...film, RunTimeTicks: 120 * 60 * TICKS })).toBe('2 h');
  });

  it('Rating: the year and the rating to one decimal', () => {
    expect(S.sortSub('rating', film)).toBe('1990 · ★ 8.7');
    expect(S.sortSub('rating', { ...film, CommunityRating: 7 })).toBe('1990 · ★ 7.0');
  });

  it('Rating without a year: the year comes from the premiere date, else the rating stands alone', () => {
    expect(S.sortSub('rating', { ...film, ProductionYear: undefined, PremiereDate: '2004-05-01T00:00:00Z' })).toBe('2004 · ★ 8.7');
    expect(S.sortSub('rating', { ...film, ProductionYear: undefined })).toBe('★ 8.7');
  });

  it('a title without the value keeps the tile’s own caption', () => {
    expect(S.sortSub('runtime', { ...film, RunTimeTicks: undefined })).toBeUndefined();
    expect(S.sortSub('runtime', { ...film, RunTimeTicks: 0 })).toBeUndefined();
    expect(S.sortSub('rating', { ...film, CommunityRating: undefined })).toBeUndefined();
    expect(S.sortSub('rating', { ...film, CommunityRating: 0 })).toBeUndefined();
  });

  it('every other sort keeps the tile’s own caption', () => {
    for (const id of ['added', 'title', 'year', 'played']) expect(S.sortSub(id, film)).toBeUndefined();
  });
});

describe('sortSub: a partly watched show', () => {
  it('says how many episodes are left to watch, under the sorts whose value the tile does not show', () => {
    for (const id of ['added', 'title', 'played', 'episodes']) expect(S.sortSub(id, show)).toBe('6 to watch');
    expect(S.sortSub('added', ud({ UnplayedItemCount: 12 }))).toBe('12 to watch');
    expect(S.sortSub('added', ud({ UnplayedItemCount: 1 }))).toBe('1 to watch');
  });

  it('sorted by First aired it keeps the year, the value the grid is ordered by', () => {
    expect(S.sortSub('year', show)).toBeUndefined();
  });

  it('a show not started or watched keeps the year (no progress bar, no count)', () => {
    expect(S.sortSub('added', ud({ PlayedPercentage: 0, UnplayedItemCount: 12 }))).toBeUndefined();
    expect(S.sortSub('added', { ...show, UserData: undefined })).toBeUndefined();
    expect(S.sortSub('added', ud({ Played: true, PlayedPercentage: 100, UnplayedItemCount: 0 }))).toBeUndefined();
    // marked as watched in the grid before the server's count is back
    expect(S.sortSub('added', ud({ Played: true, PlayedPercentage: 50, UnplayedItemCount: 6 }))).toBeUndefined();
    // a percentage without a count: nothing to say
    expect(S.sortSub('added', ud({ UnplayedItemCount: undefined }))).toBeUndefined();
  });

  it('Runtime and Rating keep their value; a movie in progress keeps the year', () => {
    expect(S.sortSub('runtime', show)).toBe('47 min');
    expect(S.sortSub('rating', show)).toBe('2010 · ★ 8.1');
    expect(S.sortSub('added', { ...show, Type: 'Movie', UserData: { Played: false, PlayedPercentage: 40 } })).toBeUndefined();
  });
});
