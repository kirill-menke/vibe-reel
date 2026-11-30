/* Phone Library (phone/src/screens/Library.svelte, sheets/Filter.svelte):
 * the Movies / Shows grids page through /Items without MediaSources (CLAUDE.md:
 * phone tiles never request it), the Genres sheet (the Genre chip) lists
 * /Genres only, counts with Limit=0 queries that carry the Unwatched chip,
 * applies only on "Show N", and a swipe down on its grabber dismisses it
 * without applying the draft; the sort chip's menu applies a sort on the tap
 * and lists the two directions of the current sort under a break; the chip row
 * fades over the gutter at its edges. */
import { test, assert } from '../lib/runner.mjs';
import { bootPhone, openTab } from '../lib/phone.mjs';
import { sleep } from '../lib/page.mjs';

const PAGE = 126;
const PENDING_LABEL = /, (downloading|queued|importing|paused|problem|failed)$/;

/* the grid's /Items queries for one type (Limit > 0), parsed */
const gridQueries = (srv, type) =>
  srv.requests({ origin: 'jf', method: 'GET', path: '/Items' })
    .filter((e) => e.path === '/Items')
    .map((e) => Object.fromEntries(new URLSearchParams(e.search)))
    .filter((q) => q.IncludeItemTypes === type && q.StartIndex != null); // not freshness' Limit=1 markers
const countQueries = (srv, type) =>
  srv.requests({ origin: 'jf', method: 'GET', path: '/Items' })
    .filter((e) => e.path === '/Items')
    .map((e) => Object.fromEntries(new URLSearchParams(e.search)))
    .filter((q) => q.IncludeItemTypes === type && q.Limit === '0');

const bySortName = (a, b) => (a.SortName < b.SortName ? -1 : a.SortName > b.SortName ? 1 : 0);
function expected(w, type, { genre = '', unwatched = false, uid } = {}) {
  let l = w.list(type);
  if (genre) l = l.filter((m) => (m.Genres || []).includes(genre));
  if (unwatched) l = l.filter((m) => !w.userData.get(uid + ':' + m.Id)?.Played);
  const key = type === 'Series' ? 'DateLastContentAdded' : 'DateCreated';
  l = l.slice().sort((a, b) => ((a[key] || a.DateCreated) < (b[key] || b.DateCreated) ? 1 : (a[key] || a.DateCreated) > (b[key] || b.DateCreated) ? -1 : bySortName(a, b)));
  return l.map((m) => m.Name);
}

/* the visible grid: item tile labels (pending tiles apart), its dim state, the count line */
const grid = (page) => page.eval((src) => {
  const re = new RegExp(src);
  const s = [...document.querySelectorAll('.screen.lib')].find((x) => x.checkVisibility());
  if (!s) return null;
  const tiles = [...s.querySelectorAll('.lib__grid .tile[role="button"]')].map((e) => e.getAttribute('aria-label'));
  return { items: tiles.filter((l) => !re.test(l)), pending: tiles.filter((l) => re.test(l)), dim: !!s.querySelector('.lib__grid.lib__dim'), count: s.querySelector('.lib__countrow .count')?.textContent.trim() || '' };
}, PENDING_LABEL.source);

/* scroll the visible library scroller to its end until the grid has n item tiles */
async function scrollUntil(page, n, what) {
  const t0 = Date.now();
  for (;;) {
    const g = await grid(page);
    if (g && g.items.length >= n) return g;
    if (Date.now() - t0 > 15000) throw new Error(`${what}: ${g?.items.length} of ${n} tiles after 15 s`);
    await page.eval(() => {
      const s = [...document.querySelectorAll('.screen.lib')].find((x) => x.checkVisibility());
      s.scrollTop = s.scrollHeight;
      return true;
    });
    await sleep(150);
  }
}

const sheetSel = '.sheethost .sheet';
const sheetUp = (page, title) => page.waitFor((title) => {
  const s = document.querySelector('.sheethost .sheet');
  return s && s.querySelector('.sheet__title')?.textContent === title && s.getAnimations().every((a) => a.playState !== 'running');
}, { what: title + ' sheet settled' }, title);
const sheetGone = (page) => page.waitFor(() => !document.querySelector('.sheethost .sheet'), { what: 'sheet dismissed' });

