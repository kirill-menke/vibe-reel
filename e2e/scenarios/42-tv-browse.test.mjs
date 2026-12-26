/* TV Browse categories (Browse.svelte, medialib.js mlCharts/mlChart): with
 * nothing typed, Search shows reel-api's chart index as category cards in its
 * rows — the lead row of Top 250s, then the genres and Critics & awards under
 * their headings, every card a picture, a list's kicker who publishes it; OK
 * on one swaps in an ordinary LookupTile grid with #rank badges (none on a
 * chronological list); a list is windowed (≤ 12 rows laid out, rows above
 * [hidden] + padding-top) and mounted a row per idle period; a Top 250 or a
 * genre shows its movies or its shows, under a switch; Back returns to the
 * card; typing a query drops the open category; a type:id the server repeats
 * appears once (uniqResults). An older reel-api without source/group, whose
 * Top 250s have no picture, still lays out (chartMeta's fallback). */
import { test, assert } from '../lib/runner.mjs';
import { bootTv, waitFocus, focused, steer } from '../lib/tv.mjs';

const COLS = 7, WIN = 12;

async function bootSearch(t) {
  const { page } = t;
  await bootTv(t);
  await waitFocus(page, 'tab-home');
  await page.waitFor(() => document.querySelectorAll('.screen.home .rails .rail').length >= 5, { what: 'Home rails', timeout: 10000 });
  await page.key('Up', { settle: 300 });
  await page.waitFor(() => document.getElementById('search')?.classList.contains('on'), { what: 'Search up' });
  await waitFocus(page, 'q2');
  await page.waitFor(() => document.querySelectorAll('#search .catcard').length >= 3, { what: 'category cards', timeout: 10000 });
}

/* the open chart grid as the DOM shows it */
const chartState = (page) => page.eval(() => {
  const tiles = [...document.querySelectorAll('#search .chart .grid > .tile')];
  const a = document.activeElement;
  return {
    head: document.querySelector('#search .chart .cht')?.textContent.trim() || null,
    kicker: document.querySelector('#search .chart .chk')?.textContent.trim() || null,
    mounted: tiles.length,
    laidOut: tiles.filter((e) => !e.hidden).length,
    hiddenBefore: tiles.findIndex((e) => !e.hidden),
    keys: tiles.map((e) => e.dataset.focus),
    ranks: tiles.map((e) => e.querySelector('.runbadge.rank')?.textContent.trim() || null),
    focus: a === document.body ? '<body>' : a?.dataset?.focus || null,
    focusIdx: tiles.indexOf(a),
    focusHidden: !!a?.hidden,
    inSearch: !!a?.closest?.('#search'),
    pad: parseFloat(document.querySelector('#search .chart .grid')?.style.paddingTop || '0') || 0,
    cardsHidden: document.querySelector('#search .browse')?.hidden ?? null
  };
});

/* what the fake serves for a chart's first list (its movies), in order, first occurrence of each type:id */
const served = (srv, key, list = 0) => {
  const seen = new Set();
  return srv.world.ml.charts[key].sections[list].entries.map((e, i) => ({ k: `lk-${e.type}-${e.id}`, rank: i + 1 })).filter((x) => !seen.has(x.k) && seen.add(x.k));
};
/* in the page: the switch over an open chart — [data-focus, text, on] of each pill */
const pills = (page) => page.eval(() => [...document.querySelectorAll('#search .chkinds .pill')].map((e) => [e.dataset.focus, e.textContent.trim(), e.classList.contains('active')]));

/* in the page: [data-focus, kicker] of every category card inside `css` */
const cardsIn = (css) => [...document.querySelectorAll(css + ' .catcard')].map((e) => [e.dataset.focus, e.querySelector('.cck')?.textContent.trim() ?? null]);
/* in the page: each row heading with the [data-focus, kicker] of the cards under it */
const headedRows = () => [...document.querySelectorAll('#search .browse > .bhead')].map((h) => ({
  head: h.textContent.trim(),
  cards: [...h.nextElementSibling.querySelectorAll('.catcard')].map((e) => [e.dataset.focus, e.querySelector('.cck')?.textContent.trim() ?? null])
}));

/* reel-api's spec violations for a chart index / chart without the fields
 * models.py now requires — what an older reel-api (world.ml.oldCharts) sends */
const OLD_CHARTS = /^fake reel-api response GET \/api\/charts(\/[^ ]+)? → 200: body(\.categories\[\d+\])?\.(source|group) required$/;

