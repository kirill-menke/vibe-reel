/* Phone: a running show whose every episode is watched says above its title
 * when the next one airs (phone/src/screens/SeriesDetail.svelte: a clock badge
 * "Next episode airs <date>" in the eyebrow, Sonarr's air_date from
 * /api/metadata/tv/<tvdb>). The eyebrow's line is held from the first paint
 * for a running show the viewer has watched to the end, so the title and the
 * gold button do not move when the date arrives; with an episode left to
 * watch there is no line and the title sits at the top of the head, as on an
 * ended show.
 * The seed has no unaired episode: the case is set up in the world (the fake
 * dates episode i of season index k at now − (400 − 100k − 7i) days).
 * UI-agnostic: the badge's text, the button's text and position, requests. */
import { test, assert } from '../lib/runner.mjs';
import { series, setPlayed } from '../lib/world.mjs';
import { until } from '../lib/player.mjs';
import { bootPhone, openTab, tapIn, topHas } from '../lib/phone.mjs';

const MON = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
/* '2026-12-03' → '3 Dec 2026' */
const pretty = (ymd) => +ymd.slice(8) + ' ' + MON[+ymd.slice(5, 7) - 1] + ' ' + ymd.slice(0, 4);

const metaRequests = (srv, tvdb) => srv.requests({ origin: 'ml' }).filter((e) => e.path === '/api/metadata/tv/' + tvdb);

/* The Hollow Signal as a running show whose next episode airs in the future
 * → { show, tvdb, airs, eps }. Default: S5E1 in 7 days, nothing aired since
 * the library's last episode. `gap`: season 4 runs to E15 in 5 days, and its
 * E7–E14 aired without a file. */
function running(w, { gap = false } = {}) {
  const show = series(w, 'The Hollow Signal');
  show.Status = 'Continuing';
  const seasons = w.ml.lookup('tv', show.ProviderIds.Tvdb).seasons;
  if (gap) seasons[3] = 15;
  else seasons[4] = 1;
  const eps = show.childIds.flatMap((id) => w.items.get(id).childIds).map((id) => w.items.get(id));
  return { show, tvdb: show.ProviderIds.Tvdb, airs: w.ml.date(w.now + (gap ? 5 : 7) * 86_400_000), eps };
}
/* the show's page from the Shows tab, its gold button up and the push settled */
async function open(t, show) {
  await bootPhone(t);
  await openTab(t.page, 'Shows');
  await tapIn(t.page, '.lib__grid .tile[role="button"]', new RegExp('^' + show.Name));
  await t.page.waitFor((name) => {
    const top = [...document.querySelectorAll('.route')].filter((e) => e.checkVisibility()).at(-1);
    return top?.querySelector('.detail__title')?.textContent.trim() === name && /S\d+ · E\d+/.test(top.querySelector('.btn--primary')?.textContent || '');
  }, { what: 'the show page with its button', timeout: 10000 }, show.Name);
  await topHas(t.page, '.btn--primary');
}
/* the top page's head → { eyebrow: the line's text or null without a line, slot, title, button, buttonTop, vh, scrollTop } */
const head = (page) => page.eval(() => {
  const top = [...document.querySelectorAll('.route')].filter((e) => e.checkVisibility()).at(-1);
  const eb = top.querySelector('.detail__head > .detail__eyebrow');
  const h1 = top.querySelector('.detail__title');
  const btn = top.querySelector('.btn--primary');
  const r = eb?.getBoundingClientRect();
  return {
    eyebrow: eb ? eb.textContent.replace(/\s+/g, ' ').trim() : null,
    slot: r ? { top: r.top, bottom: r.bottom, height: r.height } : null,
    title: h1.getBoundingClientRect().top,
    button: btn.textContent.replace(/\s+/g, ' ').trim(),
    buttonTop: btn.getBoundingClientRect().top,
    vh: innerHeight,
    scrollTop: top.querySelector('.screen').scrollTop
  };
});

