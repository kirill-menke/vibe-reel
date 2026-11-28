/* phone/src/lib/pendmenu.js: the long-press menu of a pending tile, shared by
 * the Movies / Shows grid and Home's Recently Added rails.
 *
 * Open leads to the pending page; "Cancel download…" is offered only when
 * reel-api lets the user cancel every row of the title (can_cancel), asks in
 * the action sheet first, and sends DELETE /api/activity/… only on confirm.
 *
 * Phone project only (confirm.svelte.js is the phone's). */
import { describe, it, expect, beforeEach } from 'vitest';
import { freshImport, TEST_MEDIALIB } from '../helpers/modules.js';
import { mockFetch } from '../helpers/fetch.js';
import { flushPromises } from '../helpers/time.js';

const row = (/** @type {Record<string, any>} */ o) => ({ id: 'q-' + o.media_id + '-' + (o.episode || 0), status: 'downloading', progress: 0.4, title: 'Glass Meridian Rising', download_id: null, season: null, episode: null, ...o });
const group = (/** @type {any[]} */ items) => ({ key: items[0].type + ':' + items[0].media_id, type: items[0].type, mediaId: items[0].media_id, title: items[0].title, year: 2024, status: 'downloading', progress: 0.4, items });

/** @type {any} */
let P, C, N, R, net;
beforeEach(async () => {
  ({ P, C, N, R } = await freshImport({ modules: { P: 'phone/src/lib/pendmenu.js', C: 'phone/src/lib/confirm.svelte.js', N: 'src/lib/nav.svelte.js', R: 'phone/src/lib/router.svelte.js' } }));
  R.markBooted();
  net = mockFetch();
});
const labels = (/** @type {any[]} */ items) => items.filter((i) => !i.sep).map((i) => i.label);
const deletes = () => net.calls.filter((/** @type {any} */ c) => c.method === 'DELETE');

describe('pendingMenu', () => {
  it('a title someone else requested: Open alone, which leads to its pending page', () => {
    const g = group([row({ type: 'movie', media_id: '900001', can_cancel: false })]);
    const items = P.pendingMenu(g);
    expect(labels(items)).toEqual(['Open']);
    items[0].action();
    expect(N.S.screen).toBe('pending');
    expect(N.S.pendingKey).toBe('movie:900001');
  });

  it('a show with one row the user may not cancel: no Cancel for the whole title', () => {
    const g = group([row({ type: 'tv', media_id: '400001', season: 1, episode: 1 }), row({ type: 'tv', media_id: '400001', season: 2, episode: 1, can_cancel: false })]);
    expect(labels(P.pendingMenu(g))).toEqual(['Open']);
  });

  it('your own movie: Cancel download… asks first; Keep downloading sends nothing, the confirmed one sends the DELETE', async () => {
    const g = group([row({ type: 'movie', media_id: '900001', can_cancel: true })]);
    const items = P.pendingMenu(g);
    expect(labels(items)).toEqual(['Open', 'Cancel download…']);
    const cancel = items.at(-1);
    expect(cancel.danger).toBe(true);

    cancel.action();
    expect(C.CONFIRM.req).toMatchObject({ message: 'Cancel “Glass Meridian Rising”? What has arrived so far is deleted.', action: 'Cancel download', danger: true, cancel: 'Keep downloading' });
    C.answer(false);
    await flushPromises();
    expect(deletes()).toEqual([]);

    net.on('DELETE', TEST_MEDIALIB + '/api/activity/movie/900001', { removed: ['q-900001-0'] });
    cancel.action();
    C.answer(true);
    await flushPromises();
    expect(deletes().map((/** @type {any} */ c) => c.path)).toEqual(['/api/activity/movie/900001']);
  });

  it('a show: the question counts its episodes', () => {
    const g = group([row({ type: 'tv', media_id: '400001', title: 'Paper Lanterns', season: 1, episode: 1 }), row({ type: 'tv', media_id: '400001', title: 'Paper Lanterns', season: 1, episode: 2 })]);
    P.pendingMenu(g).at(-1).action();
    expect(C.CONFIRM.req.message).toBe('Cancel “Paper Lanterns” (2 episodes)? What has arrived so far is deleted.');
    C.answer(false);
  });
});
