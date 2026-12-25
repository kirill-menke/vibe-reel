/* The chart helpers phone Chart.svelte shares with Search.svelte (phone + web):
 *  - chartMeta(): a category's (or chart's) browse row and who publishes it.
 *    A reel-api from before the critics' lists sends neither, so they come
 *    from the key: 'genre-*' is a genre, anything else one of IMDb's Top 250s
 *    (the only other lists it had);
 *  - chartTitle(): a Top 250 is named by who ranks it, any other list by its
 *    own title;
 *  - kindsWord(): the kinds a list holds, as a card says them. */
import { describe, it, expect } from 'vitest';
import { chartMeta, chartTitle, kindsWord } from '../../phone/src/screens/Chart.svelte';

describe('chartMeta', () => {
  it('keeps what reel-api sends', () => {
    expect(chartMeta({ key: 'letterboxd-top', group: 'top', source: 'Letterboxd' })).toEqual({ group: 'top', source: 'Letterboxd' });
    expect(chartMeta({ key: 'sight-and-sound', group: 'canon', source: 'Sight and Sound' })).toEqual({ group: 'canon', source: 'Sight and Sound' });
  });

  it('an older reel-api (no source/group): genre-* is a genre, the rest IMDb Top 250s', () => {
    expect(chartMeta({ key: 'top-movie' })).toEqual({ group: 'top', source: 'IMDb' });
    expect(chartMeta({ key: 'top-tv' })).toEqual({ group: 'top', source: 'IMDb' });
    expect(chartMeta({ key: 'genre-Science Fiction' })).toEqual({ group: 'genre', source: 'IMDb' });
  });
});

describe('chartTitle', () => {
  it('a Top 250 by who ranks it, every other list by its own title', () => {
    expect(chartTitle({ group: 'top', source: 'IMDb', title: 'Top 250' })).toBe('IMDb Top 250');
    expect(chartTitle({ group: 'canon', source: 'Oscars', title: 'Best Picture Winners' })).toBe('Best Picture Winners');
    expect(chartTitle({ group: 'genre', source: 'IMDb', title: 'Drama' })).toBe('Drama');
  });

  it('an older reel-api’s two Top 250s, filled in by chartMeta, stay told apart', () => {
    const name = (/** @type {{ key: string, title: string }} */ c) => chartTitle({ ...c, ...chartMeta(c) });
    expect([name({ key: 'top-movie', title: 'Top 250 Movies' }), name({ key: 'top-tv', title: 'Top 250 Shows' })]).toEqual(['IMDb Top 250 Movies', 'IMDb Top 250 Shows']);
  });
});

describe('kindsWord', () => {
  it('names the kinds a list holds', () => {
    expect(kindsWord(['movie'])).toBe('Movies');
    expect(kindsWord(['tv'])).toBe('Shows');
    expect(kindsWord(['movie', 'tv'])).toBe('Movies & shows');
    expect(kindsWord(['tv', 'tv'])).toBe('Shows');
  });
});
