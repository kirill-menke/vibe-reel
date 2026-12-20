/* The chart helpers phone Chart.svelte shares with Search.svelte (phone + web):
 *  - chartMeta(): a category's (or chart's) browse row and who publishes it.
 *    A reel-api from before the critics' lists sends neither, so they come
 *    from the key: 'genre-*' is a genre, anything else one of IMDb's Top 250s
 *    (the only other lists it had);
 *  - chartTitle(): a Top 250 is named by who ranks it and how many titles the
 *    server matched (250 without a count: the Chart page), any other list by
 *    its own title;
 *  - kindsWord(): the kinds a list holds, as a card or page head says them. */
import { describe, it, expect } from 'vitest';
import { chartMeta, chartTitle, kindsWord } from '../../phone/src/screens/Chart.svelte';

describe('chartMeta', () => {
  it('keeps what reel-api sends', () => {
    expect(chartMeta({ key: 'letterboxd-top', group: 'top', source: 'Letterboxd' })).toEqual({ group: 'top', source: 'Letterboxd' });
    expect(chartMeta({ key: 'sight-and-sound', group: 'canon', source: 'Sight and Sound' })).toEqual({ group: 'canon', source: 'Sight and Sound' });
    expect(chartMeta({ key: 'imdb-lowest', group: 'more', source: 'IMDb' })).toEqual({ group: 'more', source: 'IMDb' });
  });

  it('an older reel-api (no source/group): genre-* is a genre, the rest IMDb Top 250s', () => {
    expect(chartMeta({ key: 'top-movie' })).toEqual({ group: 'top', source: 'IMDb' });
    expect(chartMeta({ key: 'top-tv' })).toEqual({ group: 'top', source: 'IMDb' });
    expect(chartMeta({ key: 'genre-Science Fiction' })).toEqual({ group: 'genre', source: 'IMDb' });
  });
});

describe('chartTitle', () => {
  it('a Top 250 by who ranks it, with the count the server matched', () => {
    expect(chartTitle({ group: 'top', source: 'IMDb', title: 'Top 250 Movies', count: 243 })).toBe('IMDb Top 243');
    expect(chartTitle({ group: 'top', source: 'Letterboxd', title: 'Top 250 Films', count: 250 })).toBe('Letterboxd Top 250');
    // the Chart page has no count, nor does an empty answer
    expect(chartTitle({ group: 'top', source: 'Letterboxd', title: 'Top 250 Films' })).toBe('Letterboxd Top 250');
    expect(chartTitle({ group: 'top', source: 'IMDb', title: 'Top 250 Shows', count: 0 })).toBe('IMDb Top 250');
  });

  it('every other list by its own title', () => {
    expect(chartTitle({ group: 'canon', source: 'Oscars', title: 'Best Picture Winners', count: 99 })).toBe('Best Picture Winners');
    expect(chartTitle({ group: 'more', source: 'IMDb', title: 'Lowest Rated Movies', count: 100 })).toBe('Lowest Rated Movies');
    expect(chartTitle({ group: 'genre', source: 'IMDb', title: 'Drama', count: 40 })).toBe('Drama');
  });

  it('an older reel-api’s categories, filled in by chartMeta, keep their names', () => {
    const top = { key: 'top-movie', title: 'Top 250 Movies', count: 250 };
    expect(chartTitle({ ...top, ...chartMeta(top) })).toBe('IMDb Top 250');
    const genre = { key: 'genre-Drama', title: 'Drama', count: 40 };
    expect(chartTitle({ ...genre, ...chartMeta(genre) })).toBe('Drama');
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
