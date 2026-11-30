/* phone/src/lib/sortsub.js in the web build: a show that is partly watched
 * (the tile draws its progress bar) is captioned with the episodes left
 * instead of the year. Shows not started or watched, movies, and the Runtime
 * and Rating sorts keep what they had (test/phone/sortsub.test.js holds the
 * phone, whose short form is "6 to watch"). */
import { describe, it, expect, beforeEach } from 'vitest';
import { freshImport } from '../helpers/modules.js';

const TICKS = 10_000_000;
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

describe('sortSub on the web: a partly watched show', () => {
  it('says how many episodes are left, under the sorts whose value the tile does not show', () => {
    for (const id of ['added', 'title', 'played', 'episodes']) expect(S.sortSub(id, show)).toBe('6 episodes left');
    expect(S.sortSub('added', ud({ UnplayedItemCount: 12 }))).toBe('12 episodes left');
  });

  it('sorted by First aired it keeps the year, the value the grid is ordered by', () => {
    expect(S.sortSub('year', show)).toBeUndefined();
  });

  it('one episode is singular', () => {
    expect(S.sortSub('added', ud({ UnplayedItemCount: 1 }))).toBe('1 episode left');
  });

  it('a show that is not started keeps the year (no progress bar, no count)', () => {
    expect(S.sortSub('added', ud({ PlayedPercentage: 0, UnplayedItemCount: 12 }))).toBeUndefined();
    expect(S.sortSub('added', ud({ PlayedPercentage: undefined, UnplayedItemCount: 12 }))).toBeUndefined();
    expect(S.sortSub('added', { ...show, UserData: undefined })).toBeUndefined();
  });

  it('a watched show keeps the year', () => {
    expect(S.sortSub('added', ud({ Played: true, PlayedPercentage: 0, UnplayedItemCount: 0 }))).toBeUndefined();
    expect(S.sortSub('added', ud({ Played: true, PlayedPercentage: 100, UnplayedItemCount: 0 }))).toBeUndefined();
    // marked as watched in the grid before the server's count is back
    expect(S.sortSub('added', ud({ Played: true, PlayedPercentage: 50, UnplayedItemCount: 6 }))).toBeUndefined();
    // a percentage without a count: nothing to say
    expect(S.sortSub('added', ud({ UnplayedItemCount: 0 }))).toBeUndefined();
    expect(S.sortSub('added', ud({ UnplayedItemCount: undefined }))).toBeUndefined();
  });

  it('Runtime and Rating keep their value', () => {
    expect(S.sortSub('runtime', show)).toBe('47 min');
    expect(S.sortSub('rating', show)).toBe('2010 · ★ 8.1');
  });

  it('a movie in progress keeps the year', () => {
    expect(S.sortSub('added', { ...show, Type: 'Movie', UserData: { Played: false, PlayedPercentage: 40 } })).toBeUndefined();
  });
});