test('tv browse: chart index → IMDb\'s Top 250 with rank badges, movies first, its shows under the switch; held ▼ through 250 titles keeps ≤ 12 rows laid out; Back to the card', { fast: false, seed: { bigCharts: true }, timeout: 150000 }, async (t) => {
  const { page, srv } = t;
  await bootSearch(t);

  await t.step('the cards are the categories /api/charts lists, in their rows', async () => {
    assert(srv.requests({ origin: 'ml', path: '/api/charts' }).some((e) => e.path === '/api/charts'), 'GET /api/charts');
    const want = Object.values(srv.world.ml.charts).map((c) => ({ k: 'cat-' + c.key, title: c.title }));
    const got = await page.eval(() => [...document.querySelectorAll('#search .catcard')].map((e) => ({ k: e.dataset.focus, title: e.querySelector('.cct')?.textContent.trim() })));
    assert.deepEqual(got.map((x) => x.k).sort(), want.map((x) => x.k).sort(), 'one card per category');
    for (const w of want) assert.equal(got.find((x) => x.k === w.k).title, w.title, 'card title of ' + w.k);
    // the lead row: one Top 250 per ranker, its name the card's kicker
    assert.deepEqual(await page.eval(cardsIn, '#search .cats.lead'), [['cat-imdb-top', 'IMDb'], ['cat-letterboxd-top', 'Letterboxd'], ['cat-metacritic-top', 'Metacritic']], 'lead row');
    // then one heading per row over its own cards: a list's kicker is its source, a genre has none
    assert.deepEqual(await page.eval(headedRows), [
      { head: 'Best by genre', cards: ['Drama', 'Comedy', 'Thriller'].map((g) => ['cat-genre-' + g, null]) },
      { head: 'Critics & awards', cards: [['cat-oscars-best-picture', 'Oscars']] }
    ], 'headed rows');
    await page.waitFor(() => [...document.querySelectorAll('#search .ccart img')].every((i) => i.complete && i.naturalWidth), { what: 'the lists’ own pictures', timeout: 5000 });
    assert.deepEqual(await page.eval(() => [...document.querySelectorAll('#search .ccart')].map((c) => c.children.length)), want.map(() => 1), 'one picture each, no posters');
  });

  const list = served(srv, 'imdb-top');
  assert.equal(list.length, 250, 'the seed serves 250 titles');

  await t.step('OK on it opens the movies on the first tile, ranks in chart order', async () => {
    await steer(page, 'cat-imdb-top', { settle: 150 });
    await page.key('OK', { settle: 300 });
    await waitFocus(page, list[0].k, 10000);
    assert(srv.requests({ origin: 'ml', path: '/api/charts/imdb-top' }).length >= 1, 'GET /api/charts/imdb-top');
    const st = await chartState(page);
    assert.equal(st.head, 'Top 250');
    assert.equal(st.kicker, 'IMDb · 250 titles', 'who ranks it, and how many');
    assert.deepEqual(await pills(page), [['ck-movie', 'Movies', true], ['ck-tv', 'Shows', false]]);
    assert.equal(st.cardsHidden, true, 'the cards stay mounted, hidden');
    assert(st.mounted >= 4 * COLS && st.mounted < 250, `mounted a few rows first, not all 250 (${st.mounted})`);
    assert.deepEqual(st.keys, list.slice(0, st.mounted).map((x) => x.k), 'chart order');
    assert.deepEqual(st.ranks, list.slice(0, st.mounted).map((x) => '#' + x.rank), '#rank badges');
  });

  await t.step('holding ▼ through all 36 rows: ≤ 12 rows laid out, focus never on <body>', async () => {
    const rows = Math.ceil(250 / COLS);
    let maxLaid = 0, minHidden = Infinity;
    for (let i = 1; i < rows + 2; i++) {
      await page.key('Down', { repeat: true, settle: 30 });
      const st = await chartState(page);
      assert(st.focus !== '<body>' && st.inSearch, `press ${i}: focus inside Search (${st.focus})`);
      assert(!st.focusHidden, `press ${i}: the focused tile is laid out`);
      assert(st.laidOut <= WIN * COLS, `press ${i}: ${st.laidOut} tiles laid out (> ${WIN} rows)`);
      maxLaid = Math.max(maxLaid, st.laidOut);
      if (i > 20) minHidden = Math.min(minHidden, st.hiddenBefore);
    }
    // the press only records where the window should be; idle time steps it there
    await page.waitFor((lead) => {
      const tiles = [...document.querySelectorAll('#search .chart .grid > .tile')];
      const row = Math.floor(tiles.indexOf(document.activeElement) / 7);
      const first = tiles.findIndex((e) => !e.hidden);
      return tiles.length === 250 && first === (row - lead) * 7;
    }, { what: 'window settled 5 rows above the focus, all 250 mounted', timeout: 10000 }, 5);
    const st = await chartState(page);
    t.log(`end: focus #${st.focusIdx + 1}, laid out ${st.laidOut}, first laid-out tile ${st.hiddenBefore}, pad ${st.pad}px, max laid out while held ${maxLaid}`);
    assert.equal(Math.floor(st.focusIdx / COLS), rows - 1, 'focus reached the last row');
    assert(st.hiddenBefore > 0 && minHidden > 0, 'rows above the window are [hidden]');
    assert(st.pad > 0, 'padding-top stands in for the hidden rows');
    assert(st.laidOut <= WIN * COLS);
    assert.deepEqual(st.ranks.slice(-3), ['#248', '#249', '#250'], 'the last ranks');
    const top = await page.eval(() => document.activeElement.getBoundingClientRect().top);
    assert(top > 0 && top < 1080, 'the focused tile is on screen: ' + top);
  });

  await t.step('Back in the chart returns to its card; opened again, the switch over the movies brings its shows', async () => {
    await page.key('Back', { settle: 400 });
    await waitFocus(page, 'cat-imdb-top');
    await page.key('OK', { settle: 300 });
    await waitFocus(page, list[0].k, 10000);
    await page.key('Up', { settle: 200 });
    await page.key('Right', { settle: 100 });
    await page.key('OK', { settle: 300 });
    assert.deepEqual(await pills(page), [['ck-movie', 'Movies', false], ['ck-tv', 'Shows', true]]);
    const shows = await chartState(page);
    const want = served(srv, 'imdb-top', 1);
    assert.deepEqual(shows.keys, want.map((x) => x.k), 'its shows, in chart order');
    assert.equal(shows.kicker, `IMDb · ${want.length} titles`);
    await page.key('Back', { settle: 400 });
    await waitFocus(page, 'cat-imdb-top');
    const st = await chartState(page);
    assert.equal(st.head, null, 'chart closed');
    assert.equal(st.cardsHidden, false, 'cards visible again');
    assert(await page.eval(() => document.getElementById('search')?.classList.contains('on')), 'still in Search');
  });
});

