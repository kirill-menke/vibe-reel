/* Desktop web client: what opens over a page — the header's Accounts and
 * Notifications popovers, the library's sort menu and genre list, a tile's
 * context menu (right-click) and the player (a fixture trailer; a Jellyfin
 * movie's start up to its first segment).
 * Each opens from a real mouse click, shows its content from the fake world,
 * closes with Esc, and leaves the page (route, address) as it was — or does
 * what its control says (a sort re-queries Jellyfin, Settings navigates).
 * UI-agnostic: roles + aria-labels (dialog, menu/menuitem, radio, the
 * player's role="application"), routes, requests. */
import { test, assert } from '../lib/runner.mjs';
import { movie, ep, userData, setPlayed, TICKS } from '../lib/world.mjs';
import { until } from '../lib/player.mjs';
import { bootWeb, waitRoute, webState, clickOn, webKey, dialogUp, dialogGone, menuItems } from '../lib/web.mjs';

const ACCOUNT_BTN = 'button[aria-label^="Account"]';
const BELL_BTN = 'button[aria-label^="Notifications"]';
/* anything that is not a read: a context menu, a popover or Esc must not change state */
const writes = (srv) => srv.log.filter((e) => e.method !== 'GET' && e.method !== 'HEAD' && e.method !== 'OPTIONS');

test('web popovers: the avatar opens Accounts (alice, Settings, Sign out, the server host); Esc closes it; its Settings row opens /settings', { app: 'web', fast: true }, async (t) => {
  const { page, srv } = t;
  await bootWeb(t);
  await waitRoute(page, 'home', { h1: 'Northern Line' });
  await clickOn(page, ACCOUNT_BTN, /alice/, { scope: 'doc' });
  await dialogUp(page, 'Accounts');
  const text = await page.eval(() => [...document.querySelectorAll('[role="dialog"]')].find((d) => d.checkVisibility()).innerText.replace(/\s+/g, ' '));
  for (const s of ['alice', 'Settings', 'Sign out']) assert(text.includes(s), `Accounts lists ${s}: ${text}`);
  const label = await page.eval(() => [...document.querySelectorAll('[role="dialog"]')].find((d) => d.checkVisibility()).querySelector('.group__label')?.textContent.trim());
  assert.equal(label, 'In this browser · ' + new URL(srv.urls.web).host, 'the popover names the server host (Settings has no Server row)');
  assert.equal((await webState(page)).route, 'home', 'the page stays under the popover');

  await webKey(page, 'Escape');
  await dialogGone(page, 'Accounts');
  assert.equal((await webState(page)).path, '/', 'Esc only closed the popover');

  await clickOn(page, ACCOUNT_BTN, /alice/, { scope: 'doc' });
  await dialogUp(page, 'Accounts');
  await clickOn(page, 'button, a, [role="button"]', /^Settings$/, { scope: 'dialog' });
  await waitRoute(page, 'settings', { h1: 'Settings', path: '/settings' });
  await dialogGone(page, 'Accounts');
  assert.deepEqual(writes(srv).map((e) => e.method + ' ' + e.path), [], 'nothing written');
});

test('web popovers: the avatar\'s My library row opens /my-library', { app: 'web' }, async (t) => {
  const { page, srv } = t;
  await bootWeb(t);
  await waitRoute(page, 'home', { h1: 'Northern Line' });
  await clickOn(page, ACCOUNT_BTN, /alice/, { scope: 'doc' });
  await dialogUp(page, 'Accounts');
  await clickOn(page, 'button, a, [role="button"]', /^My library/, { scope: 'dialog' });
  await waitRoute(page, 'mylibrary', { h1: 'My library', path: '/my-library' });
  await dialogGone(page, 'Accounts');
  assert.deepEqual(writes(srv).map((e) => e.method + ' ' + e.path), [], 'nothing written');
});

