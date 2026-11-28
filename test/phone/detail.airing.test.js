/* phone/src/components/detail/detail.js nextAiring() / airDay() / airsLine() /
 * localDay(): the one dimmed row that closes a season's list on a show's page,
 * the next episode that has not aired yet with its date ("Airs 3 Dec 2026"),
 * and the day as the web's head says it ("Next episode airs 3 Dec 2026"). */
import { describe, it, expect } from 'vitest';
import { nextAiring, airDay, airsLine, localDay } from '../../phone/src/components/detail/detail.js';

/** @param {number | null} season @param {number | null} episode @param {string | null} air_date @returns {Reel.EpisodeMetadata} */
const ep = (season, episode, air_date, has_file = false) => ({ season, episode, title: 'S' + season + 'E' + episode, overview: '', air_date, still: null, has_file });
const TODAY = '2026-11-28';
const at = (/** @type {Reel.EpisodeMetadata[]} */ list) => {
  const e = nextAiring(list, TODAY);
  return e && e.season + ':' + e.episode;
};

describe('nextAiring', () => {
  it('is the earliest episode by season and number that airs today or later, whatever the list order', () => {
    expect(at([ep(3, 2, '2026-12-10'), ep(2, 9, '2026-12-03'), ep(3, 1, '2026-12-03'), ep(2, 8, '2026-11-20')])).toBe('2:9');
    expect(at([ep(2, 8, '2026-11-28')])).toBe('2:8');
  });

  it('never lists an episode that aired and is missing', () => {
    expect(at([ep(1, 1, '2026-11-27'), ep(1, 2, '2025-01-01')])).toBe(null);
    expect(at([ep(1, 7, '2026-11-27'), ep(1, 8, '2026-12-04')])).toBe('1:8');
  });

  it('ignores specials, undated episodes and ones without a number', () => {
    expect(at([ep(0, 1, '2026-12-01'), ep(1, 9, null), ep(null, 3, '2026-12-01'), ep(1, null, '2026-12-01')])).toBe(null);
    expect(at([ep(0, 1, '2026-12-01'), ep(1, 9, '2026-12-08')])).toBe('1:9');
  });

  it('skips an episode that already has its file', () => {
    expect(at([ep(1, 4, '2026-12-01', true), ep(1, 5, '2026-12-08')])).toBe('1:5');
  });

  it('takes a calendar day only: a timestamp or junk is not a date to promise', () => {
    expect(at([ep(1, 4, '2026-12-01T00:00:00Z'), ep(1, 5, 'soon')])).toBe(null);
  });

  it('has nothing for a show without metadata', () => {
    expect(nextAiring(null, TODAY)).toBe(null);
    expect(nextAiring([], TODAY)).toBe(null);
  });
});

describe('airDay / airsLine / localDay', () => {
  it('says the date, or today on the day', () => {
    expect(airsLine('2026-12-03', TODAY)).toBe('Airs 3 Dec 2026');
    expect(airsLine(TODAY, TODAY)).toBe('Airs today');
  });

  it('airDay is the day alone, for a sentence of its own', () => {
    expect(airDay('2026-12-03', TODAY)).toBe('3 Dec 2026');
    expect(airDay('2027-01-01', TODAY)).toBe('1 Jan 2027');
    expect(airDay(TODAY, TODAY)).toBe('today');
  });

  it('localDay is the local calendar day, zero-padded', () => {
    expect(localDay(new Date(2026, 0, 5, 23, 59))).toBe('2026-01-05');
    expect(localDay(new Date(2026, 10, 28, 0, 0))).toBe('2026-11-28');
  });
});