test('tv browse: a genre of 100 movies + 100 shows opens on the first 4 rows of its movies; the switch above them brings the shows; held ▼ to the last and ▲ back up to the switch', { fast: false, seed: { bigCharts: true }, timeout: 150000 }, async (t) => {
  const { page, srv } = t;
  const all = srv.world.ml.charts['imdb-top'].sections[0].entries;
  const movies = all.slice(0, 100);
  // looked up when opened, so in the catalog: a show of the list opens its page
  const shows = all.slice(100, 200).map((e, i) => ({ ...e, type: 'tv', id: String(990001 + i), title: 'Chart Show ' + (i + 1), added: false }));
  for (const e of shows) srv.world.ml.catalog.set('tv:' + e.id, e);
  srv.world.ml.charts['genre-Drama'].sections = [
    { type: 'movie', title: 'Movies', entries: movies },
    { type: 'tv', title: 'Shows', entries: shows }
  ];
  const ROWS = 15; // of 100 titles; the last row holds two
  const keysOf = (entries) => entries.map((e) => `lk-${e.type}-${e.id}`);
  await bootSearch(t);
  await steer(page, 'cat-genre-Drama', { settle: 150 });
  // tiles in the very flush that opens the chart: a whole list at once froze the TV for ~¼ s
  await page.eval(() => {
    const mo = new MutationObserver(() => {
      const n = document.querySelectorAll('#search .chart .grid > .tile').length;
      if (n) mo.disconnect(), (window.__firstFlush = n);
    });
    mo.observe(document.getElementById('search'), { childList: true, subtree: true });
  });
  await page.key('OK', { settle: 0 });
  await waitFocus(page, keysOf(movies)[0], 10000);
  assert.equal(await page.eval(() => window.__firstFlush), 4 * COLS, 'tiles mounted when the chart opens');
  assert.deepEqual(await pills(page), [['ck-movie', 'Movies', true], ['ck-tv', 'Shows', false]]);
  const mounted = (n) => page.waitFor((n) => document.querySelectorAll('#search .chart .grid > .tile').length === n, { what: n + ' tiles mounted', timeout: 10000 }, n);
  await mounted(100);

  const hold = async (key, n) => {
    for (let i = 1; i <= n; i++) {
      await page.key(key, { repeat: true, settle: 30 });
      const st = await chartState(page);
      assert(st.focus !== '<body>' && st.inSearch && !st.focusHidden, `${key} ${i}: focus on a laid-out tile (${st.focus})`);
      assert(st.laidOut <= WIN * COLS, `${key} ${i}: ${st.laidOut} tiles laid out (> ${WIN} rows)`);
    }
    return chartState(page);
  };
  let st = await hold('Down', ROWS - 1);
  assert.deepEqual(st.keys, keysOf(movies), 'the movies, in chart order');
  assert(st.focusIdx >= 98, `focus on the last row (#${st.focusIdx})`);
  st = await hold('Up', ROWS - 1);
  assert(st.focusIdx >= 0 && st.focusIdx < COLS, 'focus on the first row (#' + st.focusIdx + ')');

  // from anywhere on the first row ▲ goes to the switch, not past it to the bar
  for (let i = st.focusIdx; i < COLS - 1; i++) await page.key('Right');
  await page.key('Up', { settle: 200 });
  assert.equal(await focused(page), 'ck-movie');
  await page.key('Right');
  await page.key('OK', { settle: 200 });
  assert.deepEqual(await pills(page), [['ck-movie', 'Movies', false], ['ck-tv', 'Shows', true]]);
  assert.equal(await focused(page), 'ck-tv', 'focus stays on the switch');
  await mounted(100);
  st = await chartState(page);
  assert.deepEqual(st.keys, keysOf(shows), 'the shows, in chart order');
  assert.deepEqual(st.ranks.slice(0, 3), ['#1', '#2', '#3'], 'ranked on their own');
  await page.key('Down', { settle: 200 });
  assert.equal(await focused(page), keysOf(shows)[0], '▼ enters at #1');

  // a show deep in the list: its page, and Back onto it, the shows still up
  st = await hold('Down', 9);
  const deep = st.focus;
  await page.key('OK', { settle: 400 });
  await page.waitFor(() => !document.getElementById('search').classList.contains('on') && document.querySelector('.screen .hero .title'), { what: 'the show’s page', timeout: 10000 });
  await page.key('Back', { settle: 500 });
  await waitFocus(page, deep, 8000);
  assert.equal((await pills(page))[1][2], true, 'still on Shows');
  const top = await page.eval(() => document.activeElement.getBoundingClientRect().top);
  assert(top > 0 && top < 1080, 'the tile is on screen: ' + top);

  // opened again, a genre starts on its movies; ▲ from the switch is the search bar
  await page.key('Back', { settle: 400 });
  await waitFocus(page, 'cat-genre-Drama');
  await page.key('OK', { settle: 300 });
  await waitFocus(page, keysOf(movies)[0], 8000);
  await page.key('Up', { settle: 200 });
  await page.key('Up', { settle: 200 });
  assert.equal(await focused(page), 'q2');
});

