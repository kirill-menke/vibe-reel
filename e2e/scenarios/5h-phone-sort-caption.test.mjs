/* Phone Library: the line under a poster says what the grid is sorted by
 * (phone/src/lib/sortsub.js, used by screens/Library.svelte). Sorted by
 * Runtime a movie tile reads "1 h 32 min", sorted by Rating "1990 · ★ 8.7";
 * the default sort keeps the year. In the Shows grid a partly watched show
 * reads "6 to watch". Every caption fits its line in the three-column grid.
 * UI-agnostic: the sort menu's items, tile labels and captions, the fake's world. */
import { test, assert } from '../lib/runner.mjs';
import { bootPhone, openTab, tapIn } from '../lib/phone.mjs';

const TICKS = 10_000_000;
const N = 9; // three rows of three
const bySortName = (a, b) => (a.SortName < b.SortName ? -1 : a.SortName > b.SortName ? 1 : 0);
const yearOf = (m) => m.ProductionYear || m.PremiereDate.slice(0, 4);
const runtime = (m) => {
  const t = Math.max(1, Math.round(m.RunTimeTicks / TICKS / 60));
  const h = Math.floor(t / 60);
  return h ? h + ' h' + (t % 60 ? ' ' + (t % 60) + ' min' : '') : t + ' min';
};

/* the first n library tiles of the visible grid (pending tiles apart), once it is at rest:
 * { name, sub, text, room, fits }. fits: the caption would still fit its line at the
 * largest Text Size (+24 %) on the narrowest iPhone (375 pt: 18 pt less than this
 * 393 pt page, 6 pt per column) */
const tiles = (page, n) => page.eval((n) => {
  const s = [...document.querySelectorAll('.screen.lib')].find((x) => x.checkVisibility());
  if (!s || s.querySelector('.lib__grid.lib__dim')) return null;
  return [...s.querySelectorAll('.lib__grid .tile[role="button"]')]
    .filter((e) => !/, (downloading|queued|importing|paused|problem|failed)$/.test(e.getAttribute('aria-label')))
    .slice(0, n)
    .map((e) => {
      const c = e.querySelector('.tile__sub');
      const r = document.createRange();
      if (c) r.selectNodeContents(c);
      const text = c ? Math.ceil(r.getBoundingClientRect().width) : 0;
      const room = c ? c.clientWidth : 0;
      return { name: e.getAttribute('aria-label'), sub: c?.textContent.trim() || '', text, room, fits: !!c && c.scrollWidth <= c.clientWidth && text * 1.24 <= room - 6 };
    });
}, n);
const gridIs = (page, names, what) => page.waitFor((names) => {
  const s = [...document.querySelectorAll('.screen.lib')].find((x) => x.checkVisibility());
  if (!s || s.querySelector('.lib__grid.lib__dim')) return false;
  const got = [...s.querySelectorAll('.lib__grid .tile[role="button"]')].map((e) => e.getAttribute('aria-label')).filter((l) => !/, (downloading|queued|importing|paused|problem|failed)$/.test(l)).slice(0, names.length);
  return JSON.stringify(got) === JSON.stringify(names);
}, { what, timeout: 8000 }, names);

/* open the sort chip's menu (the chip reads `chip`) and pick `sort` */
async function sortBy(page, chip, sort) {
  await page.eval(() => ([...document.querySelectorAll('.screen.lib')].find((x) => x.checkVisibility()).scrollTop = 0));
  await tapIn(page, '.screen.lib .chips .chip', new RegExp('^' + chip));
  await page.waitFor(() => {
    const m = document.querySelector('.ctx [role="menu"]');
    return m && m.getAnimations().every((a) => a.playState !== 'running');
  }, { what: 'the sort menu' });
  await tapIn(page, '.ctx [role="menuitemradio"]', new RegExp('^' + sort + '$'), { scope: 'doc' });
  await page.waitFor(() => !document.querySelector('.ctx'), { what: 'menu dismissed' });
}

