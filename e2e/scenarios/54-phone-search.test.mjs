/* Phone Search tab (phone/src/screens/Search.svelte, LookupDetail.svelte,
 * Chart.svelte) and PendingDetail, plus the phone's activity cadence
 * (src/lib/activity.svelte.js: 4 s only while something moves, else 30 s):
 *  - typing queries /ml/api/lookup for tv + movie; a title not in the library
 *    opens LookupDetail; Add → POST /ml/api/library, the toast's Undo →
 *    DELETE /ml/api/library/{type}/{id}?undo=<the add's token> (phone-only);
 *  - with nothing typed the chart cards show, one group per reel-api row (a
 *    Top 250 named by who ranks it); one opens the Chart screen with rank
 *    badges in the server's order;
 *  - a downloading title opens PendingDetail with the live % / speed, and a
 *    poll moves it. */
import { test, assert } from '../lib/runner.mjs';
import { bootPhone, topRoute, openTab } from '../lib/phone.mjs';
import { holds, sleep } from '../lib/page.mjs';
import { until } from '../lib/player.mjs';

/* the top visible route element's key and the first match of css inside it */
const topHas = (page, css) => page.waitFor((css) => {
  const r = [...document.querySelectorAll('.route')].filter((e) => e.checkVisibility());
  const top = r[r.length - 1];
  if (!top || document.querySelector('.zoom-art')) return null;
  if (top.getAnimations({ subtree: true }).some((a) => a.playState === 'running' && a.effect?.getTiming().iterations !== Infinity)) return null;
  return top.querySelector(css) ? top.dataset.key : null;
}, { what: 'top route with ' + css, timeout: 10000 }, css);

/* tap the first visible element inside the top route matching css whose text / aria-label matches re */
async function tapIn(page, css, re) {
  const p = await page.waitFor((css, src) => {
    const r = [...document.querySelectorAll('.route')].filter((e) => e.checkVisibility());
    const top = r[r.length - 1];
    const el = top && [...top.querySelectorAll(css)].find((b) => b.checkVisibility() && new RegExp(src).test((b.getAttribute('aria-label') || b.textContent).trim()));
    if (!el) return null;
    el.scrollIntoView({ block: 'center' });
    const b = el.getBoundingClientRect();
    return b.width ? { x: b.left + b.width / 2, y: b.top + b.height / 2 } : null;
  }, { what: `${css} ${re}`, timeout: 10000 }, css, re.source);
  await page.tap(p.x, p.y);
}

const lookups = (srv) => srv.requests({ origin: 'ml', path: '/api/lookup' }).map((e) => Object.fromEntries(new URLSearchParams(e.search)));

