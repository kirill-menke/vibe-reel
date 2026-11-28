/* MovieDetail's slow-link hint on the phone (P.link, detail.js slowLink): the
 * sentence names the device it was measured on, the phone here. */
import { describe, it, expect, afterEach } from 'vitest';
import { mount, unmount, flushSync } from 'svelte';
import { mockFetch } from '../helpers/fetch.js';
import MovieDetail from '../../phone/src/screens/MovieDetail.svelte';
import { P } from '../../src/lib/player.svelte.js';

/** @type {any} */
let comp;
afterEach(() => {
  if (comp) unmount(comp);
  comp = null;
  P.link = null;
  document.body.innerHTML = '';
});

describe('MovieDetail slow-link hint (phone)', () => {
  it('says what the phone got', () => {
    P.link = { got: 6, at: Date.now() };
    mockFetch().on('GET', /./, { Items: [] });
    const item = { Id: 'm1', Type: 'Movie', Name: 'Iron Tide', MediaSources: [{ Id: 's1', Bitrate: 25e6 }] };
    comp = mount(MovieDetail, { target: document.body, props: { item } });
    flushSync();
    expect(document.querySelector('.detail__hint')?.textContent).toBe('This file needs about 25 Mbit/s; the phone got about 6 earlier — expect buffering.');
  });
});
