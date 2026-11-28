/* Phone Home with nothing in progress: the hero's first slide is the next
 * episode of the show watched last, and that episode is not a Next Up tile.
 * Its tile's menu is a hold on the hero's text, as for a title in progress. */
import { test, assert } from '../lib/runner.mjs';
import { movie, ep, setPlayed } from '../lib/world.mjs';
import { until } from '../lib/player.mjs';
import { bootPhone, tapIn } from '../lib/phone.mjs';

const homeNow = (page) => page.eval(() => {
  const rail = (/** @type {RegExp} */ re) => [...document.querySelectorAll('.rail')]
    .filter((r) => r.checkVisibility() && re.test(r.querySelector('.rail__title')?.textContent.trim() || ''))
    .flatMap((r) => [...r.querySelectorAll('.rail__track [aria-label^="Play "]')].map((e) => e.getAttribute('aria-label')));
  const on = [...document.querySelectorAll('.homehero__body')].find((b) => !b.inert);
  return {
    hero: on ? [...on.querySelectorAll('.hero__eyebrow, .hero__title, .hero__meta, .hero__progress')].map((e) => e.textContent.trim()) : [],
    bar: !!on?.querySelector('[role="progressbar"]'),
    buttons: [...(on?.querySelectorAll('button') || [])].map((b) => b.textContent.trim()),
    slides: [...document.querySelectorAll('.homehero__body')].map((b) => b.querySelector('.hero__eyebrow').textContent.trim() + ': ' + b.querySelector('.hero__title').textContent.trim()),
    cw: rail(/^Continue Watching/),
    nextUp: rail(/^Next Up/)
  };
});
const heroIs = (page, eyebrow, title, what) => page.waitFor((eyebrow, title) => {
  const on = [...document.querySelectorAll('.homehero__body')].find((b) => !b.inert);
  return on?.querySelector('.hero__eyebrow').textContent.trim() === eyebrow && on.querySelector('.hero__title').textContent.trim() === title;
}, { what, timeout: 10000 }, eyebrow, title);
/* a tile leaving or entering the rail takes its transition's time */
const nextUpIs = (page, tiles, what) => page.waitFor((want) => {
  const got = [...document.querySelectorAll('.rail')]
    .filter((r) => r.checkVisibility() && /^Next Up/.test(r.querySelector('.rail__title')?.textContent.trim() || ''))
    .flatMap((r) => [...r.querySelectorAll('.rail__track [aria-label^="Play "]')].map((e) => e.getAttribute('aria-label')));
  return got.join('|') === want;
}, { what, timeout: 5000 }, tiles.join('|'));