test('phone search: typing looks up tv + movie; a new title opens LookupDetail; Add → POST /api/library; the toast’s Undo → DELETE with the add’s token', { app: 'phone', fast: false, timeout: 60000 }, async (t) => {
  const { page, srv } = t;
  const ml = srv.world.ml;
  await bootPhone(t);
  await openTab(page, 'Search');
  await page.tapSel('.search__input');
  await page.waitFor(() => document.activeElement?.classList.contains('search__input'), { what: 'search input focused' });
  await page.type('harbor l');
  await until(() => lookups(srv).filter((q) => q.q === 'harbor l').length >= 2, 'lookups for "harbor l"', 8000);
  const ql = lookups(srv).filter((q) => q.q === 'harbor l');
  assert.deepEqual(ql.map((q) => q.type).sort(), ['movie', 'tv'], 'one lookup per type');
  assert(lookups(srv).every((q) => q.q.length >= 2), 'nothing looked up below 2 letters: ' + JSON.stringify(lookups(srv).map((q) => q.q)));

  const target = ml.catalog.get('movie:900008') || [...ml.catalog.values()].find((e) => e.type === 'movie' && String(e.id) === '900008');
  assert(target && /Harbor Lights/.test(target.title) && !target.added, 'Harbor Lights is a catalog title not in the library');
  await tapIn(page, '.srch__grid .tile[role="button"]', new RegExp('^' + target.title));
  const key = await topHas(page, '.detail__title');
  assert(/^lookup-/.test(key), 'LookupDetail route: ' + key);
  assert.equal(await page.eval(() => [...document.querySelectorAll('.route')].filter((e) => e.checkVisibility()).at(-1).querySelector('.detail__title').textContent.trim()), target.title);
  assert(srv.requests({ origin: 'ml', path: '/api/metadata/movie/900008' }).length >= 1, 'metadata fetched');

  await tapIn(page, 'button', /^Add to library$/);
  const add = await until(() => srv.requests({ origin: 'ml', method: 'POST', path: '/api/library' })[0], 'POST /api/library', 8000);
  assert.equal(add.status, 202);
  const token = await until(() => ml.adds.find((a) => String(a.id) === '900008')?.undo, 'the add recorded');
  const toastText = await page.waitFor(() => {
    const t = document.querySelector('.toast');
    return t && t.querySelector('.toast__action') && t.checkVisibility() && t.textContent.trim();
  }, { what: 'toast with Undo', timeout: 8000 });
  assert(/Undo/.test(toastText), 'toast offers Undo: ' + toastText);
  await page.tapSel('.toast .toast__action');
  const del = await until(() => srv.requests({ origin: 'ml', method: 'DELETE', path: '/api/library/' })[0], 'DELETE /api/library', 8000);
  assert.equal(del.path, '/api/library/movie/900008');
  assert.equal(new URLSearchParams(del.search).get('undo'), token, 'Undo carries the add’s token');
  assert.equal(del.status, 200, 'undo accepted');
  assert(ml.undos.some((u) => String(u.id) === '900008'), 'the fake saw the undo');
  // nothing left the phone origin for any of it
  const phoneHost = new URL(srv.urls.phone).host;
  assert.deepEqual(srv.log.filter((e) => !e.path.startsWith('/__fixture/') && e.host !== phoneHost).map((e) => e.path), [], 'one origin');
});

test('phone search: an answer leaves the scrolled results where they are; a keystroke that changes the query returns them to the top and keeps the keyboard', { app: 'phone', fast: false, timeout: 60000 }, async (t) => {
  const { page, srv } = t;
  const INPUT = '.search__input';
  const state = () => page.eval((sel) => {
    const main = [...document.querySelectorAll('main.srch')].find((e) => e.checkVisibility());
    return { y: main.scrollTop, focus: document.activeElement?.matches(sel) || false };
  }, INPUT);
  const answered = (what) => page.waitFor(() => {
    const main = [...document.querySelectorAll('main.srch')].find((e) => e.checkVisibility());
    return main?.querySelector('.srch__grid')?.getAttribute('aria-busy') === 'false';
  }, { what, timeout: 8000 });
  const focusField = async () => {
    await page.tapSel(INPUT);
    await page.waitFor((sel) => document.activeElement?.matches(sel), { what: 'search input focused' }, INPUT);
  };
  await bootPhone(t);
  await openTab(page, 'Search');
  await focusField();
  await page.type('harbor');
  await until(() => lookups(srv).filter((q) => q.q === 'harbor').length >= 2, 'lookups for "harbor"', 8000);
  await answered('the answer for "harbor" is on screen');

  // a finger scrolls the results: the keyboard goes away, the page stays in search mode
  await page.swipe(196, 620, 196, 320);
  await page.waitFor(() => [...document.querySelectorAll('main.srch')].find((e) => e.checkVisibility())?.scrollTop > 24, { what: 'the results scrolled by more than 24 px', timeout: 8000 });
  await sleep(600); // the glide ends
  assert.equal((await state()).focus, false, 'scrolling put the keyboard away');

  // Search on the keyboard looks the same query up again: the answer moves nothing
  await focusField();
  const y = (await state()).y;
  assert(y > 24, 'still scrolled with the field focused: ' + y);
  const before = lookups(srv).length;
  await page.key('Enter');
  await until(() => lookups(srv).length >= before + 2, 'a further lookup per kind after Enter', 8000);
  await answered('the second answer is on screen');
  await sleep(300);
  assert.equal((await state()).y, y, 'the answer left the results where they were');

  // typing on from the scrolled page: back to the top, and the field keeps the focus
  await focusField();
  await page.type(' l');
  assert.deepEqual(await state(), { y: 0, focus: true }, 'the changed query starts at the top');
  await sleep(400);
  assert.deepEqual(await state(), { y: 0, focus: true }, 'the jump to the top did not put the keyboard away');
});

