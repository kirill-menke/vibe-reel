/* Desktop web client: playback speed. While a film or an episode plays, the
 * bar has a button showing the speed ("1×") before Episodes; it lists 0.5×,
 * 0.75×, Normal, 1.25×, 1.5×, and the keys < and > step through them with the
 * new speed flashed on the picture. The speed holds while the player stays
 * open, also into another episode (a new source), and is Normal again when
 * the player is opened the next time. A trailer has neither button nor keys.
 * With the button the bar of an episode away from home holds nine controls
 * after the clock: they fit the window from 1440 px down to 800 px, also
 * while the volume slider is open, with the clock on time played and on the
 * longer time left. A click on the clock shows the time left and the time of
 * day it ends at the current speed (not for a trailer), and stays so after a
 * reload.
 *
 * The fake has no transcoder: every PlaybackInfo answer is turned into a
 * direct play of its progressive MP4 (`directPlay`, as 8e-web-episodes).
 * UI-agnostic: accessible names, the options' text, the <video>'s own rate. */
import { test, assert } from '../lib/runner.mjs';
import { series, ep } from '../lib/world.mjs';
import { sleep } from '../lib/page.mjs';
import { bootWeb, waitRoute, clickOn, webKey } from '../lib/web.mjs';

const PLAYER = '[role="application"][aria-label="Video player"]';
const DIALOG = '[role="dialog"][aria-label="Speed"]';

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
const playing = (page, line) => page.waitFor((sel, line) => {
  const p = document.querySelector(sel);
  const v = p?.querySelector('video');
  return !!p?.checkVisibility() && !!v && v.readyState >= 2 && !p.querySelector('.vr-pload--show') && p.querySelector('.player__ep')?.textContent.trim() === line;
}, { what: 'playing ' + line, timeout: 20000 }, PLAYER, line);

/* the element's rates, and what the bar's button says */
const speed = (page) => page.eval((sel) => {
  const v = document.querySelector(sel + ' video');
  const b = document.querySelector(sel + ' button[aria-label^="Playback speed"]');
  return { rate: v.playbackRate, def: v.defaultPlaybackRate, name: b?.getAttribute('aria-label') ?? null, text: b?.textContent.trim() ?? null };
}, PLAYER);
/* the speed reached `rate`, on the element and on the button */
const speedIs = (page, rate, name, text) => page.waitFor((sel, rate, name, text) => {
  const v = document.querySelector(sel + ' video');
  const b = document.querySelector(sel + ' button[aria-label^="Playback speed"]');
  return v.playbackRate === rate && v.defaultPlaybackRate === rate && b?.getAttribute('aria-label') === 'Playback speed: ' + name && b.textContent.trim() === text;
}, { what: 'speed ' + name + ' on the video and the button', timeout: 5000 }, PLAYER, rate, name, text);
const flashed = (page, text) => page.waitFor((sel, text) => [...document.querySelectorAll(sel + ' [role="status"]')].some((x) => x.checkVisibility() && x.textContent.trim() === text), { what: 'the flash "' + text + '"', timeout: 3000, interval: 40 }, PLAYER, text);
const options = (page) => page.eval((sel) => {
  const d = [...document.querySelectorAll(sel)].find((x) => x.checkVisibility());
  return d ? [...d.querySelectorAll('[role="radiogroup"][aria-label="Playback speed"] [role="radio"]')].map((o) => (o.getAttribute('aria-checked') === 'true' ? '✓ ' : '') + o.innerText.trim()) : null;
}, DIALOG);
const listUp = (page) => page.waitFor((sel) => {
  const d = [...document.querySelectorAll(sel)].find((x) => x.checkVisibility());
  return !!d && d.contains(document.activeElement) && document.activeElement.getAttribute('aria-checked') === 'true';
}, { what: 'the Speed list, focus on the ticked speed', timeout: 8000 }, DIALOG);
const listGone = (page) => page.waitFor((sel) => ![...document.querySelectorAll(sel)].some((x) => x.checkVisibility()), { what: 'the Speed list closed', timeout: 5000 }, DIALOG);

/* Northern Line's page → Resume: S1E3 plays */
async function playE3(t) {
  const { page, srv } = t;
  const nl = series(srv.world, 'Northern Line');
  const e3 = ep(srv.world, nl, 1, 3);
  await bootWeb(t, { path: '/show/' + nl.Id });
  await waitRoute(page, 'detail', { h1: nl.Name });
  await directPlay(page);
  await clickOn(page, '.btn--primary', /^Resume/);
  await playing(page, 'S1 · E3 · ' + e3.Name);
  return { nl, e3, e4: ep(srv.world, nl, 1, 4) };
}

