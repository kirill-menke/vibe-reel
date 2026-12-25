/* Desktop web client opened in a phone's browser: the player under a finger.
 * A tap on the picture shows the controls and never pauses, the next one hides
 * them; the pause button pauses; two quick taps on one half go 10 s back or
 * forward. The bar's controls all fit an upright phone, on two lines, and a
 * landscape one. (A mouse still pauses with a click on the picture: the last
 * test.)
 *
 * The page is the web build under a phone's metrics and touch (lib/page.mjs
 * IPHONE); the fake has no transcoder, so every PlaybackInfo answer becomes a
 * direct play of its progressive MP4 (`directPlay`, as 8l-web-speed).
 * UI-agnostic: accessible names, `inert`, the <video>'s own state. */
import { test, assert } from '../lib/runner.mjs';
import { series, ep } from '../lib/world.mjs';
import { sleep, IPHONE } from '../lib/page.mjs';
import { bootWeb, waitRoute, clickOn, webKey } from '../lib/web.mjs';

const PLAYER = '[role="application"][aria-label="Video player"]';

const directPlay = (page) => page.eval(() => {
  const f = window.fetch;
  window.fetch = async (u, o) => {
    const r = await f(u, o);
    if (!/PlaybackInfo/.test(String((u && u.url) || u))) return r;
    const j = await r.json();
    for (const s of j.MediaSources || []) {
      s.Container = 'mp4';
      s.SupportsDirectPlay = true;
      delete s.TranscodingUrl;
    }
    return new Response(JSON.stringify(j), { status: 200, headers: { 'content-type': 'application/json' } });
  };
});

/* a phone's screen and finger instead of the desktop's window and mouse */
async function phoneScreen(page, w = IPHONE.width, h = IPHONE.height) {
  const upright = h > w;
  await page.s.send('Emulation.setDeviceMetricsOverride', { width: w, height: h, deviceScaleFactor: 2, mobile: true, screenOrientation: { type: upright ? 'portraitPrimary' : 'landscapePrimary', angle: upright ? 0 : 90 } });
  await page.s.send('Emulation.setTouchEmulationEnabled', { enabled: true, maxTouchPoints: 5 });
  await page.s.send('Emulation.setUserAgentOverride', { userAgent: IPHONE.userAgent, platform: 'iPhone' });
}

/* Northern Line's page → Resume: S1E3 plays, its controls gone after the idle timeout */
async function playE3(t) {
  const { page, srv } = t;
  const nl = series(srv.world, 'Northern Line');
  const e3 = ep(srv.world, nl, 1, 3);
  await bootWeb(t, { path: '/show/' + nl.Id });
  await waitRoute(page, 'detail', { h1: nl.Name });
  await directPlay(page);
  await clickOn(page, '.btn--primary', /^Resume/);
  await page.waitFor((sel, line) => {
    const p = document.querySelector(sel);
    const v = p?.querySelector('video');
    return !!p?.checkVisibility() && !!v && v.readyState >= 2 && !v.paused && !p.querySelector('.vr-pload--show') && p.querySelector('.player__ep')?.textContent.trim() === line;
  }, { what: 'S1E3 playing', timeout: 20000 }, PLAYER, 'S1 · E3 · ' + e3.Name);
}

/* the player as it is: do the controls answer, does the picture run */
const state = (page) => page.eval((sel) => {
  const p = document.querySelector(sel);
  const b = [...p.querySelectorAll('button')].find((x) => /^(Pause|Play)$/.test(x.getAttribute('aria-label') || ''));
  return { up: !b.closest('[inert]'), paused: p.querySelector('video').paused, toast: [...document.querySelectorAll('[role="status"]')].some((x) => /full screen/i.test(x.textContent)) };
}, PLAYER);
const controls = (page, up) => page.waitFor((sel, up) => {
  const b = [...document.querySelectorAll(sel + ' button')].find((x) => /^(Pause|Play)$/.test(x.getAttribute('aria-label') || ''));
  return !b.closest('[inert]') === up;
}, { what: 'the controls ' + (up ? 'up' : 'gone'), timeout: 8000 }, PLAYER, up);
/* where the picture runs to, whatever the clock adds meanwhile */
const pos = (page) => page.eval((sel) => document.querySelector(sel + ' video').currentTime, PLAYER);
const buttonAt = (page, name) => page.eval((sel, name) => {
  const b = [...document.querySelectorAll(sel + ' button')].find((x) => x.getAttribute('aria-label') === name).getBoundingClientRect();
  return { x: b.left + b.width / 2, y: b.top + b.height / 2 };
}, PLAYER, name);