test('tv browse: a repeated type:id appears once; a genre without shows has no switch; a chronological list has no #rank badges; typing drops the open category', { fast: false, timeout: 120000 }, async (t) => {
  const { page, srv } = t;
  // the server repeats a title (two IMDb ids resolving to one Radarr movie)
  const top = srv.world.ml.charts['imdb-top'].sections[0].entries;
  top.splice(3, 0, top[0]);
  await bootSearch(t);

  await t.step('Top 250 with a duplicate: first occurrence wins, keys unique', async () => {
    await steer(page, 'cat-imdb-top', { settle: 150 });
    await page.key('OK', { settle: 300 });
    const want = served(srv, 'imdb-top');
    await waitFocus(page, want[0].k, 10000);
    await page.waitFor((n) => document.querySelectorAll('#search .chart .grid > .tile').length >= Math.min(n, 28), { what: 'tiles mounted' }, want.length);
    const st = await chartState(page);
    assert.equal(new Set(st.keys).size, st.keys.length, 'no duplicate data-focus keys');
    assert.deepEqual(st.keys, want.slice(0, st.mounted).map((x) => x.k), 'served order minus the repeat');
    assert.deepEqual(st.ranks.slice(0, 5), ['#1', '#2', '#3', '#5', '#6'], 'the repeat (#4) is dropped, ranks are the server\'s');
    await page.key('Back', { settle: 400 });
    await waitFocus(page, 'cat-imdb-top');
  });

  await t.step('a genre whose shows all fell away: its movies, no switch; Back to its card', async () => {
    const g = srv.world.ml.charts['genre-Drama'];
    g.sections.find((s) => s.type === 'tv').entries = [];
    await steer(page, 'cat-genre-Drama', { settle: 150 });
    await page.key('OK', { settle: 300 });
    await waitFocus(page, served(srv, 'genre-Drama')[0].k, 10000);
    const st = await chartState(page);
    assert.equal(st.head, 'Drama');
    assert.match(st.kicker, /^The best rated on IMDb · \d+ titles$/);
    assert(!(await page.eval(() => document.querySelector('#search .chkinds'))), 'nothing to switch to');
    assert(srv.requests({ origin: 'ml', path: '/api/charts/genre-Drama' }).length >= 1);
    await page.key('Back', { settle: 400 });
    await waitFocus(page, 'cat-genre-Drama');
  });

  await t.step('a chronological list (the Best Picture winners): its source as the kicker, no #rank badges', async () => {
    const want = served(srv, 'oscars-best-picture');
    await steer(page, 'cat-oscars-best-picture', { settle: 150 });
    await page.key('OK', { settle: 300 });
    await waitFocus(page, want[0].k, 10000);
    const st = await chartState(page);
    assert.equal(st.head, 'Best Picture Winners');
    assert.match(st.kicker, /^Oscars · \d+ titles$/);
    assert.deepEqual(st.keys, want.slice(0, st.mounted).map((x) => x.k), 'chart order');
    assert.deepEqual(st.ranks, st.keys.map(() => null), 'no #rank badge on any tile');
    await page.key('Back', { settle: 400 });
    await waitFocus(page, 'cat-oscars-best-picture');
  });

  await t.step('typing a query drops the open category; clearing it shows the cards, not the chart', async () => {
    await steer(page, 'cat-imdb-top', { settle: 150 });
    await page.key('OK', { settle: 300 });
    await page.waitFor(() => document.querySelector('#search .chart'), { what: 'chart open (cached)', timeout: 10000 });
    await steer(page, 'q2', { settle: 120 });
    await page.key('OK', { settle: 200 });
    await page.waitFor(() => document.querySelector('#search .skb'), { what: 'keyboard' });
    await page.chars('harbor');
    await page.waitFor(() => !document.querySelector('#search .chart') && document.querySelectorAll('#search .grid .tile.focus').length > 0, { what: 'results replace the chart', timeout: 10000 });
    await steer(page, 'kb-clear');
    await page.key('OK', { settle: 200 });
    await page.waitFor(() => {
      const b = document.querySelector('#search .browse');
      return b && !b.hidden && !document.querySelector('#search .chart');
    }, { what: 'cards back, no chart', timeout: 8000 });
    // Back: keyboard, then Search
    await page.key('Back', { settle: 300 });
    assert.equal(await focused(page), 'q2');
    await page.key('Back', { settle: 400 });
    assert.equal(await focused(page), 'tab-home');
  });
});