test('phone Home hero: with nothing in progress it is the next episode (Play, no bar), not a Next Up tile; a hold opens its menu, Remove makes the following one the hero, Undo brings it back, Play starts it', { app: 'phone', timeout: 60000 }, async (t) => {
  const { page, srv } = t;
  const w = srv.world;
  // everything half-watched is finished: Northern Line's S1E3 a minute ago, so its S1E4 leads Next Up
  setPlayed(w, 'alice', movie(w, 2), true, { agoMs: 3 * 3600_000 });
  setPlayed(w, 'alice', movie(w, 5), true, { agoMs: 27 * 3600_000 });
  setPlayed(w, 'alice', ep(w, 'Northern Line', 1, 3));
  const next = ep(w, 'Northern Line', 1, 4);
  await bootPhone(t);
  await heroIs(page, 'Next episode', 'Northern Line', 'the hero is Northern Line\'s next episode');
  const h = await homeNow(page);
  t.log(JSON.stringify(h));
  assert.equal(h.hero[2], next.Name, 'it names the episode');
  assert.match(h.hero[3], /^S1 · E4 · \d+ min$/, 'which one and how long');
  assert.equal(h.bar, false, 'nothing was started: no progress bar');
  assert.deepEqual(h.buttons, ['Play', 'Details']);
  assert.equal(h.slides.length, 5, 'five slides');
  assert.deepEqual(h.slides.filter((s) => /Northern Line$/.test(s)), ['Next episode: Northern Line'], 'the show is one slide, not a new arrival too');
  assert.deepEqual(h.slides.slice(1).filter((s) => !/^New in your library: /.test(s)), [], 'the others are new arrivals');
  assert.deepEqual(h.cw, [], 'no Continue Watching rail');
  assert.deepEqual(h.nextUp, ['Play Paper Kingdom', 'Play Electric Orchard'], 'Next Up holds the other shows only');

  // a hold on the hero's title: the menu its Next Up tile had
  const p = await page.eval(() => {
    const b = document.querySelector('.homehero__body:not([inert]) .hero__title').getBoundingClientRect();
    return { x: b.left + b.width / 2, y: b.top + b.height / 2 };
  });
  await page.press(p.x, p.y, 750);
  const items = await page.waitFor(() => {
    const m = [...document.querySelectorAll('.ctx [role="menuitem"]')].filter((e) => e.checkVisibility()).map((e) => e.textContent.trim());
    return m.length ? m : null;
  }, { what: 'the hero\'s menu', timeout: 5000 });
  assert.deepEqual(items, ['Play from beginning', 'Mark as watched', 'Remove from Next Up'], 'the tile\'s menu without Go to show: Details is on the hero');
  assert.equal(await page.eval(() => document.querySelector('.ctx').getAttribute('aria-label')), 'Northern Line', 'the menu is the hero title\'s');
  assert.equal(srv.requests({ origin: 'jf' }).filter((e) => /PlaybackInfo/.test(e.path)).length, 0, 'the hold did not start playback');
  await page.waitFor(() => [...document.querySelectorAll('.ctx__menu')].every((m) => m.getAnimations().every((a) => a.playState !== 'running')), { what: 'menu settled', timeout: 5000 });

  await tapIn(page, '.ctx [role="menuitem"]', /^Remove from Next Up$/, { scope: 'doc' });
  await heroIs(page, 'Next episode', 'Paper Kingdom', 'the following show\'s next episode is the hero');
  await nextUpIs(page, ['Play Electric Orchard'], 'its tile has left Next Up');

  await page.waitFor(() => document.querySelector('.toast .toast__action')?.checkVisibility(), { what: 'toast with Undo', timeout: 5000 });
  await page.tapSel('.toast .toast__action');
  await heroIs(page, 'Next episode', 'Northern Line', 'as before the removal');
  await nextUpIs(page, ['Play Paper Kingdom', 'Play Electric Orchard'], 'Next Up as before the removal');
  assert.deepEqual(srv.requests({ origin: 'jf' }).filter((e) => e.method !== 'GET' && /Played|UserData|PlaybackInfo/.test(e.path)).map((e) => e.method + ' ' + e.path), [], 'nothing written to the server');

  // the fake has no transcoder: hold the segments, the player stays on its loading card
  const hold = srv.fault({ origin: 'jf', path: /^\/videos\/[^/]+\/hls1\//i }, { hang: true });
  await page.waitFor(() => ![...document.querySelectorAll('.ctx [role="menuitem"]')].some((e) => e.checkVisibility()), { what: 'the menu gone', timeout: 5000 });
  await tapIn(page, '.homehero__body:not([inert]) button', /^Play$/, { scope: 'doc' });
  await until(() => srv.requests({ origin: 'jf', method: 'POST', path: '/Items/' + next.Id + '/PlaybackInfo' })[0], 'PlaybackInfo for S1E4', 8000);
  await page.waitFor(() => document.querySelector('.vr-pload--show') && document.querySelector('.player')?.checkVisibility(), { what: 'player loading card', timeout: 8000 });
  await page.tapSel('.vr-busytop .iconbtn');
  await page.waitFor(() => !document.querySelector('.player')?.checkVisibility() || !document.querySelector('.vr-pload--show'), { what: 'player closed', timeout: 8000 });
  hold.remove();
});

test('phone Home hero: a new arrival\'s slide still has no menu on a hold', { app: 'phone' }, async (t) => {
  const { page, srv } = t;
  const w = srv.world;
  setPlayed(w, 'alice', movie(w, 2), true, { agoMs: 3 * 3600_000 });
  setPlayed(w, 'alice', movie(w, 5), true, { agoMs: 27 * 3600_000 });
  setPlayed(w, 'alice', ep(w, 'Northern Line', 1, 3));
  await bootPhone(t);
  await heroIs(page, 'Next episode', 'Northern Line', 'the hero is Northern Line\'s next episode');
  // the second slide, as a swipe would show it
  const s = await page.eval(() => {
    const b = document.querySelector('.homehero').getBoundingClientRect();
    return { x: b.right - 40, y: b.top + b.height / 2 };
  });
  await page.swipe(s.x, s.y, s.x - 260, s.y);
  await page.waitFor(() => [...document.querySelectorAll('.homehero__body')].find((b) => !b.inert)?.querySelector('.hero__eyebrow').textContent.trim() === 'New in your library', { what: 'a new arrival\'s slide', timeout: 5000 });
  const p = await page.eval(() => {
    const b = document.querySelector('.homehero__body:not([inert]) .hero__title').getBoundingClientRect();
    return { x: b.left + b.width / 2, y: b.top + b.height / 2 };
  });
  await page.press(p.x, p.y, 750);
  await new Promise((r) => setTimeout(r, 400));
  assert.equal(await page.eval(() => document.querySelectorAll('.ctx').length), 0, 'no menu');
});
