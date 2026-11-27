/* phone/src/components/detail/detail.js newsSeasons(): the seasons of a show
 * that the news feed knows and the show's page has no season pill for — the
 * dim pills at the end of the season bar ("Get season N" / "Premieres …"). */
import { describe, it, expect } from 'vitest';
import { newsSeasons } from '../../phone/src/components/detail/detail.js';

/** @param {string} media_id @param {number} season @param {'aired' | 'upcoming'} [kind] @returns {Reel.NewsItem} */
const item = (media_id, season, kind = 'aired') => /** @type {Reel.NewsItem} */ ({ id: media_id + ':' + season + ':' + kind, kind, media_id, title: 'Show ' + media_id, season, premiere: null, last_aired: null, episodes_aired: 0, episodes_total: 0, monitored: false });

describe('newsSeasons', () => {
  const feed = [item('200', 2), item('100', 5, 'upcoming'), item('100', 4), item('100', 3)];

  it('keeps this show’s seasons only, in season order', () => {
    expect(newsSeasons(feed, '100', []).map((n) => n.season)).toEqual([3, 4, 5]);
  });

  it('leaves out a season the library or the queue already has a pill for', () => {
    expect(newsSeasons(feed, '100', [1, 2, 3, 5]).map((n) => n.id)).toEqual(['100:4:aired']);
    expect(newsSeasons(feed, '100', [3, 4, 5])).toEqual([]);
  });

  it('lists a season once when the feed has it as upcoming and as aired', () => {
    expect(newsSeasons([item('100', 4, 'aired'), item('100', 4, 'upcoming')], '100', [undefined, null]).map((n) => n.id)).toEqual(['100:4:aired']);
  });

  it('a show without a TheTVDB id has none', () => {
    expect(newsSeasons(feed, undefined, [])).toEqual([]);
    expect(newsSeasons(feed, '', [])).toEqual([]);
  });
});
