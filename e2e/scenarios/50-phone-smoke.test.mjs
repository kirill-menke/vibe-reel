/* Phone PWA smoke: signed-in boot on the one-origin /jf + /ml setup, Home's
 * rails from the fake, a tab switch by touch. */
import { test, assert } from '../lib/runner.mjs';
import { bootPhone, tabs, tabBarArmed, tapIn } from '../lib/phone.mjs';

async function phoneRails(page) {
  return page.eval(() =>
    [...document.querySelectorAll('.rail')].filter((r) => r.checkVisibility()).map((r) => ({
      title: r.querySelector('.rail__title')?.firstChild?.textContent?.trim() || r.getAttribute('aria-label'),
      n: r.querySelectorAll('.rail__track > *').length
    }))
  );
}

test('phone: signed-in boot shows Home rails through /jf and /ml; tabs switch by touch', { app: 'phone', fast: true }, async (t) => {
  const { page, srv } = t;
  await bootPhone(t);
  await page.waitFor(() => document.querySelectorAll('.tabbar .tabbar__item').length === 4, { what: 'tab bar', timeout: 10000 });
  assert.deepEqual(await tabs(page), ['Home', 'Movies', 'Shows', 'Search'], 'tab labels');
  await page.waitFor(() => [...document.querySelectorAll('.rail__title')].some((h) => /Continue Watching/.test(h.textContent)), { what: 'Continue Watching rail', timeout: 10000 });
  const R = await phoneRails(page);
  t.log(JSON.stringify(R));
  const cw = R.find((r) => r.title === 'Continue Watching');
  assert(cw && cw.n === 2, 'Continue Watching has the 2 resumable items the hero does not show: ' + JSON.stringify(R));

  // every Jellyfin call went through the phone origin's /jf prefix, reel-api through /ml
  const jf = srv.requests({ origin: 'jf' });
  assert(jf.some((e) => e.path === '/UserItems/Resume'), 'Resume fetched');
  assert(srv.requests({ origin: 'ml', path: '/api/trending' }).length >= 1, 'trending fetched via /ml');
  const auth = jf.find((e) => e.path === '/UserItems/Resume');
  assert(auth.status === 200, 'Resume answered 200 (token accepted)');

  // touch: the Movies tab opens the movie library
  await tabBarArmed(page);
  const items = await page.eval(() => [...document.querySelectorAll('.tabbar .tabbar__item')].map((b) => b.textContent.trim()));
  const i = items.indexOf('Movies');
  await page.tapSel(`.tabbar .tabbar__item:nth-child(${i + 2})`); // +1 for the lens span, +1 for nth-child base
  await page.waitFor(() => document.querySelector('.tabbar__item[aria-current="page"]')?.textContent.trim() === 'Movies', { what: 'Movies tab current' });
  const grid = await page.waitFor(() => {
    const g = [...document.querySelectorAll('.lib__grid')].find((x) => x.checkVisibility());
    const n = g ? g.querySelectorAll('.tile[role="button"]').length : 0;
    return n > 20 && n;
  }, { what: 'movie grid tiles', timeout: 10000 });
  assert(grid > 20, 'movie grid rendered');
  assert(srv.requests({ origin: 'jf', path: '/Items' }).some((e) => /IncludeItemTypes=Movie/.test(e.search)), 'Movies grid queried /Items');
});

/* The title to resume shows once: it is the hero's first slide and the rail
 * lists the others. Its tile's menu opens from the ⋯ beside Details, or with
 * a hold on the hero's text. */
const homeNow = (page) => page.eval(() => ({
  hero: [...document.querySelectorAll('.homehero__body')].filter((b) => !b.inert).map((b) => b.querySelector('.hero__eyebrow').textContent.trim() + ': ' + b.querySelector('.hero__title').textContent.trim())[0],
  resumeSlides: [...document.querySelectorAll('.homehero__body .hero__eyebrow')].filter((e) => /Continue watching/.test(e.textContent)).length,
  slides: [...document.querySelectorAll('.homehero__body .hero__title')].map((e) => e.textContent.trim()),
  rail: [...document.querySelectorAll('.rail')]
    .filter((r) => r.checkVisibility() && /^Continue Watching/.test(r.querySelector('.rail__title')?.textContent.trim() || ''))
    .flatMap((r) => [...r.querySelectorAll('[data-cell]:not([inert]) [aria-label^="Play "]')].map((e) => e.getAttribute('aria-label')))
}));
const homeIs = (page, hero, rail, what) => page.waitFor((hero, rail) => {
  const h = [...document.querySelectorAll('.homehero__body')].filter((b) => !b.inert).map((b) => b.querySelector('.hero__title').textContent.trim())[0];
  const n = [...document.querySelectorAll('.rail')]
    .filter((r) => r.checkVisibility() && /^Continue Watching/.test(r.querySelector('.rail__title')?.textContent.trim() || ''))
    .flatMap((r) => [...r.querySelectorAll('[data-cell]:not([inert])')]).length;
  return h === hero && n === rail;
}, { what, timeout: 10000 }, hero, rail);