test('web speed: > and < step the speed and flash it; it stays into the episode picked next, plays on at 0.5×, and is Normal when the player is opened again', { app: 'web', timeout: 120000 }, async (t) => {
  const { page } = t;
  const { nl, e3, e4 } = await playE3(t);
  assert.deepEqual(await speed(page), { rate: 1, def: 1, name: 'Playback speed: Normal', text: '1×' }, 'it starts at normal speed');

  await webKey(page, '>', { settle: 0 });
  await flashed(page, '1.25×');
  await speedIs(page, 1.25, '1.25×', '1.25×');
  await webKey(page, '>');
  await speedIs(page, 1.5, '1.5×', '1.5×');
  await webKey(page, '>', { settle: 0 });
  await flashed(page, '1.5×');
  assert.equal((await speed(page)).rate, 1.5, 'the fastest speed is the end of the list');

  // another episode is another source: the speed comes along
  await webKey(page, 'e');
  await page.waitFor(() => document.activeElement?.getAttribute('aria-current') === 'true', { what: 'the Episodes list on the playing row', timeout: 8000 });
  await webKey(page, 'ArrowDown');
  await webKey(page, 'Enter');
  await playing(page, 'S1 · E4 · ' + e4.Name);
  await speedIs(page, 1.5, '1.5×', '1.5×');

  await webKey(page, '<');
  await webKey(page, '<', { settle: 0 });
  await flashed(page, 'Normal');
  await speedIs(page, 1, 'Normal', '1×');
  await webKey(page, '<');
  await webKey(page, '<');
  await webKey(page, '<');
  await speedIs(page, 0.5, '0.5×', '0.5×');
  // half speed is still playing: the picture moves on, slower than the clock, and no Buffering card comes
  await page.waitFor((sel) => {
    const v = document.querySelector(sel + ' video');
    return !v.paused && !v.seeking && v.readyState >= 3;
  }, { what: 'playing at 0.5×', timeout: 10000 }, PLAYER);
  const at = () => page.eval((sel) => document.querySelector(sel + ' video').currentTime, PLAYER);
  const t0 = await at();
  await sleep(4000);
  const moved = (await at()) - t0;
  assert(moved > 0.8 && moved < 3.2, 'about 2 s of film in 4 s: ' + moved.toFixed(2));
  assert.equal(await page.eval((sel) => !!document.querySelector(sel + ' .pcard')?.checkVisibility(), PLAYER), false, 'no buffering or error card at half speed');

  await webKey(page, 'Escape');
  await page.waitFor((sel) => !document.querySelector(sel)?.checkVisibility(), { what: 'the player closed', timeout: 8000 }, PLAYER);
  await waitRoute(page, 'detail', { h1: nl.Name });
  await clickOn(page, '.btn--primary', /^Resume/);
  await page.waitFor((sel) => {
    const p = document.querySelector(sel);
    const v = p?.querySelector('video');
    return !!p?.checkVisibility() && !!v && v.readyState >= 2 && !p.querySelector('.vr-pload--show');
  }, { what: 'playing again', timeout: 20000 }, PLAYER);
  assert.deepEqual(await speed(page), { rate: 1, def: 1, name: 'Playback speed: Normal', text: '1×' }, 'opened again: normal speed (was ' + e3.Name + ' → ' + e4.Name + ' at 0.5×)');
  await webKey(page, 'Escape');
});

