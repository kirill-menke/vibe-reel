/* phone/src/lib/sortsub.js: the caption of a Movies / Shows grid tile follows
 * the sort. Runtime shows the runtime, Rating the year and the rating; every
 * other sort and a title without the value keep the tile's own caption (the
 * year), which the helper signals with undefined. */
import { describe, it, expect, beforeEach } from 'vitest';
import { freshImport } from '../helpers/modules.js';

const TICKS = 10_000_000;
const film = { Id: 'm1', Name: 'Glass Meridian', ProductionYear: 1990, RunTimeTicks: 92 * 60 * TICKS, CommunityRating: 8.72 };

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