/* tap the first button inside css whose text matches re */
async function tapText(page, css, re) {
  const p = await page.waitFor((css, src) => {
    const el = [...document.querySelectorAll(css)].find((b) => b.checkVisibility() && new RegExp(src).test(b.textContent.trim()));
    if (!el) return null;
    el.scrollIntoView({ block: 'center' });
    const b = el.getBoundingClientRect();
    return b.width ? { x: b.left + b.width / 2, y: b.top + b.height / 2 } : null;
  }, { what: 'button ' + re }, css, re.source);
  await page.tap(p.x, p.y);
}

const showBtn = (page) => page.eval(() => document.querySelector('.sheethost .sheet__foot .btn')?.textContent.trim());

test('phone library: Movies grid pages to all 140 without MediaSources; Genres lists /Genres, counts with Limit=0, applies a genre; swipe-down discards', { app: 'phone', timeout: 90000 }, async (t) => {
  const { page, srv } = t;
  const w = srv.world;
  await bootPhone(t);
  const uid = await page.eval(() => localStorage.getItem('reel.userId'));
  await openTab(t.page, 'Movies');
  const all = expected(w, 'Movie');
  assert.equal(all.length, 140, 'seed has 140 movies');

  await page.waitFor(() => document.querySelectorAll('.screen.lib .lib__grid .tile[role="button"]').length >= 12, { what: 'first grid slice', timeout: 10000 });
  let q = gridQueries(srv, 'Movie');
  assert.equal(q.length, 1, 'one page so far');
  assert.equal(q[0].StartIndex, '0');
  assert.equal(q[0].Limit, String(PAGE));
  assert.equal(q[0].SortBy, 'DateCreated,SortName');
  assert(!/MediaSources/.test(q[0].Fields || ''), 'phone grid never asks for MediaSources: ' + q[0].Fields);
  assert(/ProviderIds/.test(q[0].Fields), 'ProviderIds for the activity merge');

  // scroll down: the sentinel pages in the rest
  const full = await scrollUntil(page, 140, 'paging');
  q = gridQueries(srv, 'Movie');
  assert.deepEqual(q.map((x) => [x.StartIndex, x.Limit]), [['0', String(PAGE)], [String(PAGE), String(PAGE)]], 'two pages');
  assert(q.every((x) => !/MediaSources/.test(x.Fields || '')), 'no page asks for MediaSources');
  assert.deepEqual(full.items, all, 'grid = all movies in DateCreated order');
  assert.equal(full.pending.length, 1, 'the downloading movie leads as a pending tile');
  assert.equal(full.count, '140 movies · 1 downloading');
  await sleep(500);
  assert.equal(gridQueries(srv, 'Movie').length, 2, 'no third page once everything is loaded');

  // Genres: the genre list is /Genres for Movie; Show N counts with Limit=0
  await page.eval(() => [...document.querySelectorAll('.screen.lib')].find((x) => x.checkVisibility()).scrollTop = 0);
  await tapText(page, '.screen.lib .chips .chip', /^Genre/);
  await sheetUp(page, 'Genres');
  assert.equal(await page.eval(() => document.querySelectorAll('.sheethost .sheet [role="radio"], .sheethost .sheet [role="switch"]').length), 0, 'no sort rows and no Unwatched switch in the sheet');
  assert(await page.eval(() => !!document.querySelector('.sheethost .sheet .sheet__head .closebtn[aria-label="Close"]')), 'the head has the close button');
  const gq = srv.requests({ origin: 'jf', path: '/Genres' }).map((e) => Object.fromEntries(new URLSearchParams(e.search)));
  assert(gq.length >= 1 && gq.every((x) => x.IncludeItemTypes === 'Movie' && x.UserId === uid), 'Genres asked for Movie with the user');
  const want = [...new Set(w.list('Movie').flatMap((m) => m.Genres || []))].sort();
  const chips = await page.waitFor(() => {
    const c = [...document.querySelectorAll('.sheethost .sheet .chips--wrap .chip')].map((b) => b.textContent.trim());
    return c.length > 1 && c;
  }, { what: 'genre chips' });
  assert.deepEqual(chips, ['All', ...want], 'genre chips = All + /Genres');
  await page.waitFor(() => document.querySelector('.sheethost .sheet__foot .btn')?.textContent.trim() === 'Show 140 movies', { what: 'Show 140 movies' });
  let cq = countQueries(srv, 'Movie');
  assert(cq.length >= 1 && !cq.at(-1).Genres && cq.at(-1).EnableImages === 'false' && cq.at(-1).EnableUserData === 'false', 'a bare Limit=0 count');

  const genre = 'Documentary';
  const gexp = expected(w, 'Movie', { genre });
  assert(gexp.length > 0 && gexp.length < 140, `${genre} narrows the list (${gexp.length})`);
  await tapText(page, sheetSel + ' .chips--wrap .chip', new RegExp('^' + genre + '$'));
  await page.waitFor((n) => document.querySelector('.sheethost .sheet__foot .btn')?.textContent.trim() === `Show ${n} movies`, { what: `Show ${gexp.length} movies` }, gexp.length);
  cq = countQueries(srv, 'Movie');
  assert.equal(cq.at(-1).Genres, genre, 'the count asks for the drafted genre');
  assert.equal(gridQueries(srv, 'Movie').length, 2, 'drafting doesn’t re-query the grid');

  await tapText(page, sheetSel + ' .sheet__foot .btn', /^Show \d+ movies$/);
  await sheetGone(page);
  await page.waitFor((names) => {
    const s = [...document.querySelectorAll('.screen.lib')].find((x) => x.checkVisibility());
    if (!s || s.querySelector('.lib__grid.lib__dim')) return false;
    const got = [...s.querySelectorAll('.lib__grid .tile[role="button"]')].map((e) => e.getAttribute('aria-label')).filter((l) => !/, (downloading|queued)$/.test(l));
    return JSON.stringify(got) === JSON.stringify(names);
  }, { what: 'genre grid', timeout: 8000 }, gexp);
  q = gridQueries(srv, 'Movie');
  assert.equal(q.at(-1).Genres, genre, 'grid re-queried with Genres=');
  assert.equal(q.at(-1).StartIndex, '0');
  const gl = await grid(page);
  assert.equal(gl.count, `${gexp.length} movies`, 'count line for the genre');
  assert.equal(await page.eval(() => [...document.querySelectorAll('.screen.lib .chips .chip')].find((c) => c.classList.contains('chip--on'))?.textContent.trim()), genre, 'Genre chip shows the pick');
  const saved = await page.eval(() => JSON.parse(localStorage.getItem('reel.libview') || '{}'));
  assert.equal(saved.movies?.genre, genre, 'reel.libview keeps the genre');

  // reopen, draft a second genre, swipe the grabber down: nothing applied
  await tapText(page, '.screen.lib .chips .chip', new RegExp('^' + genre));
  await sheetUp(page, 'Genres');
  await tapText(page, sheetSel + ' .chips--wrap .chip', /^Drama$/);
  await page.waitFor(() => /Show \d+ movies/.test(document.querySelector('.sheethost .sheet__foot .btn')?.textContent || '') && [...document.querySelectorAll('.sheethost .sheet .chips--wrap .chip')].find((c) => c.textContent.trim() === 'Drama')?.getAttribute('aria-pressed') === 'true', { what: 'Drama drafted' });
  const nq = gridQueries(srv, 'Movie').length;
  const r = await page.eval(() => {
    const b = document.querySelector('.sheethost .sheet .sheet__grab').getBoundingClientRect();
    return { x: b.left + b.width / 2, y: b.top + 12 };
  });
  await page.swipe(r.x, r.y, r.x, r.y + 420, { steps: 10, ms: 220 });
  await sheetGone(page);
  await sleep(400);
  assert.equal(gridQueries(srv, 'Movie').length, nq, 'a swipe-down applies nothing');
  const after = await page.eval(() => JSON.parse(localStorage.getItem('reel.libview') || '{}'));
  assert.equal(after.movies?.genre, genre, 'the drafted genre not saved');
  assert.equal((await grid(page)).count, `${gexp.length} movies`, 'grid unchanged');
});