test('web speed: the button sits before Episodes; a click lists the five speeds with the current one ticked, a click on one applies it and closes; arrows and Enter pick by keyboard', { app: 'web', timeout: 90000 }, async (t) => {
  const { page } = t;
  await playE3(t);
  await webKey(page, 'k');   // paused: the bar stays up for the pointer

  const order = await page.eval((sel) => [...document.querySelectorAll(sel + ' .wplayer__row button')].filter((b) => b.checkVisibility()).map((b) => b.getAttribute('aria-label') || b.textContent.replace(/\s+/g, ' ').trim()), PLAYER);
  assert.equal(order.indexOf('Playback speed: Normal') + 1, order.indexOf('Episodes'), 'the speed directly before Episodes: ' + JSON.stringify(order));

  await clickOn(page, 'button', /^Playback speed/, { scope: 'doc' });
  await listUp(page);
  assert.deepEqual(await options(page), ['0.5×', '0.75×', '✓ Normal', '1.25×', '1.5×']);
  assert.equal(await page.eval((sel) => document.querySelector(sel + ' button[aria-label^="Playback speed"]').getAttribute('aria-expanded'), PLAYER), 'true', 'the button says the list is open');

  await clickOn(page, DIALOG + ' [role="radio"]', /^1\.25×$/, { scope: 'doc' });
  await listGone(page);
  await speedIs(page, 1.25, '1.25×', '1.25×');
  assert.equal(await page.eval(() => document.activeElement?.getAttribute('aria-label')), 'Playback speed: 1.25×', 'focus is back on the button');

  // by keyboard: Enter on the button opens the list on the ticked speed; ↓ Enter takes the next one
  await webKey(page, 'Enter');
  await listUp(page);
  assert.deepEqual(await options(page), ['0.5×', '0.75×', 'Normal', '✓ 1.25×', '1.5×']);
  await webKey(page, 'ArrowDown');
  await webKey(page, 'Enter');
  await listGone(page);
  await speedIs(page, 1.5, '1.5×', '1.5×');

  // Esc closes the list and changes nothing
  await webKey(page, 'Enter');
  await listUp(page);
  await webKey(page, 'Escape');
  await listGone(page);
  assert.equal((await speed(page)).rate, 1.5);
  assert.equal(await page.eval((sel) => !!document.querySelector(sel)?.checkVisibility(), PLAYER), true, 'the player is still up');
  await webKey(page, 'Escape');
});

/* the window's width, as a laptop's window dragged narrower */
const windowWidth = async (page, width) => {
  await page.s.send('Emulation.setDeviceMetricsOverride', { width, height: 900, deviceScaleFactor: 1, mobile: false });
  await page.waitFor((w) => innerWidth === w, { what: 'a ' + width + ' px window', timeout: 5000 }, width);
  await page.frames(2);
};
/* the bar's row as it is laid out: its buttons by name, whether each is whole
 * inside the window and clear of its neighbours, the chips that are cut (their
 * words or their icon), whether the chips show words and their detail, and
 * the volume slider with the buttons it lies over (the speaker excepted) */
const row = (page) => page.eval((sel) => {
  const r = document.querySelector(sel + ' .wplayer__row');
  const name = (b) => b.getAttribute('aria-label') || b.textContent.replace(/\s+/g, ' ').trim();
  const shown = (b) => b.checkVisibility() && getComputedStyle(b).opacity !== '0';
  const btns = [...r.querySelectorAll('button')].filter(shown);
  const box = btns.map((b) => b.getBoundingClientRect());
  const chips = btns.filter((b) => b.classList.contains('pchip'));
  const slider = r.querySelector('input[type="range"]');
  const s = slider.getBoundingClientRect();
  return {
    names: btns.map(name),
    outside: btns.filter((b, i) => box[i].left < 0 || box[i].right > innerWidth).map(name),
    touching: btns.filter((b, i) => i && box[i].left < box[i - 1].right).map(name),
    cut: chips.filter((c) => {
      const b = c.getBoundingClientRect();
      const i = c.querySelector('svg').getBoundingClientRect();
      const iconOnly = parseFloat(getComputedStyle(c).fontSize) === 0;
      const offCentre = Math.abs(i.left - b.left - (b.right - i.right)) > 1;
      return c.scrollWidth > c.clientWidth || i.left < b.left || i.right > b.right || (iconOnly && offCentre);
    }).map(name),
    words: chips.every((c) => parseFloat(getComputedStyle(c).fontSize) > 0),
    detail: chips.some((c) => c.querySelector('.pchip__dim')?.checkVisibility()),
    slider: Math.round(s.width),
    under: s.width ? btns.filter((b, i) => !/^(Mute|Unmute)$/.test(name(b)) && box[i].left < s.right && box[i].right > s.left).map(name) : []
  };
}, PLAYER);