test('phone sort caption: Movies sorted by Runtime caption each tile with its runtime, by Rating with year and rating; the default sort keeps the year', { app: 'phone', timeout: 60000 }, async (t) => {
  const { page, srv } = t;
  const movies = srv.world.list('Movie');
  await bootPhone(t);
  await openTab(page, 'Movies');

  // the default sort: the year
  const added = movies.slice().sort((a, b) => (a.DateCreated < b.DateCreated ? 1 : a.DateCreated > b.DateCreated ? -1 : bySortName(a, b))).slice(0, N);
  await gridIs(page, added.map((m) => m.Name), 'the grid by date added');
  assert.deepEqual((await tiles(page, N)).map((x) => x.sub), added.map((m) => String(yearOf(m))), 'Recently added: the year');

  // Runtime, shortest first: the runtime instead of the year
  const short = movies.slice().sort((a, b) => a.RunTimeTicks - b.RunTimeTicks || bySortName(a, b)).slice(0, N);
  await sortBy(page, 'Recently added', 'Runtime');
  await gridIs(page, short.map((m) => m.Name), 'the grid by runtime');
  let got = await tiles(page, N);
  t.log(JSON.stringify(got.map((x) => x.sub)));
  assert.deepEqual(got.map((x) => x.sub), short.map(runtime), 'Runtime: each tile says how long the film is');
  assert(got.every((x) => x.fits), 'the runtime fits its line: ' + JSON.stringify(got.filter((x) => !x.fits)));

  // Rating, highest first: year and rating
  const best = movies.slice().sort((a, b) => b.CommunityRating - a.CommunityRating || bySortName(a, b)).slice(0, N);
  await sortBy(page, 'Runtime', 'Rating');
  await gridIs(page, best.map((m) => m.Name), 'the grid by rating');
  got = await tiles(page, N);
  t.log(JSON.stringify(got.map((x) => x.sub)));
  assert.deepEqual(got.map((x) => x.sub), best.map((m) => yearOf(m) + ' · ★ ' + m.CommunityRating.toFixed(1)), 'Rating: each tile says its year and rating');
  assert(got.every((x) => x.fits), 'year and rating fit their line: ' + JSON.stringify(got.filter((x) => !x.fits)));
});

test('phone sort caption: in the Shows grid a partly watched show says how many episodes are left to watch, the others keep the year', { app: 'phone', timeout: 60000 }, async (t) => {
  const { page, srv } = t;
  await bootPhone(t);
  await openTab(page, 'Shows');

  const want = ['Paper Kingdom', 'Electric Orchard', 'The Hollow Signal', 'Velvet Archive', 'Restless Comet'];
  const got = await page.waitFor((names) => {
    const s = [...document.querySelectorAll('.screen.lib')].find((x) => x.checkVisibility());
    if (!s || s.querySelector('.lib__grid.lib__dim')) return null;
    const out = names.map((n) => {
      const e = [...s.querySelectorAll('.lib__grid .tile[role="button"]')].find((x) => x.getAttribute('aria-label') === n);
      const c = e?.querySelector('.tile__sub');
      if (!c) return null;
      const r = document.createRange();
      r.selectNodeContents(c);
      const text = Math.ceil(r.getBoundingClientRect().width);
      return { sub: c.textContent.trim(), bar: !!e.querySelector('.tile__progress'), text, room: c.clientWidth, fits: c.scrollWidth <= c.clientWidth && text * 1.24 <= c.clientWidth - 6 };
    });
    return out.every(Boolean) ? out : null;
  }, { what: 'the Shows grid', timeout: 8000 }, want);
  t.log(JSON.stringify(got));
  const year = (n) => String(yearOf(srv.world.byName('Series', n)));
  // seed: Paper Kingdom 6 of 12 episodes watched, Electric Orchard 4 of 10
  assert.deepEqual(got.map((x) => x.sub), ['6 to watch', '6 to watch', year('The Hollow Signal'), year('Velvet Archive'), year('Restless Comet')]);
  assert.deepEqual(got.map((x) => x.bar), [true, true, false, false, false], 'the count sits under the tiles that draw the progress bar, and only there');
  assert(got.every((x) => x.fits), 'the caption fits its line: ' + JSON.stringify(got.filter((x) => !x.fits)));
});