test('web popovers: the bell opens Notifications with the world\'s new seasons; Esc closes it', { app: 'web' }, async (t) => {
  const { page, srv } = t;
  const news = srv.world.ml.news;
  assert(news.length >= 2, 'the seed has news');
  await bootWeb(t);
  await waitRoute(page, 'home', { h1: 'Northern Line' });
  // the bell counts them once the news feed answered
  await page.waitFor(() => /new/.test(document.querySelector('button[aria-label^="Notifications"]')?.getAttribute('aria-label') || ''), { what: 'the bell counts unseen news', timeout: 10000 });
  await clickOn(page, BELL_BTN, /Notifications/, { scope: 'doc' });
  await dialogUp(page, 'Notifications');
  const text = await page.eval(() => [...document.querySelectorAll('[role="dialog"]')].find((d) => d.checkVisibility()).innerText.replace(/\s+/g, ' '));
  for (const n of news) assert(text.includes(n.title), `Notifications lists ${n.title}: ${text}`);
  await webKey(page, 'Escape');
  await dialogGone(page, 'Notifications');
  // opening marked everything seen
  await page.waitFor(() => document.querySelector('button[aria-label^="Notifications"]')?.getAttribute('aria-label') === 'Notifications', { what: 'the bell without a count', timeout: 5000 });
  assert.equal((await webState(page)).route, 'home');
});

test('web sort & filter: the sort control opens a menu under it and a click on Title re-queries Jellyfin by SortName at once; the Genre control opens its list under it, where each click filters the grid at once', { app: 'web' }, async (t) => {
  const { page, srv } = t;
  const BAR = '[role="toolbar"][aria-label="Sort and filter"] button';
  await bootWeb(t, { path: '/movies' });
  await waitRoute(page, 'movies', { h1: 'Movies' });
  await page.waitFor((css) => document.querySelector(css + '[aria-haspopup="menu"][aria-expanded="false"]'), { what: 'the sort control, a menu button', timeout: 8000 }, BAR);
  await clickOn(page, BAR, /Recently added/);
  const m = await page.waitFor((css) => {
    const m = [...document.querySelectorAll('[role="menu"]')].find((x) => x.checkVisibility());
    const b = [...document.querySelectorAll(css)].find((x) => x.checkVisibility() && x.getAttribute('aria-haspopup') === 'menu');
    if (!m || !b || m.getAnimations().some((a) => a.playState === 'running')) return null;
    const mr = m.getBoundingClientRect();
    const br = b.getBoundingClientRect();
    return {
      name: m.getAttribute('aria-label'),
      items: [...m.querySelectorAll('[role="menuitemradio"]')].map((x) => [x.textContent.trim(), x.getAttribute('aria-checked')]),
      focus: document.activeElement?.textContent.trim(),
      expanded: b.getAttribute('aria-expanded'),
      dx: Math.round(mr.left - br.left),
      dy: Math.round(mr.top - br.bottom)
    };
  }, { what: 'the sort menu', timeout: 5000 }, BAR);
  t.log(JSON.stringify(m));
  assert.equal(m.name, 'Sort by');
  assert.deepEqual(m.items, [['Recently added', 'true'], ['Title', 'false'], ['Release date', 'false'], ['Rating', 'false'], ['Recently watched', 'false'], ['Runtime', 'false'], ['Newest first', 'true'], ['Oldest first', 'false']]);
  assert.equal(m.focus, 'Recently added', 'focus is on the first item');
  assert.equal(m.expanded, 'true', 'the control says its menu is open');
  assert(m.dx === 0 && m.dy >= 0 && m.dy <= 12, `the menu hangs under the control: ${m.dx}, ${m.dy}`);
  assert(!(await page.eval(() => [...document.querySelectorAll('[role="dialog"]')].some((d) => d.checkVisibility()))), 'no dialog');
  const before = srv.log.length;
  await clickOn(page, '[role="menuitemradio"]', /^Title$/, { scope: 'doc' });
  const q = await until(() => srv.log.slice(before).find((e) => e.origin === 'jf' && e.path === '/Items' && /IncludeItemTypes=Movie/.test(e.search) && /SortBy=SortName(&|$)/.test(e.search)), 'a /Items query sorted by SortName', 5000);
  assert(q, 'the grid re-queried /Items with SortBy=SortName');
  await page.waitFor((css) => {
    const b = [...document.querySelectorAll(css)].find((x) => x.checkVisibility() && x.getAttribute('aria-haspopup') === 'menu');
    return !document.querySelector('[role="menu"]') && b && /^Title/.test(b.textContent.trim()) && b.getAttribute('aria-expanded') === 'false' && document.activeElement === b;
  }, { what: 'the menu gone, the control reads Title, is collapsed and has focus again', timeout: 5000 }, BAR);
  assert.equal((await webState(page)).route, 'movies', 'still the Movies grid');

  // Genre: a list under the control, focus on "All"; nothing to apply
  const GENRE = BAR + '[aria-haspopup="dialog"]';
  const count = () => page.eval(() => document.querySelectorAll('.route[data-route="movies"] .lib__grid > .tile').length);
  const all = await count();
  await clickOn(page, GENRE, /^Genre/);
  await dialogUp(page, 'Genres');
  await page.waitFor(() => document.activeElement?.matches('[role="dialog"] button[aria-pressed="true"]') && document.activeElement.textContent.trim() === 'All', { what: 'focus on All, the picked one', timeout: 5000 });
  const at = await page.eval((css) => {
    const d = [...document.querySelectorAll('[role="dialog"]')].find((x) => x.checkVisibility()).getBoundingClientRect();
    const b = [...document.querySelectorAll(css)].find((x) => x.checkVisibility()).getBoundingClientRect();
    return { below: Math.round(d.top - b.bottom), edge: Math.min(Math.abs(Math.round(d.left - b.left)), Math.abs(Math.round(d.right - b.right))), in: d.left >= 0 && d.right <= innerWidth && d.bottom <= innerHeight };
  }, GENRE);
  assert(at.below >= 0 && at.below <= 12 && at.edge <= 1 && at.in, `the list hangs under the control: ${JSON.stringify(at)}`);
  const asked = () => srv.log.filter((e) => e.origin === 'jf' && e.path === '/Items' && /[?&]Genres=/.test(e.search)).map((e) => decodeURIComponent(/[?&]Genres=([^&]*)/.exec(e.search)[1])).at(-1);
  await clickOn(page, 'button[aria-pressed]', /^Drama$/, { scope: 'dialog' });
  assert.equal(await until(() => asked(), 'a query by genre', 5000), 'Drama', 'one click filters the grid');
  await page.waitFor((css) => [...document.querySelectorAll(css)].some((x) => x.checkVisibility() && x.textContent.trim() === 'Drama'), { what: 'the control reads Drama', timeout: 5000 }, GENRE);
  await clickOn(page, 'button[aria-pressed]', /^Comedy$/, { scope: 'dialog' }); // the list stayed up
  assert.equal(await until(() => (asked() === 'Drama' ? null : asked()), 'the second query', 5000), 'Drama|Comedy', 'a second click adds its genre');
  await clickOn(page, 'button[aria-pressed]', /^All$/, { scope: 'dialog' });
  await page.waitFor((n) => document.querySelectorAll('.route[data-route="movies"] .lib__grid:not(.lib__dim) > .tile').length === n, { what: 'All brings every movie back', timeout: 5000 }, all);
  await webKey(page, 'Escape');
  await dialogGone(page, 'Genres');
  assert.equal(await page.eval((css) => document.activeElement?.matches(css), GENRE), true, 'Esc gives the control its focus back');
});