test('web speed: with all nine controls after the clock the row fits the window from 1440 px down to 800 px, also while the volume slider is open, with the clock on time played and on time left', { app: 'web', timeout: 150000 }, async (t) => {
  const { page, srv } = t;
  // away from home the stream is capped (8 Mbit/s), which puts the quality chip in the bar
  srv.world.webVia = 'tunnel';
  await playE3(t);
  await webKey(page, 'k');   // paused: the bar stays up
  try {
    for (const left of [false, true]) {
      if (left) {
        await clickOn(page, '.wplayer__time', /\//, { scope: 'page' });
        await page.waitFor((sel) => / · ends \d\d:\d\d$/.test(document.querySelector(sel + ' .wplayer__time').textContent.trim()), { what: 'the clock on time left', timeout: 5000 }, PLAYER);
      }
      // the longer clock: with nine controls the chips give up their detail 40 px sooner
      for (const [width, words, detail] of [[1440, true, !left], [1280, true, false], [1100, false, false], [900, false, false], [800, false, false]]) {
        await windowWidth(page, width);
        const at = ' at ' + width + ' px' + (left ? ', time left' : '');
        const rest = await row(page);
        const tail = rest.names.slice(rest.names.findIndex((n) => n === 'Chapters'));
        assert.equal(tail.length, 9, 'nine controls after the clock: ' + JSON.stringify(rest.names));
        assert(/^Audio/.test(tail[1]) && /^Subtitles/.test(tail[2]) && /^Streaming quality/.test(tail[3]) && /^Playback speed/.test(tail[4]), 'the chips and the speed: ' + JSON.stringify(tail));
        assert.deepEqual(tail.slice(5), ['Episodes', 'Next episode', 'Picture in Picture', 'Full screen']);
        assert.deepEqual([rest.outside, rest.touching, rest.cut, rest.slider], [[], [], [], 0], 'the row at rest' + at);
        assert.deepEqual([rest.words, rest.detail], [words, detail], 'what the chips say' + at);

        // the pointer on the speaker opens the volume slider
        const spk = await page.eval((sel) => {
          const b = document.querySelector(sel + ' button[aria-label="Mute"]').getBoundingClientRect();
          return { x: b.left + b.width / 2, y: b.top + b.height / 2 };
        }, PLAYER);
        await page.move(spk.x, spk.y);
        await page.waitFor((sel) => {
          const s = document.querySelector(sel + ' .wplayer__row input[type="range"]');
          const w = s.getBoundingClientRect().width;
          const was = s.dataset.w;
          s.dataset.w = String(w);
          return w > 60 && String(w) === was;
        }, { what: 'the volume slider open and still' + at, timeout: 5000, interval: 120 }, PLAYER);
        const open = await row(page);
        assert.deepEqual([open.outside, open.touching, open.cut, open.under], [[], [], [], []], 'the row with the volume slider open' + at);
        assert.deepEqual(open.names.slice(-9), tail, 'the same nine controls' + at);

        await page.move(spk.x, spk.y - 300);
        await page.waitFor((sel) => document.querySelector(sel + ' .wplayer__row input[type="range"]').getBoundingClientRect().width === 0, { what: 'the volume slider closed' + at, timeout: 5000 }, PLAYER);

        if (width === 800 && !left) {
          // a click leaves focus on the speaker: once the pointer has gone, the slider closes and the clock is back
          await page.click(spk.x, spk.y);
          await page.waitFor((sel) => !!document.querySelector(sel + ' button[aria-label="Unmute"]'), { what: 'muted by the click', timeout: 5000 }, PLAYER);
          await page.click(spk.x, spk.y);
          await page.waitFor((sel) => !!document.querySelector(sel + ' button[aria-label="Mute"]'), { what: 'the sound back on', timeout: 5000 }, PLAYER);
          assert.equal(await page.eval(() => document.activeElement?.getAttribute('aria-label')), 'Mute', 'focus stayed on the speaker');
          await page.move(spk.x, spk.y - 300);
          await page.waitFor((sel) => {
            const r = document.querySelector(sel + ' .wplayer__row');
            return r.querySelector('input[type="range"]').getBoundingClientRect().width === 0 && getComputedStyle(r.querySelector('.wplayer__time')).opacity === '1';
          }, { what: 'after a click on the speaker: the slider closed and the clock back', timeout: 5000 }, PLAYER);
          assert((await row(page)).names.some((n) => /\d \/ \d/.test(n)), 'the clock is in the row again');
        }
      }
    }
  } finally {
    await windowWidth(page, 1440);
  }
  await webKey(page, 'Escape');
});

/* the bar's clock as it reads; the minute of the day its "ends HH:MM" names;
 * the seconds of its "−1:07:48"; how many minutes `a` lies after `b` on a clock face */
const clock = (page) => page.eval((sel) => document.querySelector(sel + ' .wplayer__time')?.textContent.replace(/\s+/g, ' ').trim() ?? null, PLAYER);
const endsMin = (s) => {
  const m = / · ends (\d\d):(\d\d)$/.exec(s);
  return m ? +m[1] * 60 + +m[2] : NaN;
};
const leftSec = (s) => /^−([\d:]+)/.exec(s)[1].split(':').reduce((a, x) => a * 60 + +x, 0);
const after = (a, b) => (((a - b) % 1440) + 1440) % 1440;
const LEFT = /^−\d[\d:]* · ends \d\d:\d\d$/;

test('web speed: a click on the clock shows the time left and when it ends, sooner at 1.5×; the player opened after a reload keeps that clock', { app: 'web', timeout: 90000 }, async (t) => {
  const { page } = t;
  const { nl, e3 } = await playE3(t);
  await webKey(page, 'k');   // paused: the bar stays up and the time left holds still
  assert.match(await clock(page), /^\d[\d:]* \/ \d[\d:]*$/, 'time played / total at first');
  await clickOn(page, '.wplayer__time', /\//, { scope: 'page' });
  await page.waitFor((sel, src) => new RegExp(src).test(document.querySelector(sel + ' .wplayer__time').textContent.replace(/\s+/g, ' ').trim()), { what: 'the clock on time left', timeout: 5000 }, PLAYER, LEFT.source);
  const one = await clock(page);
  const left = leftSec(one);
  assert(left > 600, 'a long way to go in ' + e3.Name + ': ' + one);
  const want = await page.eval((s) => {
    const d = new Date(Date.now() + s * 1000);
    return d.getHours() * 60 + d.getMinutes();
  }, left);
  assert(Math.min(after(want, endsMin(one)), after(endsMin(one), want)) <= 1, 'ends now + time left: ' + one + ', want minute ' + want);
  assert.equal(await page.eval((sel) => document.querySelector(sel + ' .wplayer__time').dataset.tip, PLAYER), 'Show time played');

  await webKey(page, '>');
  await webKey(page, '>');
  await speedIs(page, 1.5, '1.5×', '1.5×');
  await page.waitFor((sel, was) => document.querySelector(sel + ' .wplayer__time').textContent.replace(/\s+/g, ' ').trim() !== was, { what: 'the end time at 1.5×', timeout: 5000 }, PLAYER, one);
  const fast = await clock(page);
  assert.match(fast, LEFT, 'still time left at 1.5×');
  const sooner = after(endsMin(one), endsMin(fast));
  assert(Math.abs(sooner - left / 3 / 60) <= 1.5, 'a third of ' + left + ' s sooner at 1.5×: ' + one + ' → ' + fast);

  await webKey(page, 'Escape');
  await page.waitFor((sel) => !document.querySelector(sel)?.checkVisibility(), { what: 'the player closed', timeout: 8000 }, PLAYER);
  await bootWeb(t, { path: '/show/' + nl.Id });
  await waitRoute(page, 'detail', { h1: nl.Name });
  await directPlay(page);
  await clickOn(page, '.btn--primary', /^Resume/);
  await playing(page, 'S1 · E3 · ' + e3.Name);
  assert.match(await clock(page), LEFT, 'reloaded and opened again: still time left');
  await webKey(page, 'Escape');
});

test('web speed: a trailer has no speed button, > leaves it at normal speed, the "?" list does not name the keys and its time left names no end', { app: 'web', timeout: 60000 }, async (t) => {
  const { page, srv } = t;
  const w = srv.world;
  assert(srv.media.trailer, 'fixture trailer HLS (ffmpeg): ' + (srv.media.error || 'missing'));
  const m = w.list('Movie').find((x) => (x.RemoteTrailers || []).length);
  w.ml.trailers.set(/v=([\w-]{11})/.exec(m.RemoteTrailers[0].Url)[1], {});
  await bootWeb(t, { path: '/movie/' + m.Id, storage: { 'reel.web.clock': 'left' } });
  await waitRoute(page, 'detail', { h1: m.Name });
  await clickOn(page, 'button, a, [role="button"]', /^Trailer$/);
  await page.waitFor((sel) => {
    const p = document.querySelector(sel);
    const v = p?.querySelector('video');
    return p?.checkVisibility() && v && v.currentTime > 1 && !v.paused;
  }, { what: 'the trailer playing past 0:01', timeout: 20000 }, PLAYER);

  await webKey(page, '>');
  assert.deepEqual(await speed(page), { rate: 1, def: 1, name: null, text: null }, 'no button, normal speed');
  assert.match(await clock(page), /^−\d[\d:]* \/ \d[\d:]*$/, 'a trailer\'s time left names no end');
  await webKey(page, '?');
  const keys = await page.waitFor(() => {
    const d = [...document.querySelectorAll('[role="dialog"]')].find((x) => x.checkVisibility() && /Keyboard shortcuts/.test(x.textContent));
    return d ? [...d.querySelectorAll('dd')].map((x) => x.textContent.trim()) : null;
  }, { what: 'the shortcut list', timeout: 5000 });
  assert(keys.includes('Play / pause') && !keys.includes('Slower / faster'), 'the list for a trailer: ' + JSON.stringify(keys));
  await webKey(page, 'Escape');
  await webKey(page, 'Escape');
});