test('phone Home: the title the hero resumes is not in the rail; the hero\'s ⋯ or a hold on it opens its menu, Remove makes the next title the hero, Undo brings it back', { app: 'phone' }, async (t) => {
  const { page, srv } = t;
  await bootPhone(t);
  await homeIs(page, 'Northern Line', 2, 'the hero resumes Northern Line, two more in the rail');
  const h = await homeNow(page);
  t.log(JSON.stringify(h));
  assert.equal(h.hero, 'Continue watching: Northern Line');
  assert.equal(h.resumeSlides, 1, 'one resume slide; the others are new arrivals');
  assert.equal(h.slides.length, 5, 'five slides');
  assert.deepEqual(h.rail, ['Play Northern Harbor', 'Play Paper Harbor'], 'the rail lists the other titles in progress');
  for (const s of h.slides) assert(!h.rail.includes('Play ' + s), 'no slide repeats a rail tile: ' + s);

  // the ⋯ beside Details: a 44-pt target that opens the menu the tile had
  const more = await page.eval(() => {
    const b = document.querySelector('.homehero__body:not([inert]) .hero__actions > .hero__more');
    const r = b.getBoundingClientRect();
    const a = b.parentElement.getBoundingClientRect();
    return { w: r.width, h: r.height, inside: r.right <= a.right + 0.5, name: b.getAttribute('aria-label') };
  });
  assert(more.w >= 44 && more.h >= 44 && more.inside, 'the ⋯ is a 44-pt target inside the action row: ' + JSON.stringify(more));
  assert.equal(more.name, 'More actions for Northern Line');
  await page.tapSel('.homehero__body:not([inert]) .hero__more');
  const viaMore = await page.waitFor(() => {
    const m = [...document.querySelectorAll('.ctx [role="menuitem"]')].filter((e) => e.checkVisibility()).map((e) => e.textContent.trim());
    return m.length ? m : null;
  }, { what: 'the menu from the ⋯', timeout: 5000 });
  assert.deepEqual(viaMore, ['Play from beginning', 'Mark as watched', 'Remove from Continue Watching']);
  await page.waitFor(() => [...document.querySelectorAll('.ctx__menu')].every((m) => m.getAnimations().every((a) => a.playState !== 'running')), { what: 'menu settled', timeout: 5000 });
  await page.tap(24, 80); // the backdrop, above the lifted preview
  await page.waitFor(() => !document.querySelector('.ctx'), { what: 'the menu closed by a tap outside', timeout: 5000 });

  // a hold on the hero's title opens the same menu
  const p = await page.eval(() => {
    const b = document.querySelector('.homehero__body:not([inert]) .hero__title').getBoundingClientRect();
    return { x: b.left + b.width / 2, y: b.top + b.height / 2 };
  });
  await page.press(p.x, p.y, 750);
  const items = await page.waitFor(() => {
    const m = [...document.querySelectorAll('.ctx [role="menuitem"]')].filter((e) => e.checkVisibility()).map((e) => e.textContent.trim());
    return m.length ? m : null;
  }, { what: 'the hero\'s menu', timeout: 5000 });
  assert.deepEqual(items, ['Play from beginning', 'Mark as watched', 'Remove from Continue Watching'], 'the tile\'s menu without Go to show: Details is on the hero');
  assert.equal(await page.eval(() => document.querySelector('.ctx').getAttribute('aria-label')), 'Northern Line', 'the menu is the hero title\'s');
  assert.equal(srv.requests({ origin: 'jf' }).filter((e) => /PlaybackInfo/.test(e.path)).length, 0, 'the hold did not start playback');
  await page.waitFor(() => [...document.querySelectorAll('.ctx__menu')].every((m) => m.getAnimations().every((a) => a.playState !== 'running')), { what: 'menu settled', timeout: 5000 });

  await tapIn(page, '.ctx [role="menuitem"]', /^Remove from Continue Watching$/, { scope: 'doc' });
  await homeIs(page, 'Northern Harbor', 1, 'the next title in progress is the hero, one left in the rail');
  assert.deepEqual((await homeNow(page)).rail, ['Play Paper Harbor']);

  await page.waitFor(() => document.querySelector('.toast .toast__action')?.checkVisibility(), { what: 'toast with Undo', timeout: 5000 });
  await page.tapSel('.toast .toast__action');
  await homeIs(page, 'Northern Line', 2, 'as before the removal');
  assert.deepEqual(srv.requests({ origin: 'jf' }).filter((e) => e.method !== 'GET' && /Played|UserData|PlaybackInfo/.test(e.path)).map((e) => e.method + ' ' + e.path), [], 'nothing written to the server');

  // Details is the hero's way to the show
  await tapIn(page, '.homehero__body:not([inert]) button', /^Details$/, { scope: 'doc' });
  await page.waitFor(() => {
    const r = [...document.querySelectorAll('.route')].filter((e) => e.checkVisibility());
    const top = r[r.length - 1];
    return /^detail-/.test(top?.dataset.key || '') && top.querySelector('.detail__title')?.textContent.trim() === 'Northern Line';
  }, { what: 'the show\'s page', timeout: 10000 });
});

