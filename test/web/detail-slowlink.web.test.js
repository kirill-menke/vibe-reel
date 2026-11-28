/* MovieDetail's slow-link hint on the web (P.link, detail.js slowLink): the
 * sentence names the device it was measured on, a computer here. */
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

const movie = { Id: 'm1', Type: 'Movie', Name: 'Iron Tide', MediaSources: [{ Id: 's1', Bitrate: 25e6 }] };
function hint() {
  mockFetch().on('GET', /./, { Items: [] });
  comp = mount(MovieDetail, { target: document.body, props: { item: movie } });
  flushSync();
  return document.querySelector('.detail__hint')?.textContent;
}

describe('MovieDetail slow-link hint (web)', () => {
  it('says what this computer got', () => {
    P.link = { got: 6, at: Date.now() };
    expect(hint()).toBe('This file needs about 25 Mbit/s; this computer got about 6 earlier — expect buffering.');
  });

  it('is absent without a measurement', () => {
    expect(hint()).toBeUndefined();
  });
});