test('phone library: Shows tab queries Series; Unwatched chip and a genre from the sheet re-query server-side; the sheet counts unwatched shows', { app: 'phone', timeout: 60000 }, async (t) => {
  const { page, srv } = t;
  const w = srv.world;
  await bootPhone(t);
  const uid = await page.eval(() => localStorage.getItem('reel.userId'));
  await openTab(t.page, 'Shows');
  const all = expected(w, 'Series');
  await page.waitFor((n) => {
    const s = [...document.querySelectorAll('.screen.lib')].find((x) => x.checkVisibility());
    return s && [...s.querySelectorAll('.lib__grid .tile[role="button"]')].filter((e) => !/, (downloading|queued)$/.test(e.getAttribute('aria-label'))).length === n;
  }, { what: 'shows grid', timeout: 10000 }, all.length);
  let g = await grid(page);
  assert.deepEqual(g.items, all, 'shows in DateLastContentAdded order');
  let q = gridQueries(srv, 'Series');
  assert.equal(q.length, 1);
  assert.equal(q[0].SortBy, 'DateLastContentAdded,SortName');
  assert(!/MediaSources/.test(q[0].Fields || ''), 'no MediaSources on the shows grid');
  // a show that isn't in Jellyfin yet (queued) leads as a pending tile
  assert(g.pending.length >= 1, 'pending show tile: ' + JSON.stringify(g.pending));

  // Unwatched chip: Filters=IsUnplayed on the next query, the chip turns on
  await tapText(page, '.screen.lib .chips .chip', /^Unwatched$/);
  await page.waitFor(() => [...document.querySelectorAll('.screen.lib .chips .chip')].find((c) => c.textContent.trim() === 'Unwatched')?.getAttribute('aria-pressed') === 'true', { what: 'Unwatched on' });
  await page.waitFor(() => !document.querySelector('.screen.lib .lib__grid.lib__dim'), { what: 'grid settled' });
  q = gridQueries(srv, 'Series');
  assert.equal(q.at(-1).Filters, 'IsUnplayed', 'Filters=IsUnplayed');
  const uexp = expected(w, 'Series', { unwatched: true, uid });
  g = await grid(page);
  assert.deepEqual(g.items, uexp, 'unwatched shows');
  assert(/unwatched show/.test(g.count), 'count says unwatched: ' + g.count);

  // Genre chip opens the Genres sheet; the list is Series genres
  await tapText(page, '.screen.lib .chips .chip', /^(All genres|Genre)/);
  await sheetUp(page, 'Genres');
  const want = [...new Set(w.list('Series').flatMap((m) => m.Genres || []))].sort();
  const chips = await page.waitFor(() => {
    const c = [...document.querySelectorAll('.sheethost .sheet .chips--wrap .chip')].map((b) => b.textContent.trim());
    return c.length > 1 && c;
  }, { what: 'genre chips' });
  assert.deepEqual(chips, ['All', ...want], 'Series genres');
  assert(srv.requests({ origin: 'jf', path: '/Genres' }).some((e) => new URLSearchParams(e.search).get('IncludeItemTypes') === 'Series'), 'Genres for Series');
  // the Unwatched chip is on: the button says so and the count carries it
  const uall = expected(w, 'Series', { unwatched: true, uid });
  await page.waitFor((n) => document.querySelector('.sheethost .sheet__foot .btn')?.textContent.trim() === `Show ${n} unwatched ${n === 1 ? 'show' : 'shows'}`, { what: 'Show N unwatched shows' }, uall.length);
  assert.equal(countQueries(srv, 'Series').at(-1).Filters, 'IsUnplayed', 'the bare count carries the Unwatched chip');
  await tapText(page, sheetSel + ' .chips--wrap .chip', /^Drama$/);
  const dexp = expected(w, 'Series', { genre: 'Drama', unwatched: true, uid });
  await page.waitFor((n) => document.querySelector('.sheethost .sheet__foot .btn')?.textContent.trim() === `Show ${n} unwatched ${n === 1 ? 'show' : 'shows'}`, { what: 'Show N unwatched shows' }, dexp.length);
  const cq = countQueries(srv, 'Series').at(-1);
  assert.equal(cq.Genres, 'Drama');
  assert.equal(cq.Filters, 'IsUnplayed', 'the count carries the Unwatched filter');
  await tapText(page, sheetSel + ' .sheet__foot .btn', /^Show \d+ unwatched shows?$/);
  await sheetGone(page);
  await page.waitFor((names) => {
    const s = [...document.querySelectorAll('.screen.lib')].find((x) => x.checkVisibility());
    if (!s || s.querySelector('.lib__grid.lib__dim')) return false;
    const got = [...s.querySelectorAll('.lib__grid .tile[role="button"]')].map((e) => e.getAttribute('aria-label')).filter((l) => !/, (downloading|queued)$/.test(l));
    return JSON.stringify(got) === JSON.stringify(names);
  }, { what: 'Drama grid', timeout: 8000 }, dexp);
  q = gridQueries(srv, 'Series').at(-1);
  assert.equal(q.Genres, 'Drama');
  assert.equal(q.Filters, 'IsUnplayed');

  // Clear filters resets both
  await tapText(page, '.screen.lib .lib__countrow .lib__clear', /^Clear filters$/);
  await page.waitFor((n) => {
    const s = [...document.querySelectorAll('.screen.lib')].find((x) => x.checkVisibility());
    return s && !s.querySelector('.lib__grid.lib__dim') && [...s.querySelectorAll('.lib__grid .tile[role="button"]')].filter((e) => !/, (downloading|queued)$/.test(e.getAttribute('aria-label'))).length === n;
  }, { what: 'unfiltered shows', timeout: 8000 }, all.length);
  q = gridQueries(srv, 'Series').at(-1);
  assert(!q.Genres && !q.Filters, 'cleared query');
});

