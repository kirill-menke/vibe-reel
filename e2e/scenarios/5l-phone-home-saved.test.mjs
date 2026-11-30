/* Phone: without the server, Home starts the copy saved on the iPhone
 * (phone/src/screens/Home.svelte playSaved → lib/offline.svelte.js playOffline).
 * Home paints the last session with /jf down; the title to resume and one
 * Continue Watching tile have a finished copy in the index (localStorage
 * `reel.offline`, seeded as in 5j-phone-downloads-groups), the other tile has
 * none.
 * The fake serves no segments, so the index names copies whose files are not
 * in Cache Storage: a start that reaches the copy answers with the toast
 * "This download is damaged …", which is what tells it apart from a tap that
 * does nothing. That a copy with its files plays is test/phone/offline.play.test.js.
 * UI-agnostic: the hero's Resume button, the tiles' labels, the toast's text. */
import { test, assert } from '../lib/runner.mjs';
import { bootPhone, tapIn } from '../lib/phone.mjs';

const HTTP_503 = [/Failed to load resource: the server responded with a status of 503/];

/* the toast stays in the page while it is off (.toast--off) */
const toastText = (page) => page.eval(() => document.querySelector('.toast:not(.toast--off)')?.textContent.trim() || null);
const damaged = (page, what) => page.waitFor(() => /This download is damaged/.test(document.querySelector('.toast:not(.toast--off)')?.textContent || ''), { what, timeout: 8000 });
const noToast = (page) => page.waitFor(() => !document.querySelector('.toast:not(.toast--off)'), { what: 'the toast gone', timeout: 10000 });
const cells = (page) => page.eval(() => [...document.querySelectorAll('.rail')]
  .filter((r) => r.checkVisibility() && /^Continue Watching/.test(r.querySelector('.rail__title')?.textContent.trim() || ''))
  .flatMap((r) => [...r.querySelectorAll('[data-cell^="cw-"]:not([inert])')].map((c) => c.dataset.cell.slice(3))));
const resume = (page) => page.eval(() => {
  const b = [...document.querySelectorAll('.homehero__body:not([inert]) .hero__actions button')].find((b) => b.textContent.trim() === 'Resume');
  return b ? { disabled: b.disabled, h: b.getBoundingClientRect().height } : null;
});

test('phone home saved: with /jf down the hero’s Resume and a tile start the copy saved on the iPhone; a tile without a copy is faded and does nothing', { app: 'phone', timeout: 90000, allowErrors: HTTP_503 }, async (t) => {
  const { page, srv } = t;
  const w = srv.world;
  await bootPhone(t);
  const uid = await page.eval(() => localStorage.getItem('reel.userId'));
  await page.waitFor(() => document.querySelectorAll('.rail [data-cell^="cw-"]').length === 2, { what: 'Home live with 2 Continue Watching tiles under the hero', timeout: 10000 });
  const tiles = await cells(page);
  // the titles in progress: the hero resumes the one that is not in the rail
  const going = [...w.userData.entries()].filter(([k, v]) => k.startsWith(uid + ':') && v.PlaybackPositionTicks > 0 && !v.Played).map(([k]) => k.split(':')[1]);
  const hero = going.filter((id) => !tiles.includes(id));
  assert(tiles.length === 2 && hero.length === 1, 'one title in the hero, two in the rail: ' + JSON.stringify({ tiles, going }));
  const [withCopy, without] = tiles;
  // saveHome is debounced 1.5 s after the live load
  await page.waitFor((k) => !!JSON.parse(localStorage.getItem(k) || 'null')?.entries?.length, { what: 'reel.homeSnap saved', timeout: 6000 }, 'reel.homeSnap.' + uid);
  await page.eval((ids, user) => {
    localStorage.setItem('reel.offline', JSON.stringify(ids.map((id, i) => ({
      id, user, dir: user + '.' + id, quality: 'original', type: 'Movie', title: 'Copy ' + i, line: '', series: null, seriesId: null, added: 100 + i,
      state: 'done', error: null, done: 10, total: 10, bytes: 400e6, est: 400e6, pos: 0, dur: 1800, posAt: 0, sync: false, pics: 0, img: null
    }))));
    return true;
  }, [hero[0], withCopy], uid);

  // cold start with the server answering 503 to everything under /jf
  srv.fault({ origin: 'jf' }, { status: 503, text: 'Service Unavailable' });
  await page.reload();
  await page.waitFor(() => {
    const b = document.querySelector('.banner[role="status"]');
    return !!b && b.checkVisibility() && document.querySelectorAll('.rail [data-cell^="cw-"]').length === 2;
  }, { what: 'Home painted from the last session under the offline banner', timeout: 10000 });
  assert.deepEqual(await cells(page), tiles, 'the same tiles as last session');

  // the hero's title is saved: Resume is a live 44 pt button
  const btn = await resume(page);
  assert(btn && !btn.disabled && btn.h >= 44, 'Resume is enabled for a saved title: ' + JSON.stringify(btn));

  // a tile without a copy is shown disabled, the saved one is not
  const look = (id) => page.eval((sel) => {
    const el = document.querySelector(sel);
    return { off: el.getAttribute('aria-disabled'), opacity: getComputedStyle(el).opacity };
  }, '[data-cell="cw-' + id + '"] [role="button"]');
  assert.deepEqual(await look(without), { off: 'true', opacity: '0.4' }, 'the tile without a copy is faded');
  assert.deepEqual(await look(withCopy), { off: null, opacity: '1' }, 'the saved tile is not');

  // a tile without a copy: nothing starts, nothing is said
  await tapIn(page, '[data-cell="cw-' + without + '"] [role="button"]', /^Play /);
  await new Promise((r) => setTimeout(r, 800));
  assert.equal(await toastText(page), null, 'a tile without a copy stays silent');
  assert(!!(await resume(page)), 'Home is still up');

  // Resume reaches the copy (its files are not there: the fake has none to save)
  await tapIn(page, '.homehero__body:not([inert]) .hero__actions button', /^Resume$/);
  await damaged(page, 'Resume went to the saved copy');
  await noToast(page);
  // and so does the tile of the other saved title
  await tapIn(page, '[data-cell="cw-' + withCopy + '"] [role="button"]', /^Play /);
  await damaged(page, 'the tile went to the saved copy');
});

test('phone home saved: with /jf down and nothing saved, Resume stays disabled', { app: 'phone', timeout: 60000, allowErrors: HTTP_503 }, async (t) => {
  const { page, srv } = t;
  await bootPhone(t);
  const uid = await page.eval(() => localStorage.getItem('reel.userId'));
  await page.waitFor(() => document.querySelectorAll('.rail [data-cell^="cw-"]').length === 2, { what: 'Home live', timeout: 10000 });
  await page.waitFor((k) => !!JSON.parse(localStorage.getItem(k) || 'null')?.entries?.length, { what: 'reel.homeSnap saved', timeout: 6000 }, 'reel.homeSnap.' + uid);
  srv.fault({ origin: 'jf' }, { status: 503, text: 'Service Unavailable' });
  await page.reload();
  await page.waitFor(() => !!document.querySelector('.banner[role="status"]')?.checkVisibility() && !!document.querySelector('.homehero__body:not([inert]) .hero__actions button'), { what: 'Home painted under the offline banner', timeout: 10000 });
  const btn = await resume(page);
  assert(btn && btn.disabled, 'Resume is disabled without a copy: ' + JSON.stringify(btn));
});