test('phone search: when the shows lookup fails, the movies still show under a note with Try again, nothing says "No results"; an unconfigured kind stays silent', { app: 'phone', fast: false, timeout: 60000 }, async (t) => {
  const { page } = t;
  await bootPhone(t);
  await openTab(page, 'Search');
  // the fake's fault switch matches the path only (it would fail both kinds):
  // fail the tv lookup alone, in the page, as reel-api does when Sonarr is down
  await page.eval(() => {
    const f = window.fetch;
    window.__tvFail = 'temporarily_unavailable';
    window.fetch = (u, o) => window.__tvFail && /\/api\/lookup\?/.test(String(u)) && /[?&]type=tv\b/.test(String(u))
      ? Promise.resolve(new Response(JSON.stringify({ error: window.__tvFail, detail: 'library service temporarily unavailable' }), { status: 503, headers: { 'Content-Type': 'application/json' } }))
      : f(u, o);
  });
  const NOTE = /Shows to add didn’t load/;
  const text = () => page.eval(() => [...document.querySelectorAll('main.srch')].find((e) => e.checkVisibility())?.innerText || '');
  const labels = () => page.eval(() => [...document.querySelectorAll('main.srch .srch__grid .tile[role="button"]')].filter((e) => e.checkVisibility()).map((e) => e.getAttribute('aria-label') || ''));
  const answered = (what) => page.waitFor(() => {
    const m = [...document.querySelectorAll('main.srch')].find((e) => e.checkVisibility());
    return !!m && (m.querySelector(':scope > .state') || m.querySelector('.srch__grid')?.getAttribute('aria-busy') === 'false');
  }, { what, timeout: 8000 });
  const search = async (q) => {
    if (await page.eval(() => !!document.querySelector('main.srch .search__clear'))) await page.tapSel('main.srch .search__clear');
    else await page.tapSel('.search__input');
    await page.waitFor(() => document.activeElement?.classList.contains('search__input') && !document.activeElement.value, { what: 'an empty focused field' });
    await page.type(q);
    await answered('the answer for "' + q + '"');
    await sleep(300);
  };

  // nothing found but the shows lookup failed: not "No results … check the spelling"
  await search('paper lanterns');
  let s = await text();
  assert(!/No results/.test(s), 'no false "No results": ' + s.slice(0, 300));
  assert(/Search didn’t work/.test(s) && NOTE.test(s), 'says the shows did not load: ' + s.slice(0, 300));

  // the movie still shows; the note says the shows are missing, above the grid in the first screen
  await search('golden frontier');
  s = await text();
  assert(NOTE.test(s), 'the note: ' + s.slice(0, 300));
  let l = await labels();
  assert(l.some((x) => /^The Golden Frontier\b/.test(x)), 'the library movie shows: ' + JSON.stringify(l));
  assert(!l.some((x) => /^Golden Frontier\b/.test(x)), 'the show is not there yet: ' + JSON.stringify(l));
  const box = await page.eval(() => {
    const n = [...document.querySelectorAll('main.srch .lib__more')].find((e) => e.checkVisibility());
    const g = document.querySelector('main.srch .srch__grid');
    return n && { bottom: n.getBoundingClientRect().bottom, vh: innerHeight, beforeGrid: !!(n.compareDocumentPosition(g) & Node.DOCUMENT_POSITION_FOLLOWING) };
  });
  assert(box && box.beforeGrid && box.bottom < box.vh, 'the note sits above the grid, on the first screen: ' + JSON.stringify(box));

  // Sonarr is back: Try again brings the show and the note goes
  await page.eval(() => { window.__tvFail = null; });
  await tapIn(page, 'button', /^Try again$/);
  await page.waitFor(() => [...document.querySelectorAll('main.srch .srch__grid .tile[role="button"]')].some((e) => /^Golden Frontier\b/.test(e.getAttribute('aria-label') || '')), { what: 'the show after Try again', timeout: 8000 });
  assert(!NOTE.test(await text()), 'the note is gone');

  // a household without Sonarr (not_available): no note, an honest "No results"
  await page.eval(() => { window.__tvFail = 'not_available'; });
  await search('golden frontier');
  s = await text();
  assert(!/didn’t load|didn’t work/.test(s), 'an unconfigured kind is silent: ' + s.slice(0, 300));
  l = await labels();
  assert(l.some((x) => /^The Golden Frontier\b/.test(x)) && !l.some((x) => /^Golden Frontier\b/.test(x)), 'only the movie: ' + JSON.stringify(l));
  await search('paper lanterns');
  assert(/No results for “paper lanterns”/.test(await text()), 'nothing to add without Sonarr is "No results"');
});

