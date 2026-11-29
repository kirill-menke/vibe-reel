/* lane shell: web/src/lib/urlsync.svelte.js — what a lookup URL carries, and
 * what the tab's title says about a title that became ready in the background. */
import { describe, it, expect, beforeEach } from 'vitest';
import { urlOf, parseUrl, readyTitle, noteReady, readyShown } from '../../web/src/lib/urlsync.svelte.js';

describe('lookup URLs', () => {
  it('carry the title and year, like a chart carries its title', () => {
    expect(urlOf('search', { name: 'lookup', params: { item: { id: '900002', type: 'movie', title: 'Iron Tide', year: 2023 } } })).toBe('/lookup/movie/900002?t=Iron+Tide&y=2023');
    expect(urlOf('search', { name: 'lookup', params: { item: { id: '420005', type: 'tv', title: 'Ä & B', year: null } } })).toBe('/lookup/tv/420005?t=%C3%84+%26+B');
    expect(urlOf('search', { name: 'lookup', params: { item: { id: '1', type: 'movie', title: '' } } })).toBe('/lookup/movie/1');
    expect(urlOf('search', { name: 'lookup', params: { item: { title: 'no id' } } })).toBe('/lookup');
  });

  it('a reload or a shared link gets them back', () => {
    const p = parseUrl('/lookup/movie/900002', '?t=Iron%20Tide&y=2023');
    expect(p.tab).toBe('search');
    expect(p.stack).toEqual([{ name: 'lookup', params: { item: { id: '900002', type: 'movie', title: 'Iron Tide', year: 2023 } } }]);
    // round trip
    const back = urlOf(p.tab, p.stack[0]);
    expect(parseUrl(back.split('?')[0], '?' + back.split('?')[1])).toEqual(p);
  });

  it('an old link without them still opens the page (title filled in by reel-api)', () => {
    expect(parseUrl('/lookup/tv/420005', '').stack).toEqual([{ name: 'lookup', params: { item: { id: '420005', type: 'tv', title: '' } } }]);
    expect(parseUrl('/lookup/movie/7', '?y=abc').stack[0].params?.item).toEqual({ id: '7', type: 'movie', title: '' });
  });
});

describe('chart URLs', () => {
  it('a genre chart linked without ?t= is titled by its genre', () => {
    expect(parseUrl('/search/chart/genre-Science%20Fiction', '').stack).toEqual([{ name: 'chart', params: { key: 'genre-Science Fiction', title: 'Science Fiction' } }]);
    expect(parseUrl('/search/chart/genre-Drama', '?t=Drama%20picks').stack[0].params).toEqual({ key: 'genre-Drama', title: 'Drama picks' });
    expect(parseUrl('/search/chart/top-movie', '').stack[0].params).toEqual({ key: 'top-movie', title: '' });
  });
});

describe('the ready title', () => {
  const e = (/** @type {string} */ title, seen = false, /** @type {string[]} */ eps = []) => ({ key: 'movie:' + title, title, seen, eps });

  beforeEach(() => {
    readyShown();
    noteReady([], false);
  });

  it('an entry that landed while the tab was visible does not rename it, also once the tab is hidden', () => {
    const items = [e('Dune')];
    noteReady(items, false);
    expect(readyTitle(items)).toBe('');
    noteReady(items, true);
    expect(readyTitle(items)).toBe('');
  });

  it('an entry that landed while the tab was hidden is named, until the tab is shown', () => {
    const items = [e('Glass Meridian Rising')];
    noteReady(items, true);
    expect(readyTitle(items)).toBe('Ready: Glass Meridian Rising · VibeReel');
    readyShown();
    expect(readyTitle(items)).toBe('');
    // it stays unseen in the bell, and going to the background again does not bring it back
    noteReady(items, true);
    expect(readyTitle(items)).toBe('');
  });

  it('counts several in words, never a bare number, and only those that landed hidden', () => {
    const old = e('Iron Tide');
    noteReady([old], false);
    const items = [old, e('Northern Line'), e('Dune')];
    noteReady(items, true);
    expect(readyTitle(items)).toBe('Ready: 2 titles · VibeReel');
  });

  it('opening the bell (every entry seen) gives the page its name back', () => {
    const items = [e('Dune')];
    noteReady(items, true);
    items[0].seen = true;
    noteReady(items, true);
    expect(readyTitle(items)).toBe('');
  });

  it('a further episode that lands hidden for a show still unseen in the bell renames the tab; the same entry again does not', () => {
    const first = [e('Northern Line', false, ['1x3'])];
    noteReady(first, false);
    noteReady(first, true);
    expect(readyTitle(first)).toBe('');
    const more = [e('Northern Line', false, ['1x3', '1x4'])];
    noteReady(more, true);
    expect(readyTitle(more)).toBe('Ready: Northern Line · VibeReel');
    readyShown();
    noteReady(more, true);
    expect(readyTitle(more)).toBe('');
  });

  it('entries already there at the first look never rename the tab', async () => {
    const fresh = await import('../../web/src/lib/urlsync.svelte.js?boot');
    const items = [e('Dune')];
    fresh.noteReady(items, true);
    expect(fresh.readyTitle(items)).toBe('');
  });
});
