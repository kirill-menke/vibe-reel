/* Phone Home: a requested title that Jellyfin does not have yet leads the
 * Recently Added rail of its kind (phone/src/screens/Home.svelte, `pendMovies`
 * / `pendShows`) with its ring and status, in view at the head of the rail
 * (phone/src/components/Rail.svelte keeps a resting track at its start). A tap
 * opens its pending page; a long press offers the grid tile's menu: Open, and
 * Cancel download… (confirmed in the action sheet) for whoever may cancel it.
 * Seed: Glass Meridian Rising (movie, downloading, nobody's: an admin may
 * cancel it), Paper Lanterns (show, queued). */
import { test, assert } from '../lib/runner.mjs';
import { bootPhone, topHas, tapIn } from '../lib/phone.mjs';

const TILE = '.rail__track .tile[role="button"]';
const NO_PIC = /status of 404 .*\/UserImage\?userId=[0-9a-f]{32}&/; // nicole has no picture

/* Recently Added <kind> on Home: its tiles in order, with the box of each */
const railView = (page, kind) => page.eval((kind, sel) => {
  const rail = [...document.querySelectorAll('.home .rail')].find((r) => r.checkVisibility() && (r.querySelector('.rail__title')?.textContent || '').replace(/\s+/g, '') === 'RecentlyAdded' + kind);
  if (!rail) return null;
  return [...rail.querySelectorAll(sel)].map((e) => {
    const b = e.getBoundingClientRect();
    return { name: e.getAttribute('aria-label'), sub: e.querySelector('.tile__sub')?.textContent.trim() || '', left: Math.round(b.left), right: Math.round(b.right), w: Math.round(b.width), h: Math.round(b.height) };
  });
}, kind, TILE);

const pendingLeads = (page, kind, re) => page.waitFor((kind, src, sel) => {
  const rail = [...document.querySelectorAll('.home .rail')].find((r) => r.checkVisibility() && (r.querySelector('.rail__title')?.textContent || '').replace(/\s+/g, '') === 'RecentlyAdded' + kind);
  const first = rail?.querySelector(sel);
  // at rest: the tile has grown in and the track is back at its start
  return new RegExp(src).test(first?.getAttribute('aria-label') || '') && first.getAnimations({ subtree: true }).length === 0 && first.closest('.rail__track').scrollLeft === 0;
}, { what: 'a pending tile at the head of Recently Added ' + kind, timeout: 10000 }, kind, re.source, TILE);

/* hold a Home rail tile (centred first, at rest) → the menu's items */
async function longPress(page, re) {
  await page.eval((sel, src) => {
    [...document.querySelectorAll('.home ' + sel)].find((e) => new RegExp(src).test(e.getAttribute('aria-label') || '')).scrollIntoView({ block: 'center', inline: 'nearest', behavior: 'instant' });
  }, TILE, re.source);
  await new Promise((r) => setTimeout(r, 300));
  const p = await page.eval((sel, src) => {
    const b = [...document.querySelectorAll('.home ' + sel)].find((e) => new RegExp(src).test(e.getAttribute('aria-label') || '')).getBoundingClientRect();
    return { x: b.left + b.width / 2, y: b.top + b.height / 2 };
  }, TILE, re.source);
  await page.press(p.x, p.y, 750);
  await page.waitFor(() => [...document.querySelectorAll('.ctx [role="menuitem"]')].some((e) => e.checkVisibility()), { what: 'the tile\'s menu', timeout: 5000 });
  await page.waitFor(() => [...document.querySelectorAll('.ctx__menu')].every((m) => m.getAnimations().every((a) => a.playState !== 'running')), { what: 'menu settled', timeout: 5000 });
  return page.eval(() => [...document.querySelectorAll('.ctx [role="menuitem"]')].filter((e) => e.checkVisibility()).map((e) => e.textContent.trim()));
}