/* the open sort menu: { items: [{ text, checked, h }], seps: breaks before which row, below: its gap to the chip } */
const sortMenu = (page) => page.waitFor(() => {
  const m = document.querySelector('.ctx [role="menu"]');
  if (!m || m.getAnimations().some((a) => a.playState === 'running')) return null;
  const chip = [...document.querySelectorAll('.screen.lib .chips .chip--strong')].find((c) => c.checkVisibility());
  return {
    items: [...m.querySelectorAll('[role="menuitemradio"]')].map((b) => ({ text: b.textContent.trim(), checked: b.getAttribute('aria-checked') === 'true', h: b.getBoundingClientRect().height })),
    seps: [...m.querySelectorAll('[role="separator"]')].map((s) => s.nextElementSibling?.textContent.trim()),
    bottom: m.getBoundingClientRect().bottom,
    below: m.getBoundingClientRect().top - chip.getBoundingClientRect().bottom
  };
}, { what: 'the sort menu' });
/* (the chip's "· Z–A" is its own element, set apart by a gap, not a space) */
const chipText = (page) => page.eval(() => [...document.querySelectorAll('.screen.lib .chips .chip--strong')].find((c) => c.checkVisibility()).textContent.replace(/\s+/g, ' ').replace(/ ?· /, ' · ').trim());
const settled = (page, n) => page.waitFor((n) => {
  const s = [...document.querySelectorAll('.screen.lib')].find((x) => x.checkVisibility());
  return !document.querySelector('.ctx') && s && !s.querySelector('.lib__grid.lib__dim') && s.querySelectorAll('.lib__grid .tile[role="button"]').length >= n;
}, { what: 'menu gone, grid settled', timeout: 8000 }, n);