test('phone search: chart cards open the Chart screen with ranks, its movies or its shows under a switch; a downloading title opens PendingDetail with live % that follows the feed', { app: 'phone', fast: false, timeout: 60000 }, async (t) => {
  const { page, srv } = t;
  const act = srv.world.ml.activity.find((a) => a.type === 'movie' && a.status === 'downloading');
  const MB = 1024 * 1024; // the label's MB/s are binary (as in 43-tv-pending)
  act.download_speed = Math.round(7.4 * MB);
  await bootPhone(t);
  await openTab(page, 'Search');
  const cards = await page.waitFor(() => {
    const c = [...document.querySelectorAll('.catcard')].filter((e) => e.checkVisibility()).map((e) => e.querySelector('.catcard__title')?.textContent.trim());
    return c.length >= 3 && c;
  }, { what: 'chart cards', timeout: 10000 });
  // one card per ranker, named by it; then the genres, then the critics', whose cards say their source
  assert.deepEqual(cards.slice(0, 3), ['IMDb Top 250', 'Letterboxd Top 250', 'Metacritic Top 250'], 'the Top 250 cards: ' + JSON.stringify(cards));
  const labels = await page.eval(() => [...document.querySelectorAll('.screen.srch .group__label')].filter((e) => e.checkVisibility()).map((e) => e.textContent.trim()));
  assert.deepEqual(labels, ['Charts', 'Best rated by genre', 'Critics & awards'], 'the rows');
  const subOf = (title) => page.eval((t) => [...document.querySelectorAll('.catcard')].find((e) => e.querySelector('.catcard__title')?.textContent.trim() === t)?.querySelector('.catcard__sub')?.textContent.trim(), title);
  assert.match(await subOf('Letterboxd Top 250'), /^Movies & shows\b/, 'the Letterboxd card says its kinds');
  assert.match(await subOf('Best Picture Winners'), /^Oscars\b/, 'a critics\' & awards\' card says its source');
  const r = await (await fetch(srv.urls.ml + '/api/charts/imdb-top', { headers: srv.mlAuth() })).json();
  const want = r.sections[0].results.map((i) => [i.rank, i.title]);
  await tapIn(page, '.catcard', /^IMDb Top 250/);
  await topHas(page, '.chart__grid .tile');
  const got = await page.waitFor((n) => {
    const top = [...document.querySelectorAll('.route')].filter((e) => e.checkVisibility()).at(-1);
    const tiles = [...top.querySelectorAll('.chart__grid .tile[role="button"]')];
    return tiles.length >= n && tiles.map((e) => [Number(e.querySelector('.badge--rank')?.textContent.trim()), e.getAttribute('aria-label')]);
  }, { what: 'chart tiles', timeout: 10000 }, Math.min(12, want.length));
  const head = await page.eval(() => [...document.querySelectorAll('.route')].filter((e) => e.checkVisibility()).at(-1).querySelector('.pagehead__title')?.textContent.trim());
  assert.equal(head, 'IMDb Top 250', 'chart page title');
  const n = got.length;
  assert.deepEqual(got.map((x) => x[0]), want.slice(0, n).map((x) => x[0]), 'rank badges in server order');
  assert.deepEqual(got.map((x) => x[1].split(',')[0]), want.slice(0, n).map((x) => x[1]), 'titles in server order');

  // the switch: one list at a time, ranked on its own, the filter kept and counted for the list shown
  const list = () => page.eval(() => {
    const top = [...document.querySelectorAll('.route')].filter((e) => e.checkVisibility()).at(-1);
    return {
      tabs: [...top.querySelectorAll('[role="tablist"] [role="tab"]')].map((e) => (e.getAttribute('aria-selected') === 'true' ? '✓ ' : '') + e.textContent.trim()),
      sub: top.querySelector('.pagehead__sub')?.textContent.trim(),
      tiles: [...top.querySelectorAll('.chart__grid .tile[role="button"]')].map((e) => Number(e.querySelector('.badge--rank')?.textContent.trim()) + ' ' + e.getAttribute('aria-label').split(',')[0])
    };
  });
  const shows = r.sections[1].results;
  const here = (l) => l.filter((x) => x.added);
  assert(shows.length > 3 && here(shows).length > 0 && here(shows).length < shows.length, 'the seed: some of its shows are in the library');
  assert.deepEqual((await list()).tabs, ['✓ Movies', 'Shows']);
  await tapIn(page, '[role="tab"]', /^Shows$/);
  await page.waitFor((t) => [...document.querySelectorAll('.route')].filter((e) => e.checkVisibility()).at(-1).querySelector('.chart__grid .tile[role="button"]')?.getAttribute('aria-label').startsWith(t), { what: 'the shows', timeout: 5000 }, shows[0].title);
  let l = await list();
  assert.deepEqual([l.tabs, l.sub], [['Movies', '✓ Shows'], `Shows · ${here(shows).length} in your library`]);
  assert.deepEqual(l.tiles, shows.map((x) => x.rank + ' ' + x.title), 'its shows alone, by their own ranks');
  await tapIn(page, '.chart__filter', /^All titles$/);
  const choices = await page.waitFor(() => {
    const m = document.querySelector('.ctx__menu');
    return m && m.getAnimations().every((a) => a.playState !== 'running') && [...m.querySelectorAll('[role="menuitemradio"]')].map((e) => (e.getAttribute('aria-checked') === 'true' ? '✓ ' : '') + e.textContent.trim());
  }, { what: 'the filter’s menu', timeout: 5000 });
  assert.deepEqual(choices, ['✓ All titles', 'Not in library', 'In library']);
  await page.tapSel('.ctx__menu [role="menuitemradio"]:last-of-type');
  await page.waitFor((n) => [...document.querySelectorAll('.route')].filter((e) => e.checkVisibility()).at(-1).querySelectorAll('.chart__grid .tile[role="button"]').length === n, { what: 'the shows in the library', timeout: 5000 }, here(shows).length);
  assert.deepEqual((await list()).tiles, here(shows).map((x) => x.rank + ' ' + x.title));
  await tapIn(page, '[role="tab"]', /^Movies$/);
  await page.waitFor((t) => [...document.querySelectorAll('.route')].filter((e) => e.checkVisibility()).at(-1).querySelector('.chart__grid .tile[role="button"]')?.getAttribute('aria-label').startsWith(t), { what: 'the movies in the library', timeout: 5000 }, here(r.sections[0].results)[0].title);
  l = await list();
  assert.deepEqual(l.tiles, here(r.sections[0].results).map((x) => x.rank + ' ' + x.title), 'the filter holds across the switch');
  assert.equal(l.sub, `Movies · ${here(r.sections[0].results).length} in your library`);

  // the tab bar hides on a pushed page: Back (the nav bar's button) returns to Search
  await tapIn(page, '.iconbtn', /^Back/);
  await page.waitFor(() => document.querySelector('.tabbarhost:not([hidden])') && [...document.querySelectorAll('.catcard')].some((e) => e.checkVisibility()), { what: 'back on Search with the tab bar', timeout: 8000 });

  // a chronological list: the page's eyebrow says who publishes it, its tiles carry no rank
  await topHas(page, '.catcard');
  await tapIn(page, '.catcard', /^Best Picture Winners/);
  await topHas(page, '.chart__grid .tile');
  const oscars = await page.waitFor(() => {
    const top = [...document.querySelectorAll('.route')].filter((e) => e.checkVisibility()).at(-1);
    const tiles = [...top.querySelectorAll('.chart__grid .tile[role="button"]')];
    return tiles.length > 0 && {
      eyebrow: top.querySelector('.pagehead__eyebrow')?.textContent.trim(),
      title: top.querySelector('.pagehead__title')?.textContent.trim(),
      ranked: tiles.filter((e) => e.querySelector('.badge--rank')).length
    };
  }, { what: 'Best Picture Winners tiles', timeout: 10000 });
  assert.deepEqual(oscars, { eyebrow: 'Oscars', title: 'Best Picture Winners', ranked: 0 }, 'the Oscars list');
  await tapIn(page, '.iconbtn', /^Back/);
  await page.waitFor(() => document.querySelector('.tabbarhost:not([hidden])') && [...document.querySelectorAll('.catcard')].some((e) => e.checkVisibility()), { what: 'back on Search again', timeout: 8000 });

  // PendingDetail: the downloading movie (43 %, 7.4 MB/s) from the Movies grid
  await openTab(page, 'Movies');
  await page.waitFor(() => document.querySelectorAll('.screen.lib .lib__grid .tile[role="button"]').length >= 12, { what: 'grid', timeout: 10000 });
  await tapIn(page, '.lib__grid .tile[role="button"]', new RegExp('^' + act.title + ', downloading$'));
  const pk = await topHas(page, '.btn__pct');
  assert(/^pending-/.test(pk), 'PendingDetail route: ' + pk);
  const stat = () => page.eval(() => {
    const top = [...document.querySelectorAll('.route')].filter((e) => e.checkVisibility()).at(-1);
    return { title: top.querySelector('.detail__title')?.textContent.trim(), pct: top.querySelector('.btn__pct')?.textContent.trim(), rate: top.querySelector('.btn__rate')?.textContent.trim() };
  });
  let s = await stat();
  assert.equal(s.title, act.title);
  assert.equal(s.pct, '43%');
  assert.equal(s.rate, '7.4 MB/s');
  act.progress = 0.58;
  act.download_speed = Math.round(9.5 * MB);
  await page.waitFor(() => [...document.querySelectorAll('.route')].filter((e) => e.checkVisibility()).at(-1).querySelector('.btn__pct')?.textContent.trim() === '58%', { what: '58% after a poll', timeout: 10000 });
  s = await stat();
  assert.equal(s.rate, '9.5 MB/s', 'speed follows the feed');
});