test('web context menu: a right-click on a tile opens its menu (Open, Mark as watched …); Esc closes it without a write', { app: 'web', fast: true }, async (t) => {
  const { page, srv } = t;
  const m = movie(srv.world, 0);
  await bootWeb(t, { path: '/movies' });
  await waitRoute(page, 'movies', { h1: 'Movies' });
  await clickOn(page, '[role="button"], [role="link"], button, a', new RegExp('^' + m.Name), { button: 'right' });
  const items = await page.waitFor(() => {
    const m = [...document.querySelectorAll('[role="menu"]')].find((x) => x.checkVisibility());
    return m && [...m.querySelectorAll('[role="menuitem"]')].length && true;
  }, { what: 'a context menu', timeout: 5000 }).then(() => menuItems(page));
  t.log(JSON.stringify(items));
  assert(items.some((x) => /^Open/.test(x)), 'an Open item: ' + JSON.stringify(items));
  assert(items.some((x) => /watched/i.test(x)), 'a watched toggle: ' + JSON.stringify(items));
  assert.equal((await webState(page)).route, 'movies', 'the right-click did not open the title');
  await webKey(page, 'Escape');
  await page.waitFor(() => ![...document.querySelectorAll('[role="menu"]')].some((x) => x.checkVisibility()), { what: 'the menu closed', timeout: 5000 });
  const st = await webState(page);
  assert.equal(st.route, 'movies', 'still the grid');
  assert.equal(st.path, '/movies');
  assert.deepEqual(writes(srv).map((e) => e.method + ' ' + e.path), [], 'nothing written');
});