test('phone library: the sort chip opens a menu under it; a tap on a sort applies at once, the two directions of the current sort are rows of their own', { app: 'phone', timeout: 60000 }, async (t) => {
  const { page, srv } = t;
  await bootPhone(t);
  await openTab(t.page, 'Movies');
  await settled(page, 12);
  assert.equal(gridQueries(srv, 'Movie').length, 1, 'one query so far');

  await tapText(page, '.screen.lib .chips .chip', /^Recently added/);
  let m = await sortMenu(page);
  assert.deepEqual(m.items.map((x) => x.text), ['Recently added', 'Title', 'Release date', 'Rating', 'Recently watched', 'Runtime', 'Newest first', 'Oldest first'], 'the sorts of Movies, then the two directions of the current one');
  assert.deepEqual(m.items.map((x) => x.checked), [true, false, false, false, false, false, true, false], 'the current sort and its direction are checked');
  assert.deepEqual(m.seps, ['Newest first'], 'one break, between the sorts and the directions');
  const tabbar = await page.eval(() => document.querySelector('.tabbar')?.getBoundingClientRect().top);
  assert(m.bottom < tabbar, `the menu ends above the tab bar: ${m.bottom} < ${tabbar}`);
  assert(m.items.every((x) => x.h >= 44), 'every row is a 44 pt target: ' + JSON.stringify(m.items.map((x) => x.h)));
  assert(m.below >= 0 && m.below <= 16, 'the menu hangs under the chip: ' + m.below);
  assert(!(await page.eval(() => document.querySelector('.sheethost .sheet'))), 'no sheet');

  // Title: applied on the tap
  await tapText(page, '.ctx [role="menuitemradio"]', /^Title$/);
  await settled(page, 12);
  let q = gridQueries(srv, 'Movie');
  assert.equal(q.length, 2, 'one re-query');
  assert.equal(q.at(-1).SortBy, 'SortName');
  assert.equal(q.at(-1).SortOrder, 'Ascending');
  assert.equal(await chipText(page), 'Title');
  const names = srv.world.list('Movie').slice().sort(bySortName).map((x) => x.Name);
  assert.deepEqual((await grid(page)).items.slice(0, 12), names.slice(0, 12), 'the grid is A–Z');

  // the current sort again changes nothing; its other direction is a row: Z–A
  await tapText(page, '.screen.lib .chips .chip', /^Title/);
  m = await sortMenu(page);
  assert.deepEqual(m.items.filter((x) => x.checked).map((x) => x.text), ['Title', 'A–Z']);
  await tapText(page, '.ctx [role="menuitemradio"]', /^Title$/);
  await settled(page, 12);
  assert.equal(gridQueries(srv, 'Movie').length, 2, 'the checked sort applies nothing');
  assert.equal(await chipText(page), 'Title');
  await tapText(page, '.screen.lib .chips .chip', /^Title/);
  await sortMenu(page);
  await tapText(page, '.ctx [role="menuitemradio"]', /^Z–A$/);
  await settled(page, 12);
  q = gridQueries(srv, 'Movie');
  assert.equal(q.at(-1).SortOrder, 'Descending', 'the direction turned');
  assert.equal(await chipText(page), 'Title · Z–A');
  assert.deepEqual((await grid(page)).items.slice(0, 12), names.slice().reverse().slice(0, 12), 'the grid is Z–A');

  // a tap outside closes the menu and changes nothing; another sort starts in its own direction
  await tapText(page, '.screen.lib .chips .chip', /^Title/);
  m = await sortMenu(page);
  assert.deepEqual(m.items.filter((x) => x.checked).map((x) => x.text), ['Title', 'Z–A']);
  await page.tap(196, 780);
  await settled(page, 12);
  assert.equal(gridQueries(srv, 'Movie').length, q.length, 'a tap outside applies nothing');
  await tapText(page, '.screen.lib .chips .chip', /^Title/);
  await sortMenu(page);
  await tapText(page, '.ctx [role="menuitemradio"]', /^Rating$/);
  await settled(page, 12);
  q = gridQueries(srv, 'Movie');
  assert.equal(q.at(-1).SortBy, 'CommunityRating,SortName');
  assert.equal(q.at(-1).SortOrder, 'Descending,Ascending', 'Rating starts highest first');
  assert.equal(await chipText(page), 'Rating');
  const saved = await page.eval(() => JSON.parse(localStorage.getItem('reel.libview') || '{}'));
  assert.equal(saved.movies?.sort, 'rating');
  assert.equal(saved.movies?.rev, false);
});