test('phone activity cadence: an idle feed (nothing moving) polls ≤ 1× in 12 s; a moving download polls every ~4 s', { app: 'phone', fast: false, timeout: 60000 }, async (t) => {
  const { page, srv } = t;
  const ml = srv.world.ml;
  // idle: every grab queued or stalled at speed 0
  const saved = ml.activity.map((a) => ({ ...a }));
  for (const a of ml.activity) a.download_speed = 0;
  await bootPhone(t);
  await page.waitFor(() => document.querySelectorAll('.tabbar .tabbar__item').length === 4, { what: 'tab bar', timeout: 10000 });
  await until(() => srv.requests({ origin: 'ml', path: '/api/activity' }).length >= 1, 'first activity poll', 8000);
  const t0 = Date.now();
  const n0 = srv.requests({ origin: 'ml', path: '/api/activity' }).length;
  const idleCount = () => srv.requests({ origin: 'ml', path: '/api/activity' }).length - n0;
  await holds(() => idleCount() <= 1, 12000, `idle feed: at most one poll in 12 s (30 s cadence), got ${idleCount()}`);
  const idle = idleCount();
  t.log(`idle: ${idle} polls in ${Date.now() - t0} ms`);

  // moving: speed back on, a fresh start (reload) — the boot poll sees a live speed, so the 4 s cadence runs
  ml.activity.splice(0, ml.activity.length, ...saved);
  await page.reload();
  await page.waitFor(() => document.querySelectorAll('.tabbar .tabbar__item').length === 4, { what: 'tab bar after reload', timeout: 10000 });
  const n1 = srv.requests({ origin: 'ml', path: '/api/activity' }).length;
  await until(() => srv.requests({ origin: 'ml', path: '/api/activity' }).length > n1, 'the boot poll after reload', 8000);
  const n2 = srv.requests({ origin: 'ml', path: '/api/activity' }).length;
  const n2t = Date.now();
  const movingCount = () => srv.requests({ origin: 'ml', path: '/api/activity' }).length - n2;
  await until(() => movingCount() >= 2, 'two polls of a moving download (4 s cadence)', 12000);
  // …and no faster than ~4 s for the rest of the 12 s window
  await holds(() => movingCount() <= 4, 12000 - (Date.now() - n2t), 'moving download: at most 4 polls in 12 s');
  const moving = movingCount();
  t.log(`moving: ${moving} polls in 12 s`);
  assert(moving >= 2 && moving <= 4, `moving download: ~4 s cadence (2–4 polls in 12 s), got ${moving}`);
});