test('phone home pending: a requested movie and show lead Recently Added in view with their status; a tap opens the pending page; a long press offers Open and Cancel download…, confirmed in the action sheet, and the tile leaves the rail', { app: 'phone', fast: false, timeout: 90000 }, async (t) => {
  const { page, srv } = t;
  await bootPhone(t);
  await pendingLeads(page, 'Movies', /^Glass Meridian Rising, /);
  await pendingLeads(page, 'Shows', /^Paper Lanterns, /);

  const movies = await railView(page, 'Movies');
  const shows = await railView(page, 'Shows');
  const vw = await page.eval(() => innerWidth);
  t.log(JSON.stringify({ movies: movies.slice(0, 3), shows: shows.slice(0, 2), vw }));
  assert.match(movies[0].name, /^Glass Meridian Rising, Downloading \d+%, 1 h 11 min left$/);
  assert.equal(movies[0].sub, '1h 11m left', 'the caption is the time left, short enough for the poster: the ring holds the percent');
  assert(movies[0].left >= 0 && movies[0].right <= vw && movies[0].left < movies[1].left, 'the pending tile is whole and first: ' + JSON.stringify(movies[0]));
  assert(movies[0].w >= 44 && movies[0].h >= 44, 'a touch target of at least 44 pt');
  assert.equal(movies.filter((m) => /^Glass Meridian Rising/.test(m.name)).length, 1, 'once');
  assert(movies.length > 1 && !/,/.test(movies[1].name), 'the library\'s newest movies follow');
  assert.equal(shows[0].name, 'Paper Lanterns, Queued');
  assert(shows[0].left >= 0 && shows[0].right <= vw, 'the show\'s pending tile is whole too');

  await t.step('a tap opens the pending page; Back returns to Home with the tile still leading', async () => {
    await tapIn(page, TILE, /^Paper Lanterns, /);
    await page.waitFor(() => /Paper Lanterns/.test([...document.querySelectorAll('.route')].filter((e) => e.checkVisibility()).at(-1).querySelector('h1')?.textContent || ''), { what: 'the pending page of Paper Lanterns', timeout: 8000 });
    // the page zooms out of the tile: Back is tapped once it rests
    await page.waitFor(() => [...document.querySelectorAll('.route')].every((r) => r.getAnimations().every((a) => a.playState !== 'running')) && !document.querySelector('.route[hidden] ~ .route')?.inert, { what: 'the push settled', timeout: 5000 });
    await tapIn(page, '.iconbtn', /^Back/);
    await page.waitFor(() => document.querySelector('.home')?.checkVisibility(), { what: 'back on Home', timeout: 8000 });
    await pendingLeads(page, 'Shows', /^Paper Lanterns, /);
  });

  await t.step('a long press: Open and Cancel download…; the sheet asks, the confirmed cancel sends DELETE and the tile leaves', async () => {
    assert.deepEqual(await longPress(page, /^Glass Meridian Rising, /), ['Open', 'Cancel download…']);
    assert.equal(await page.eval(() => document.querySelector('.ctx').getAttribute('aria-label')), 'Glass Meridian Rising');
    await tapIn(page, '.ctx [role="menuitem"]', /^Cancel download/, { scope: 'doc' });
    const s = await page.waitFor(() => {
      const b = document.querySelector('.actsheet:not([inert]) .actsheet__box');
      return b && b.getAnimations().every((a) => a.playState !== 'running') && { msg: b.querySelector('.actsheet__msg')?.textContent.trim(), act: b.querySelector('.actsheet__btn--danger')?.textContent.trim() };
    }, { what: 'confirm sheet settled', timeout: 8000 });
    assert.equal(s.msg, 'Cancel “Glass Meridian Rising”? What has arrived so far is deleted.');
    assert.equal(s.act, 'Cancel download');
    assert.equal(srv.requests({ origin: 'ml', method: 'DELETE', path: '/api/activity/' }).length, 0, 'nothing sent before the confirmation');
    await page.tapSel('.actsheet:not([inert]) .actsheet__btn--danger');
    // its Trending tile stays; the rail's pending tile goes with the next feed
    await page.waitFor((sel) => ![...document.querySelectorAll('.home ' + sel)].some((e) => /^Glass Meridian Rising, /.test(e.getAttribute('aria-label') || '')), { what: 'the cancelled title left the rail', timeout: 15000 }, TILE);
    const d = srv.requests({ origin: 'ml', method: 'DELETE', path: '/api/activity/' });
    assert.deepEqual(d.map((e) => [e.path, e.status]), [['/api/activity/movie/900001', 200]]);
    const after = await railView(page, 'Movies');
    assert(after.length > 0 && !/,/.test(after[0].name), 'the rail is the library\'s again: ' + after[0]?.name);
  });
});

test('phone home pending: someone who did not request the title gets Open alone', { app: 'phone', fast: false, allowErrors: [NO_PIC], timeout: 60000 }, async (t) => {
  const { page } = t;
  await bootPhone(t, { user: 'nicole' });
  await pendingLeads(page, 'Movies', /^Glass Meridian Rising, /);
  assert.deepEqual(await longPress(page, /^Glass Meridian Rising, /), ['Open']);
  await tapIn(page, '.ctx [role="menuitem"]', /^Open$/, { scope: 'doc' });
  await topHas(page, '.btn__pct');
});