test('phone library: the chip row fades over the gutter at both edges; the first chip at rest and the last one at the row\'s end are clear of the fade', { app: 'phone', timeout: 60000 }, async (t) => {
  const { page } = t;
  await bootPhone(t);
  await openTab(t.page, 'Movies');
  await settled(page, 12);
  /* the row's box, its gutter, the stops of its mask and the outer edges of its chips, at rest or scrolled to the end */
  const row = (end) => page.eval((end) => {
    const c = /** @type {HTMLElement} */ ([...document.querySelectorAll('.screen.lib .chips')].find((x) => x.checkVisibility()));
    c.scrollLeft = end ? c.scrollWidth : 0;
    const b = c.getBoundingClientRect();
    const chips = [...c.children].map((x) => x.getBoundingClientRect());
    const cs = getComputedStyle(c);
    return { left: b.left, right: b.right, gutter: parseFloat(cs.paddingLeft), mask: cs.maskImage || cs.webkitMaskImage, scrolls: c.scrollWidth > c.clientWidth, first: chips[0].left, last: chips.at(-1).right };
  }, end);

  const rest = await row(false);
  assert(rest.gutter >= 16, 'the row is padded by the gutter: ' + rest.gutter);
  assert(rest.mask.includes('linear-gradient') && rest.mask.includes(rest.gutter + 'px'), 'the row fades over the gutter: ' + rest.mask);
  assert(rest.scrolls, 'the three chips are wider than the screen');
  assert(rest.first >= rest.left + rest.gutter - 0.5, `at rest the sort chip starts after the fade: ${rest.first}`);
  assert(rest.last > rest.right - rest.gutter, `at rest the Genre chip runs into the fade: ${rest.last}`);

  const end = await row(true);
  assert(end.last <= end.right - end.gutter + 0.5, `at the row's end the Genre chip is clear of the fade: ${end.last} of ${end.right}`);
});