test('web Home hero: its ⋯ opens the menu of the title it resumes; Remove from Continue Watching makes the next title the hero, Undo brings the first back', { app: 'web' }, async (t) => {
  const { page, srv } = t;
  await bootWeb(t);
  await waitRoute(page, 'home', { h1: 'Northern Line', path: '/' });
  const menuUp = () => page.waitFor(() => {
    const m = [...document.querySelectorAll('[role="menu"]')].find((x) => x.checkVisibility());
    return m && [...m.querySelectorAll('[role="menuitem"]')].length && true;
  }, { what: 'a context menu', timeout: 5000 });
  /* the Continue Watching tiles on show, and what has focus */
  const home = () => page.eval(() => ({
    tiles: [...document.querySelectorAll('[data-route="home"] section[aria-label="Continue Watching"] [aria-label^="Play "]')].filter((e) => e.checkVisibility()).map((e) => e.getAttribute('aria-label')),
    focus: document.activeElement?.getAttribute('aria-label') || document.activeElement?.tagName
  }));

  await clickOn(page, 'button', /^More actions for Northern Line$/);
  await menuUp();
  assert.deepEqual(await menuItems(page), ['Play from beginning', 'Mark as watched', 'Remove from Continue Watching'], 'the menu its tile had, without Go to show: Details is beside the ⋯');
  assert.equal(await page.eval(() => document.querySelector('[aria-label="More actions for Northern Line"]').getAttribute('aria-expanded')), 'true', 'the ⋯ says its menu is open');

  // Esc: closed, focus back on the ⋯
  await webKey(page, 'Escape');
  await page.waitFor(() => ![...document.querySelectorAll('[role="menu"]')].some((x) => x.checkVisibility()), { what: 'the menu closed', timeout: 5000 });
  assert.equal((await home()).focus, 'More actions for Northern Line', 'focus returns to the ⋯');

  // from the keyboard: Enter on the ⋯, End → Remove
  await webKey(page, 'Enter');
  await menuUp();
  await webKey(page, 'End');
  await webKey(page, 'Enter');
  await waitRoute(page, 'home', { h1: 'Northern Harbor', path: '/' });
  const after = await page.waitFor(() => {
    const tiles = [...document.querySelectorAll('[data-route="home"] section[aria-label="Continue Watching"] [aria-label^="Play "]')].filter((e) => e.checkVisibility()).map((e) => e.getAttribute('aria-label'));
    const focus = document.activeElement?.getAttribute('aria-label');
    return tiles.length === 3 && focus === 'More actions for Northern Harbor' && { tiles, focus };
  }, { what: 'the rail without the new hero\'s title, focus on the new hero\'s ⋯', timeout: 5000 });
  assert.deepEqual(after.tiles, ['Play Paper Harbor', 'Play Paper Kingdom', 'Play Electric Orchard'], 'the rail shows what is left after the hero');

  await clickOn(page, 'button', /^Undo$/, { scope: 'doc' });
  await waitRoute(page, 'home', { h1: 'Northern Line', path: '/' });
  await page.waitFor(() => [...document.querySelectorAll('[data-route="home"] section[aria-label="Continue Watching"] [aria-label^="Play "]')].filter((e) => e.checkVisibility()).length === 4, { what: 'the rail as before', timeout: 5000 });
  assert.deepEqual((await home()).tiles, ['Play Northern Harbor', 'Play Paper Harbor', 'Play Paper Kingdom', 'Play Electric Orchard'], 'as before the removal');
  assert.deepEqual(writes(srv).map((e) => e.method + ' ' + e.path), [], 'nothing written to the server');
});