test('tv browse: an older reel-api (no source/group, IMDb\'s lists only) still lays out — IMDb\'s two Top 250s lead, behind their posters, the genres follow under their heading', { fast: false, timeout: 90000, allowViolations: [OLD_CHARTS] }, async (t) => {
  const { page, srv } = t;
  srv.world.ml.oldCharts = true;
  await bootSearch(t);

  await t.step('the lead row is IMDb\'s two Top 250s; only the genres get a heading', async () => {
    assert.deepEqual(await page.eval(cardsIn, '#search .cats.lead'), [['cat-top-movie', 'IMDb'], ['cat-top-tv', 'IMDb']], 'lead row');
    assert.deepEqual(await page.eval(headedRows), [
      { head: 'Best by genre', cards: ['Drama', 'Comedy', 'Thriller'].map((g) => ['cat-genre-' + g, null]) }
    ], 'headed rows');
    // a list the app has no picture of wears its leading posters
    assert.deepEqual(await page.eval(() => [...document.querySelectorAll('#search .catcard')].map((c) => c.classList.contains('pic') ? 'picture' : c.querySelectorAll('.ccart img').length)), [3, 3, 'picture', 'picture', 'picture']);
  });

  await t.step('a Top 250 opens under "IMDb" with its ranks; a genre as the best rated there', async () => {
    const want = served(srv, 'imdb-top');
    await steer(page, 'cat-top-movie', { settle: 150 });
    await page.key('OK', { settle: 300 });
    await waitFocus(page, want[0].k, 10000);
    let st = await chartState(page);
    assert.match(st.kicker, /^IMDb · \d+ titles$/);
    assert.deepEqual(st.ranks.slice(0, 3), ['#1', '#2', '#3']);
    await page.key('Back', { settle: 400 });
    await waitFocus(page, 'cat-top-movie');
    await steer(page, 'cat-genre-Drama', { settle: 150 });
    await page.key('OK', { settle: 300 });
    await page.waitFor(() => document.querySelector('#search .chart'), { what: 'genre chart', timeout: 10000 });
    st = await chartState(page);
    assert.equal(st.head, 'Drama');
    assert.match(st.kicker, /^The best rated on IMDb · \d+ titles$/);
  });
});