test('web touch: a tap on the picture shows the controls without pausing, the next one hides them; only the button pauses, and the controls stay while paused', { app: 'web', timeout: 90000 }, async (t) => {
  const { page } = t;
  await phoneScreen(page);
  await playE3(t);
  await controls(page, false);
  const [x, y] = [IPHONE.width / 2 + 30, IPHONE.height * 0.45];

  await page.tap(x, y);
  await controls(page, true);
  await sleep(700);   // past the double-tap window and a click's own delay
  assert.deepEqual(await state(page), { up: true, paused: false, toast: false }, 'the first tap: controls up, still playing');
  await page.tap(x, y);
  await controls(page, false);
  assert.deepEqual(await state(page), { up: false, paused: false, toast: false }, 'the second tap: controls gone, still playing');

  await sleep(800);
  await page.tap(x, y);
  await controls(page, true);
  const pause = await buttonAt(page, 'Pause');
  await page.tap(pause.x, pause.y);
  await page.waitFor((sel) => document.querySelector(sel + ' video').paused, { what: 'paused by its button', timeout: 5000 }, PLAYER);
  await page.tap(x, y);
  await sleep(700);
  assert.deepEqual(await state(page), { up: true, paused: true, toast: false }, 'a tap while paused changes nothing');
  await page.tap(pause.x, pause.y);
  await page.waitFor((sel) => !document.querySelector(sel + ' video').paused, { what: 'playing again', timeout: 5000 }, PLAYER);
  await controls(page, false);   // the idle timeout runs again without another touch
});

test('web touch: two quick taps on the right half go 10 s forward, on the left 10 s back, a third 10 s more, with no full screen and the controls gone again', { app: 'web', timeout: 90000 }, async (t) => {
  const { page } = t;
  await phoneScreen(page);
  await playE3(t);
  await controls(page, false);
  const y = IPHONE.height * 0.45;
  const jump = async (x, taps, want) => {
    const from = await pos(page);
    const t0 = Date.now();
    for (let i = 0; i < taps; i++) await page.tap(x, y);
    await page.waitFor((sel) => !document.querySelector(sel + ' video').seeking, { what: 'the seek landed', timeout: 8000 }, PLAYER);
    await sleep(900);   // the run of taps is over
    const by = (await pos(page)) - from - (Date.now() - t0) / 1000;
    assert(Math.abs(by - want) < 3, taps + ' taps at x ' + x + ': ' + by.toFixed(1) + ' s, want ' + want);
    assert.deepEqual(await state(page), { up: false, paused: false, toast: false }, 'the controls the first tap raised are gone, still playing');
  };
  await jump(IPHONE.width - 60, 2, 10);
  await jump(60, 2, -10);
  await jump(IPHONE.width - 60, 3, 20);
});