test('web Home hero: with nothing in progress it is the next episode of the show watched last (Play, ⋯), that episode is not in the rail, and Play starts it', { app: 'web', timeout: 60000 }, async (t) => {
  const { page, srv } = t;
  const w = srv.world;
  // everything half-watched is finished: Northern Line's S1E3 a minute ago, so its S1E4 leads Next Up
  setPlayed(w, 'alice', movie(w, 2), true, { agoMs: 3 * 3600_000 });
  setPlayed(w, 'alice', movie(w, 5), true, { agoMs: 27 * 3600_000 });
  setPlayed(w, 'alice', ep(w, 'Northern Line', 1, 3));
  const next = ep(w, 'Northern Line', 1, 4);
  await bootWeb(t);
  await waitRoute(page, 'home', { h1: 'Northern Line', path: '/' });
  const hero = await page.waitFor(() => {
    const h = [...document.querySelectorAll('[data-route="home"] section[aria-label="Featured"]')].find((e) => e.checkVisibility());
    const tiles = [...document.querySelectorAll('[data-route="home"] section[aria-label="Continue Watching"] [aria-label^="Play "]')].filter((e) => e.checkVisibility()).map((e) => e.getAttribute('aria-label'));
    const buttons = [...(h?.querySelectorAll('button') || [])].map((b) => b.getAttribute('aria-label') || b.textContent.trim());
    return h && tiles.length === 2 && buttons.length === 3 && { text: h.textContent.replace(/\s+/g, ' ').trim(), tiles, buttons, bar: !!h.querySelector('[role="progressbar"]') };
  }, { what: 'the hero with its ⋯ and the rail', timeout: 5000 });
  t.log(JSON.stringify(hero));
  assert.match(hero.text, /^Next episode ?Northern Line/, 'the hero says it is the next episode of the show');
  assert(hero.text.includes(next.Name), 'it names the episode: ' + next.Name);
  assert.match(hero.text, /S1 · E4 · \d+ min/, 'which one and how long');
  assert.equal(hero.bar, false, 'nothing was started: no progress bar');
  assert.deepEqual(hero.buttons, ['Play', 'Details', 'More actions for Northern Line']);
  assert.deepEqual(hero.tiles, ['Play Paper Kingdom', 'Play Electric Orchard'], 'the rail holds the other shows\' next episodes only');

  await clickOn(page, 'button', /^More actions for Northern Line$/);
  await page.waitFor(() => [...document.querySelectorAll('[role="menu"]')].some((x) => x.checkVisibility() && x.querySelector('[role="menuitem"]')), { what: 'a context menu', timeout: 5000 });
  assert.deepEqual(await menuItems(page), ['Play from beginning', 'Mark as watched', 'Remove from Continue Watching'], 'the menu its tile had, without Go to show: Details is beside the ⋯');
  await webKey(page, 'Escape');
  await page.waitFor(() => ![...document.querySelectorAll('[role="menu"]')].some((x) => x.checkVisibility()), { what: 'the menu closed', timeout: 5000 });

  // the fake has no transcoder: hold the segments, the player stays on its loading card
  const hold = srv.fault({ origin: 'jf', path: /^\/videos\/[^/]+\/hls1\//i }, { hang: true });
  await clickOn(page, '[data-route="home"] section[aria-label="Featured"] button', /^Play$/);
  await page.waitFor(() => document.querySelector('[role="application"][aria-label="Video player"]')?.checkVisibility(), { what: 'the player', timeout: 8000 });
  await until(() => srv.requests({ origin: 'jf', method: 'POST', path: '/Items/' + next.Id + '/PlaybackInfo' })[0], 'PlaybackInfo for S1E4', 8000);
  await webKey(page, 'Escape');
  await page.waitFor(() => !document.querySelector('[role="application"][aria-label="Video player"]')?.checkVisibility(), { what: 'the player closed', timeout: 8000 });
  hold.remove();

  // Details is the hero's way to the show
  await clickOn(page, '[data-route="home"] section[aria-label="Featured"] button', /^Details$/);
  await waitRoute(page, 'detail', { h1: 'Northern Line', path: '/show/' + next.SeriesId });
});

test('web Home hero: an episode finished a moment ago puts its show\'s next episode ahead of titles left half-watched earlier; the rail follows in the order they were watched', { app: 'web' }, async (t) => {
  const { page, srv } = t;
  const w = srv.world;
  // Northern Line's S1E3 finished just now; Northern Harbor (2 h) and Paper Harbor (26 h) stay in progress
  setPlayed(w, 'alice', ep(w, 'Northern Line', 1, 3), true, { agoMs: 5 * 60_000 });
  await bootWeb(t);
  await waitRoute(page, 'home', { h1: 'Northern Line', path: '/' });
  const hero = await page.waitFor(() => {
    const h = [...document.querySelectorAll('[data-route="home"] section[aria-label="Featured"]')].find((e) => e.checkVisibility());
    const tiles = [...document.querySelectorAll('[data-route="home"] section[aria-label="Continue Watching"] [aria-label^="Play "]')].filter((e) => e.checkVisibility()).map((e) => e.getAttribute('aria-label'));
    const buttons = [...(h?.querySelectorAll('button') || [])].map((b) => b.getAttribute('aria-label') || b.textContent.trim());
    return h && tiles.length === 4 && buttons.length === 3 && { text: h.textContent.replace(/\s+/g, ' ').trim(), tiles, buttons };
  }, { what: 'the hero with its ⋯ and the rail', timeout: 5000 });
  t.log(JSON.stringify(hero));
  assert.match(hero.text, /^Next episode ?Northern Line/, 'the show watched last is the hero, with its next episode');
  assert.match(hero.text, /S1 · E4 · \d+ min/, 'which one and how long');
  assert.deepEqual(hero.buttons, ['Play', 'Details', 'More actions for Northern Line']);
  assert.deepEqual(hero.tiles, ['Play Northern Harbor', 'Play Paper Harbor', 'Play Paper Kingdom', 'Play Electric Orchard'], 'the others newest first, titles in progress and next episodes mixed');
  const played = srv.requests({ origin: 'jf', path: '/Items' }).filter((e) => e.path === '/Items' && /Filters=IsPlayed/.test(e.search));
  assert(played.length && played.every((e) => e.status === 200 && /SortBy=DatePlayed/.test(e.search)), 'the played episodes, newest first, answered: ' + JSON.stringify(played.map((e) => [e.status, e.search])));
});

test('web Home: a next episode sits in Continue Watching without a progress bar; its menu removes it from Continue Watching, Ctrl+Z brings it back', { app: 'web' }, async (t) => {
  const { page, srv } = t;
  await bootWeb(t);
  await waitRoute(page, 'home', { h1: 'Northern Line', path: '/' });
  /* the Continue Watching tiles on show: name, caption, whether a progress bar is drawn */
  const rail = () => page.eval(() =>
    [...document.querySelectorAll('[data-route="home"] section[aria-label="Continue Watching"] [aria-label^="Play "]')].filter((e) => e.checkVisibility()).map((e) => ({
      name: e.getAttribute('aria-label'),
      sub: e.querySelector('.tile__sub')?.textContent.trim(),
      subCut: (() => {
        const s = e.querySelector('.tile__sub');
        return !s || s.scrollWidth > s.clientWidth || s.getBoundingClientRect().right > e.getBoundingClientRect().right + 0.5;
      })(),
      bar: !!e.querySelector('[role="progressbar"], .tile__progress')
    })));
  const names = async () => (await rail()).map((x) => x.name);
  await page.waitFor(() => document.querySelectorAll('[data-route="home"] section[aria-label="Continue Watching"] [aria-label^="Play "]').length === 4, { what: 'the rail with the next episodes', timeout: 5000 });
  const before = await rail();
  t.log(JSON.stringify(before));
  assert.deepEqual(before.map((x) => x.name), ['Play Northern Harbor', 'Play Paper Harbor', 'Play Paper Kingdom', 'Play Electric Orchard']);
  assert.deepEqual(before.map((x) => x.bar), [true, true, false, false], 'a next episode has no progress bar');
  assert.match(before[2].sub, /^S2 · E1 · \d+ min$/, 'a next episode says which one and how long, not how much is left');
  assert.match(before[0].sub, /^1 h \d+ min left$/, 'a film says how much is left in the hero\'s long form');
  assert.deepEqual(before.map((x) => x.subCut), [false, false, false, false], 'every caption shows whole inside its tile');
  assert.equal(await page.eval(() => [...document.querySelectorAll('[data-route="home"] h2')].some((h) => h.textContent.trim() === 'Next Up')), false, 'no Next Up rail');

  await clickOn(page, '[role="button"]', /^Play Paper Kingdom$/, { button: 'right' });
  await page.waitFor(() => {
    const m = [...document.querySelectorAll('[role="menu"]')].find((x) => x.checkVisibility());
    return m && [...m.querySelectorAll('[role="menuitem"]')].length && true;
  }, { what: 'a context menu', timeout: 5000 });
  assert.deepEqual(await menuItems(page), ['Play from beginning', 'Go to show', 'Mark as watched', 'Remove from Continue Watching'], 'the rail\'s menu, in the rail\'s words');

  // from the keyboard: End → Remove
  await webKey(page, 'End');
  await webKey(page, 'Enter');
  await page.waitFor(() => [...document.querySelectorAll('[data-route="home"] section[aria-label="Continue Watching"] [aria-label^="Play "]')].filter((e) => e.checkVisibility()).length === 3, { what: 'the rail without it', timeout: 5000 });
  assert.deepEqual(await names(), ['Play Northern Harbor', 'Play Paper Harbor', 'Play Electric Orchard'], 'only that episode left the rail');
  assert.equal(await page.eval(() => [...document.querySelectorAll('[role="status"], .toast')].some((e) => e.checkVisibility() && /Removed from Continue Watching/.test(e.textContent))), true, 'the toast names the rail');
  assert((await webState(page)).h1s.includes('Northern Line'), 'the hero stays');

  // Undo from the keyboard
  await webKey(page, 'z', { ctrl: true });
  await page.waitFor(() => [...document.querySelectorAll('[data-route="home"] section[aria-label="Continue Watching"] [aria-label^="Play "]')].filter((e) => e.checkVisibility()).length === 4, { what: 'the rail as before', timeout: 5000 });
  assert.deepEqual(await names(), ['Play Northern Harbor', 'Play Paper Harbor', 'Play Paper Kingdom', 'Play Electric Orchard'], 'Undo puts it back in its place');
  assert.deepEqual(writes(srv).map((e) => e.method + ' ' + e.path), [], 'nothing written to the server');
});

test('web trailer: Trailer on a movie plays the fixture through MSE in the player (titled "… · Trailer"); Esc closes it back onto the page; nothing reaches Jellyfin\'s play reports', { app: 'web', timeout: 60000 }, async (t) => {
  const { page, srv } = t;
  const w = srv.world;
  assert(srv.media.trailer, 'fixture trailer HLS (ffmpeg): ' + (srv.media.error || 'missing'));
  const m = w.list('Movie').find((x) => (x.RemoteTrailers || []).length);
  const ytid = /v=([\w-]{11})/.exec(m.RemoteTrailers[0].Url)[1];
  w.ml.trailers.set(ytid, {});
  await bootWeb(t, { path: '/movie/' + m.Id });
  await waitRoute(page, 'detail', { h1: m.Name });
  await clickOn(page, 'button, a, [role="button"]', /^Trailer$/);
  await page.waitFor(() => {
    const p = document.querySelector('[role="application"][aria-label="Video player"]');
    const v = p?.querySelector('video');
    return p?.checkVisibility() && v && v.currentTime > 1 && !v.paused;
  }, { what: 'the trailer playing past 0:01', timeout: 20000 });
  const st = await webState(page);
  assert.equal(st.modal, 'player', 'the player is up');
  assert.match(await page.eval(() => document.querySelector('[role="application"] video').src), /^blob:/, 'a MediaSource');
  await page.waitFor((n) => document.title === n + ' · Trailer · VibeReel', { what: 'the tab names the trailer', timeout: 4000 }, m.Name);
  assert(w.ml.trailerFiles.length > 0, 'the fixture trailer was fetched');

  await webKey(page, 'Escape');
  await page.waitFor(() => !document.querySelector('[role="application"][aria-label="Video player"]')?.checkVisibility(), { what: 'the player closed', timeout: 8000 });
  const back = await waitRoute(page, 'detail', { h1: m.Name, path: '/movie/' + m.Id });
  assert.equal(back.modal, null, 'nothing over the page');
  await page.waitFor((n) => document.title === n + ' · VibeReel', { what: 'the tab names the page again', timeout: 4000 }, m.Name);
  assert.equal(srv.requests({ origin: 'jf', path: /^\/Sessions\/Playing/ }).length, 0, 'a trailer reports nothing to Jellyfin');
  assert.equal(await page.eval(() => document.querySelector('[role="application"] video').paused), true, 'the video stopped');
});

test('web play: Play on a movie asks PlaybackInfo with the web profile (MediaSourceId, no MKV DirectPlay) as "VibeReel Web", feeds main.m3u8 through MSE; Esc stops the job and reports Stopped', { app: 'web', timeout: 60000 }, async (t) => {
  const { page, srv } = t;
  const w = srv.world;
  const m = movie(w, 5);
  await bootWeb(t, { path: '/movie/' + m.Id });
  await waitRoute(page, 'detail', { h1: m.Name });
  // the fake has no transcoder: its segments would 404 — hold them, the player stays on its loading card
  const hold = srv.fault({ origin: 'jf', path: /^\/videos\/[^/]+\/hls1\//i }, { hang: true });
  const s0 = w.sessions.length;
  const from = userData(w, 'alice', m).PlaybackPositionTicks;
  assert(from > 30 * TICKS, 'movie 5 is in progress');
  await clickOn(page, 'button, a, [role="button"]', /^(Play|Resume)$/);
  await page.waitFor(() => document.querySelector('[role="application"][aria-label="Video player"]')?.checkVisibility(), { what: 'the player', timeout: 8000 });

  const pi = await until(() => srv.requests({ origin: 'jf', method: 'POST', path: '/Items/' + m.Id + '/PlaybackInfo' })[0], 'PlaybackInfo', 8000);
  assert.equal(pi.auth.Client, 'VibeReel Web', 'as the web client');
  const b = srv.events.filter((e) => e.kind === 'playbackinfo' && e.itemId === m.Id).at(-1).body;
  assert.equal(b.MediaSourceId, m.MediaSources[0].Id, 'MediaSourceId sent');
  assert(!(b.DeviceProfile.DirectPlayProfiles || []).some((p) => /mkv|matroska/.test(p.Container || '')), 'the web profile does not DirectPlay MKV');
  /* jfhls.js reads the master once, as text, for its variant's codec string;
   * what it feeds is the media playlist, main.m3u8 — never a master the
   * browser could hop variants on (each hop restarts the server's job) */
  const m3u = await until(() => srv.requests({ origin: 'jf', path: new RegExp('^/videos/' + m.Id + '/main\\.m3u8$', 'i') })[0], 'main.m3u8', 8000);
  const sess = new URLSearchParams(m3u.search).get('PlaySessionId');
  assert(sess && w.playSessions.has(sess), 'main.m3u8 carries the PlaybackInfo session');
  assert.equal(new URLSearchParams(m3u.search).get('MediaSourceId'), m.MediaSources[0].Id, "the TranscodingUrl's query (MediaSourceId) kept");
  await until(() => hold.hits > 0, 'a segment request', 8000);
  assert.match(srv.log.find((e) => e.fault)?.path || '', /\/hls1\/main\//, 'segments come from the main playlist');
  assert(srv.requests({ origin: 'jf' }).filter((e) => /master\.m3u8$/i.test(e.path)).length <= 1, 'the master is read at most once (codecs)');
  assert.match(await page.eval(() => document.querySelector('[role="application"] video')?.src || ''), /^blob:/, 'the <video> plays a MediaSource, never a playlist URL');
  await page.waitFor((n) => document.title === n + ' · VibeReel' && history.state?.player === true, { what: 'the player\'s own history entry, titled after the movie', timeout: 4000 }, m.Name);

  await webKey(page, 'Escape');
  await page.waitFor(() => !document.querySelector('[role="application"][aria-label="Video player"]')?.checkVisibility(), { what: 'the player closed', timeout: 8000 });
  const stop = await until(() => w.sessions.slice(s0).find((x) => x.kind === 'stopped'), 'Stopped report', 8000);
  assert.equal(stop.body.PlaySessionId, sess, 'Stopped for that session');
  assert(Math.abs(stop.body.PositionTicks - from) < TICKS, 'closed before the first frame: where it was resumed from, so the place is kept: ' + stop.body.PositionTicks);
  await until(() => srv.requests({ origin: 'jf', method: 'DELETE', path: '/Videos/ActiveEncodings' }).length, 'the HLS job stopped (DELETE /Videos/ActiveEncodings)', 8000);
  hold.remove();
  const back = await waitRoute(page, 'detail', { h1: m.Name, path: '/movie/' + m.Id });
  assert.equal(back.modal, null, 'back on the page');
});