/* F-011: the tab bar once swallowed the click that followed a lens drop, and
 * that window started at 0, so every tap in the first 400 ms of the page's
 * life was eaten. The drag and its swallow are gone; this keeps the first tap
 * safe. A probe installed before the app's first byte clicks the Movies item
 * the moment the bar mounts (MutationObserver, as the E2E-43 measurement did);
 * the tab must switch. The mount lands anywhere from ~230 ms (warm) to well
 * past 400 ms on a slow machine, so the probe does not rely on it (R-4): for
 * the one synchronous click() it shifts performance.now() so the page's clock
 * reads ~50 ms on every run, and puts it back right after. */
const TAP_AT_MOUNT = `(() => {
  const go = () => {
    const items = document.querySelectorAll('.tabbar .tabbar__item');
    if (items.length !== 4 || window.__e2eTap) return false;
    const movies = [...items].find((b) => b.textContent.trim() === 'Movies');
    const real = performance.now.bind(performance);
    const mount = real();
    const shift = Math.max(0, mount - 50);
    window.__e2eTap = { mount, before: document.querySelector('.tabbar__item[aria-current="page"]')?.textContent.trim() };
    performance.now = () => real() - shift;
    try {
      window.__e2eTap.at = performance.now();
      movies.click();
    } finally {
      delete performance.now; // back to Performance.prototype.now
    }
    return true;
  };
  new MutationObserver((_, mo) => { if (go()) mo.disconnect(); }).observe(document, { childList: true, subtree: true });
})();`;

test('phone: a tab tap the moment the tab bar mounts switches the tab (F-011)', { app: 'phone', fast: true }, async (t) => {
  const { page } = t;
  await page.s.send('Page.addScriptToEvaluateOnNewDocument', { source: TAP_AT_MOUNT });
  await bootPhone(t);
  const tap = await page.waitFor(() => window.__e2eTap, { what: 'tab bar mounted and tapped', timeout: 10000 });
  t.log(`bar mounted at ${tap.mount.toFixed(0)} ms; the tap read the clock as ${tap.at.toFixed(0)} ms (current before: ${tap.before})`);
  assert(tap.at < 400, 'the tap went out inside the first 400 ms by the page clock: ' + tap.at);
  assert.equal(await page.eval(() => typeof Object.getOwnPropertyDescriptor(performance, 'now')), 'undefined', 'performance.now restored');
  assert.equal(tap.before, 'Home', 'Home was current when the tap went out');
  await page.waitFor(() => document.querySelector('.tabbar__item[aria-current="page"]')?.textContent.trim() === 'Movies', { what: 'Movies tab current after a tap at mount', timeout: 3000 });
});