test('web touch: every control of an episode away from home is on an upright phone\'s screen, on two lines, and on a landscape one\'s; its lists open inside it, uncut, and a tap on the chip or beside them closes them', { app: 'web', timeout: 90000 }, async (t) => {
  const { page, srv } = t;
  srv.world.webVia = 'tunnel';   // away from home: the quality chip is in the bar
  await phoneScreen(page);
  await playE3(t);
  await controls(page, false);
  await page.tap(IPHONE.width / 2, IPHONE.height * 0.45);
  await controls(page, true);
  const pause = await buttonAt(page, 'Pause');
  await page.tap(pause.x, pause.y);   // paused: they stay
  const bar = () => page.eval((sel) => {
    const btns = [...document.querySelectorAll(sel + ' .wplayer__row button')].filter((b) => b.checkVisibility());
    const box = btns.map((b) => b.getBoundingClientRect());
    const name = (b) => b.getAttribute('aria-label') || b.textContent.replace(/\s+/g, ' ').trim();
    return {
      names: btns.map(name),
      outside: btns.filter((b, i) => box[i].left < 0 || box[i].right > innerWidth || box[i].bottom > innerHeight).map(name),
      over: btns.filter((b, i) => box.some((o, k) => k > i && o.left < box[i].right - 0.5 && o.right > box[i].left + 0.5 && o.top < box[i].bottom - 0.5 && o.bottom > box[i].top + 0.5)).map(name),
      lines: new Set(box.map((b) => Math.round((b.top + b.bottom) / 2))).size,
      small: btns.filter((b, i) => box[i].width < 36 || box[i].height < 27).map(name)
    };
  }, PLAYER);
  for (const [w, h] of [[393, 852], [360, 640], [734, 330]]) {
    await phoneScreen(page, w, h);
    await page.waitFor((w) => innerWidth === w, { what: w + ' px wide', timeout: 5000 }, w);
    await page.frames(2);
    const at = ' at ' + w + '×' + h;
    const b = await bar();
    for (const n of [/^Play$/, /^Chapters$/, /^Audio/, /^Subtitles/, /^Streaming quality/, /^Playback speed/, /^Episodes$/, /^Next episode$/]) assert(b.names.some((x) => n.test(x)), n + at + ': ' + JSON.stringify(b.names));
    assert.deepEqual([b.outside, b.over, b.small, b.lines], [[], [], [], 2], 'the bar' + at);

    const subs = await buttonAt(page, b.names.find((n) => /^Subtitles/.test(n)));
    await page.tap(subs.x, subs.y);
    const box = await page.waitFor((sel) => {
      const d = document.querySelector(sel + ' [role="dialog"]');
      if (!d || d.getAnimations().length) return null;
      const r = d.getBoundingClientRect();
      const row = document.querySelector(sel + ' .wplayer__row').getBoundingClientRect();
      const vis = (s) => [...d.querySelectorAll(s)].filter((x) => x.checkVisibility());
      return {
        left: r.left, right: r.right, top: r.top, bottom: r.bottom, over: r.bottom <= row.top,
        lists: vis('[role="radiogroup"]').map((g) => g.getAttribute('aria-label')), opts: vis('[role="radio"]').length,
        cut: vis('.option__title').filter((x) => x.scrollWidth > x.clientWidth).map((x) => x.textContent)
      };
    }, { what: 'the track list' + at, timeout: 5000 }, PLAYER);
    assert(box.left >= 0 && box.right <= w && box.top >= 0 && box.bottom <= h && box.bottom - box.top > 250 && box.opts > 1, 'the track list inside the screen, tall enough to use' + at + ': ' + JSON.stringify(box));
    assert.deepEqual(box.cut, [], 'every name whole' + at);
    // upright: the list the chip is for, above the bar; sideways: all of them, over the bar's end
    assert.deepEqual([box.lists, box.over], h > w ? [['Subtitles'], true] : [['Audio', 'Streaming quality', 'Subtitles'], false], 'the lists' + at);
    if (h > w) await page.tap(subs.x, subs.y);   // the chip again
    else await page.tap(30, h / 2);   // or beside the list
    await page.waitFor((sel) => !document.querySelector(sel + ' [role="dialog"]'), { what: 'the list closed', timeout: 5000 }, PLAYER);
    await sleep(500);
    assert.equal((await state(page)).up, true, 'the tap that closed it left the controls up' + at);
  }
});

test('web touch: a mouse still pauses with a click on the picture', { app: 'web', timeout: 60000 }, async (t) => {
  const { page } = t;
  await playE3(t);
  await page.click(700, 400);
  await page.waitFor((sel) => document.querySelector(sel + ' video').paused, { what: 'paused by the click', timeout: 5000 }, PLAYER);
  await webKey(page, 'Escape');
});