test('phone airing: with every episode of a running show watched, a badge above the title says when the next one airs, and nothing moves when it arrives', { app: 'phone', timeout: 60000 }, async (t) => {
  const { page, srv } = t;
  const w = srv.world;
  const { show, tvdb, airs, eps } = running(w);
  for (const e of eps) setPlayed(w, 'alice', e);
  // the date's answer comes late: the page is up and settled before it
  srv.fault({ origin: 'ml', path: '/api/metadata/tv/' + tvdb }, { delay: 3000 }, 1);

  await open(t, show);
  const before = await head(page);
  t.log('before: ' + JSON.stringify(before));
  assert.equal(before.eyebrow, '', 'the line is there and empty until the date is known');
  assert.equal(before.button, 'Play again S1 · E1', 'a rewatch is named as one');

  const line = 'Next episode airs ' + pretty(airs);
  await page.waitFor((line) => {
    const top = [...document.querySelectorAll('.route')].filter((e) => e.checkVisibility()).at(-1);
    return top?.querySelector('.detail__head > .detail__eyebrow .badge')?.textContent.replace(/\s+/g, ' ').trim() === line;
  }, { what: '"' + line + '" above the title', timeout: 10000 }, line);
  const after = await head(page);
  t.log('after: ' + JSON.stringify(after));
  assert.equal(after.buttonTop, before.buttonTop, 'the gold button did not move when the date arrived');
  assert.equal(after.title, before.title, 'nor did the title');
  assert(after.slot.bottom <= after.title && after.slot.top > 0 && after.buttonTop < after.vh && after.scrollTop === 0, 'above the title, on the first screen: ' + JSON.stringify(after));
  assert.equal(metaRequests(srv, tvdb).length, 1, 'one metadata request');
});

test('phone airing: with one episode left to watch there is no line above the title and the button plays that episode', { app: 'phone', timeout: 60000 }, async (t) => {
  const { page, srv } = t;
  const w = srv.world;
  const { show, tvdb, eps } = running(w);
  for (const e of eps.slice(0, -1)) setPlayed(w, 'alice', e);

  await open(t, show);
  await until(() => metaRequests(srv, tvdb)[0], 'the metadata request', 8000);
  await page.holds(() => {
    const top = [...document.querySelectorAll('.route')].filter((e) => e.checkVisibility()).at(-1);
    return !/Next episode airs/.test(top.querySelector('.detail__head').textContent);
  }, { ms: 1200, what: 'no air date above the title while an episode waits' });
  const v = await head(page);
  assert.equal(v.eyebrow, null, 'no line held above the title');
  assert.equal(v.button, 'Play S4 · E' + eps.at(-1).IndexNumber, 'the button plays the episode that is left');
});

test('phone airing: while an episode that aired has not arrived, the line stays empty although a later one has a date', { app: 'phone', timeout: 60000 }, async (t) => {
  const { page, srv } = t;
  const w = srv.world;
  const { show, tvdb, airs, eps } = running(w, { gap: true });
  for (const e of eps) setPlayed(w, 'alice', e);

  await open(t, show);
  await until(() => metaRequests(srv, tvdb)[0], 'the metadata request', 8000);
  // the answer is in: season 4's list ends with the row of the episode still to air
  await tapIn(page, '[role="tab"]', /^Season 4$/);
  const line = 'Airs ' + pretty(airs);
  const unaired = (line) => {
    const top = [...document.querySelectorAll('.route')].filter((e) => e.checkVisibility()).at(-1);
    const row = [...top.querySelectorAll('.episode')].find((e) => e.querySelector('.episode__status')?.textContent.trim() === line);
    return row ? { role: row.getAttribute('role'), disabled: row.hasAttribute('aria-disabled'), tabStop: row.tabIndex >= 0 } : null;
  };
  await page.waitFor(unaired, { what: 'the row of the unaired episode', timeout: 10000 }, line);
  assert.deepEqual(await page.eval(unaired, line), { role: null, disabled: false, tabStop: false }, 'the row only informs: it is announced as text, not as a button that is switched off');
  const v = await head(page);
  assert.equal(v.eyebrow, '', 'no date above the title: E7–E14 aired and are what this viewer waits for');
});

test('phone airing: an ended show has no line above its title and asks for no episode metadata', { app: 'phone', timeout: 60000 }, async (t) => {
  const { page, srv } = t;
  const w = srv.world;
  const show = series(w, 'The Hollow Signal');
  assert.equal(show.Status, 'Ended', 'the seed’s show is ended');
  w.ml.lookup('tv', show.ProviderIds.Tvdb).seasons[3] = 15; // Sonarr would know a future episode

  await open(t, show);
  await until(() => srv.requests({ origin: 'jf', path: '/Items/' + show.Id + '/Similar' })[0], 'the page’s last request', 8000);
  const v = await head(page);
  assert.equal(v.eyebrow, null, 'no eyebrow line');
  assert.deepEqual(metaRequests(srv, show.ProviderIds.Tvdb).map((e) => e.path), [], 'no metadata request');
});
