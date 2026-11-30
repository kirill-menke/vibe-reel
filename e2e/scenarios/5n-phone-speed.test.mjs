/* Phone: playback speed. While a film or an episode plays, the video's tools
 * (top right, upright and sideways) start with a round button that shows the
 * speed ("1×"); a tap lists 0.5×, 0.75×, Normal, 1.25×, 1.5× (a bottom sheet
 * upright, the narrow side panel sideways), the current one ticked, and a tap
 * on one applies it and closes the list. The speed holds while the player
 * stays open, also into the episode picked next (a new source), and is Normal
 * again when the player is opened the next time. A trailer has no button.
 * The scrubber's right-hand label swaps, on a tap, the time left for the time
 * of day it ends at that speed ("ends 22:41"), remembered across opens.
 * (phone/src/player/Player.svelte `rate`, SpeedPanel.svelte, src/lib/speed.js,
 * Scrubber.svelte)
 *
 * The fake answers the phone with an HLS remux Chromium cannot play: every
 * PlaybackInfo answer is turned into a direct play of its progressive MP4
 * in the page (`directPlay`, as 8l-web-speed and toolbox/episode-steps.sh).
 * UI-agnostic: accessible names, the options' text, the <video>'s own rate. */
import { test, assert } from '../lib/runner.mjs';
import { series, ep } from '../lib/world.mjs';
import { bootPhone, openTab, tapIn } from '../lib/phone.mjs';

const PLAYER = '[role="application"][aria-label="Video player"]';
const BTN = PLAYER + ' button[aria-label^="Playback speed"]';
const top = () => [...document.querySelectorAll('.route')].filter((e) => e.checkVisibility()).at(-1);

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
  return true;
});
/* the player shows `name` (upright: under the video; sideways: the top bar) and its video has frames */
const playing = (page, name) => page.waitFor((sel, name) => {
  const p = document.querySelector(sel);
  const v = p?.querySelector('video');
  const t = p?.querySelector('.pport__title, .player__ep')?.textContent.trim() || '';
  return !!p?.checkVisibility() && !!v && v.readyState >= 2 && !v.paused && !p.querySelector('.vr-pload--show') && t.endsWith(name);
}, { what: 'playing ' + name, timeout: 20000 }, PLAYER, name);
/* paused, with the controls up and still: the finger can reach the tools */
const controlsUp = (page) => page.waitFor((sel) => {
  const p = document.querySelector(sel);
  const c = p.querySelector('[data-component="PlayerControls"]');
  return p.querySelector('video').paused && !!c && !c.classList.contains('player__controls--hidden') && c.getAnimations({ subtree: true }).every((a) => a.playState !== 'running');
}, { what: 'paused with the controls up', timeout: 5000 }, PLAYER);
/* the keyboard's space pauses: the controls stay up for the finger */
async function pauseWithControls(page) {
  await page.chars(' ');
  await controlsUp(page);
}
/* the element's rates, and what the button says and where it sits */
const speed = (page) => page.eval((sel, btn) => {
  const v = document.querySelector(sel + ' video');
  const b = document.querySelector(btn);
  const box = b?.getBoundingClientRect();
  return {
    rate: v.playbackRate, def: v.defaultPlaybackRate, name: b?.getAttribute('aria-label') ?? null, text: b?.textContent.trim() ?? null,
    first: !!b && b === b.parentElement.firstElementChild, w: box?.width ?? 0, h: box?.height ?? 0
  };
}, PLAYER, BTN);
/* the open list (sheet upright, panel sideways), once it has come to rest: its rows, the ticked one marked */
const listUp = (page) => page.waitFor(() => {
  const d = [...document.querySelectorAll('[role="dialog"][aria-label="Playback speed"]')].find((x) => x.checkVisibility());
  if (!d || (d.closest('.vr-picker') || d).getAnimations({ subtree: true }).some((a) => a.playState === 'running')) return null;
  return [...d.querySelectorAll('[role="radiogroup"][aria-label="Playback speed"] [role="radio"]')].map((o) => (o.getAttribute('aria-checked') === 'true' ? '✓ ' : '') + o.textContent.trim());
}, { what: 'the Playback speed list at rest', timeout: 8000 });
const listGone = (page) => page.waitFor(() => !document.querySelector('[data-component="SpeedPicker"]'), { what: 'the speed list closed', timeout: 5000 });
const pick = (page, text) => tapIn(page, '[role="dialog"][aria-label="Playback speed"] [role="radio"]', new RegExp('^' + text.replace('.', '\\.') + '$'), { scope: 'doc' });
const turn = async (page, landscape) => {
  await page.s.send('Emulation.setDeviceMetricsOverride', landscape
    ? { width: 852, height: 393, deviceScaleFactor: 3, mobile: true, screenOrientation: { type: 'landscapePrimary', angle: 90 } }
    : { width: 393, height: 852, deviceScaleFactor: 3, mobile: true, screenOrientation: { type: 'portraitPrimary', angle: 0 } });
  await page.waitFor((l) => matchMedia('(orientation: landscape)').matches === l, { what: landscape ? 'landscape' : 'portrait', timeout: 5000 }, landscape);
  await page.frames(2);
};
/* the scrubber's right-hand label, and the end times it may show by the video:
 * what is left at its rate from a few seconds either side of now (a minute may turn) */
const END = PLAYER + ' button.scrubber__time--end';
const endLabel = (page) => page.eval((btn, sel) => {
  const b = document.querySelector(btn);
  const v = document.querySelector(sel + ' video');
  const box = b?.getBoundingClientRect();
  const at = Date.now() + (Math.max(0, v.duration - v.currentTime) / v.playbackRate) * 1000;
  const hm = (ms) => { const d = new Date(ms); return String(d.getHours()).padStart(2, '0') + ':' + String(d.getMinutes()).padStart(2, '0'); };
  return { text: b?.textContent.trim() ?? null, name: b?.getAttribute('aria-label') ?? null, w: box?.width ?? 0, h: box?.height ?? 0, may: [...new Set([-5000, 0, 5000].map((d) => 'ends ' + hm(at + d)))] };
}, END, PLAYER);
const showsEnd = (page, re) => page.waitFor((btn, src) => new RegExp(src).test(document.querySelector(btn)?.textContent.trim() || ''), { what: 'the end label ' + re, timeout: 5000 }, END, re.source);

test('phone speed: the first button of the video\'s tools lists the five speeds upright and sideways; a pick applies at once, holds into the next episode, and the player opens at Normal again', { app: 'phone', timeout: 120000 }, async (t) => {
  const { page, srv } = t;
  const w = srv.world;
  const nl = series(w, 'Northern Line');
  const e3 = ep(w, nl, 1, 3);
  const e4 = ep(w, nl, 1, 4);

  await bootPhone(t);
  await openTab(page, 'Shows');
  await tapIn(page, '.lib__grid .tile[role="button"]', new RegExp('^' + nl.Name));
  await page.waitFor(`/^Resume/.test((${top})()?.querySelector('.btn--primary')?.textContent.trim() || '') && !document.querySelector('.zoom-art') && !(${top})().getAnimations({ subtree: true }).some((a) => a.playState === 'running' && a.effect?.getTiming().iterations !== Infinity)`, { what: 'the show page at rest with Resume', timeout: 10000 });
  await directPlay(page);
  await tapIn(page, '.btn--primary', /^Resume/);
  await playing(page, e3.Name);

  await pauseWithControls(page);
  const s0 = await speed(page);
  assert.deepEqual([s0.rate, s0.def, s0.name, s0.text, s0.first], [1, 1, 'Playback speed: Normal', '1×', true], 'normal speed, first in the tools: ' + JSON.stringify(s0));
  assert(s0.w >= 44 && s0.h >= 44, 'a touch target of at least 44 pt: ' + JSON.stringify(s0));

  // upright: a sheet
  await tapIn(page, BTN, /^Playback speed/, { scope: 'doc' });
  assert.deepEqual(await listUp(page), ['0.5×', '0.75×', '✓ Normal', '1.25×', '1.5×']);
  assert(await page.eval(() => !!document.querySelector('[data-component="SpeedPicker"] .sheet')), 'upright the list is a sheet');
  await pick(page, '1.5×');
  await listGone(page);
  await controlsUp(page);
  const s1 = await speed(page);
  assert.deepEqual([s1.rate, s1.def, s1.name, s1.text], [1.5, 1.5, 'Playback speed: 1.5×', '1.5×'], 'the video and the button at 1.5×');

  // another episode is another source: the speed comes along
  await tapIn(page, PLAYER + ' .pport__chips .pchip', /^Episodes$/, { scope: 'doc' });
  await page.waitFor((name) => {
    const s = document.querySelector('[data-component="EpisodePicker"]');
    return !!s && s.getAnimations({ subtree: true }).every((a) => a.playState !== 'running') && [...s.querySelectorAll('.option')].some((o) => o.textContent.includes(name));
  }, { what: 'the Episodes sheet at rest with E4', timeout: 8000 }, e4.Name);
  await tapIn(page, '.vr-picker .option', new RegExp('^4 · ' + e4.Name), { scope: 'doc' });
  await playing(page, e4.Name);
  await pauseWithControls(page);
  const s2 = await speed(page);
  assert.deepEqual([s2.rate, s2.def, s2.text], [1.5, 1.5, '1.5×'], 'the next episode plays at 1.5×: ' + JSON.stringify(s2));

  // sideways: the same button first in the top bar's tools, the list a side panel
  await turn(page, true);
  try {
    await controlsUp(page);
    const s3 = await speed(page);
    assert.deepEqual([s3.text, s3.first], ['1.5×', true], 'sideways the button leads the top bar\'s tools: ' + JSON.stringify(s3));
    assert(await page.eval((btn) => !!document.querySelector(btn).closest('.player__tools'), BTN), 'in the top bar');
    await tapIn(page, BTN, /^Playback speed/, { scope: 'doc' });
    assert.deepEqual(await listUp(page), ['0.5×', '0.75×', 'Normal', '1.25×', '✓ 1.5×']);
    assert(await page.eval(() => !!document.querySelector('.panel[data-component="SpeedPicker"]')), 'sideways the list is the side panel');
    await pick(page, '0.75×');
    await listGone(page);
    const s4 = await speed(page);
    assert.deepEqual([s4.rate, s4.def, s4.name], [0.75, 0.75, 'Playback speed: 0.75×'], 'the video and the button at 0.75×');
  } finally {
    await turn(page, false);
  }

  // closed and opened again: normal speed
  await page.key('Escape', { settle: 100 });
  await page.waitFor((sel) => !document.querySelector(sel)?.checkVisibility(), { what: 'the player closed', timeout: 8000 }, PLAYER);
  await tapIn(page, '.btn--primary', /^(Resume|Play)/);
  await playing(page, '');
  const s5 = await speed(page);
  assert.deepEqual([s5.rate, s5.def, s5.name], [1, 1, 'Playback speed: Normal'], 'opened again: normal speed (was 0.75×)');
  await page.key('Escape', { settle: 100 });
});

test('phone speed: a tap on the time left shows when it ends at the playing speed, upright and sideways, and the choice is kept', { app: 'phone', timeout: 120000 }, async (t) => {
  const { page, srv } = t;
  const nl = series(srv.world, 'Northern Line');
  const e3 = ep(srv.world, nl, 1, 3);

  await bootPhone(t);
  await openTab(page, 'Shows');
  await tapIn(page, '.lib__grid .tile[role="button"]', new RegExp('^' + nl.Name));
  await page.waitFor(`/^Resume/.test((${top})()?.querySelector('.btn--primary')?.textContent.trim() || '') && !document.querySelector('.zoom-art') && !(${top})().getAnimations({ subtree: true }).some((a) => a.playState === 'running' && a.effect?.getTiming().iterations !== Infinity)`, { what: 'the show page at rest with Resume', timeout: 10000 });
  await directPlay(page);
  await tapIn(page, '.btn--primary', /^Resume/);
  await playing(page, e3.Name);
  await pauseWithControls(page);

  const l0 = await endLabel(page);
  assert(/^−\d+:\d\d/.test(l0.text) && / left\. Show when it ends$/.test(l0.name), 'time left by default: ' + JSON.stringify(l0));
  assert(l0.w >= 44 && l0.h >= 44, 'a touch target of at least 44 pt: ' + JSON.stringify(l0));
  await tapIn(page, END, /Show when it ends$/, { scope: 'doc' });
  await showsEnd(page, /^ends \d\d:\d\d$/);
  await controlsUp(page);
  const l1 = await endLabel(page);
  assert(l1.may.includes(l1.text) && l1.name === 'Ends at ' + l1.text.slice(5) + '. Show time left', 'the end at 1×: ' + JSON.stringify(l1));

  // at 1.5× it ends sooner
  await tapIn(page, BTN, /^Playback speed/, { scope: 'doc' });
  await listUp(page);
  await pick(page, '1.5×');
  await listGone(page);
  await controlsUp(page);
  const l2 = await endLabel(page);
  assert(l2.may.includes(l2.text) && l2.text !== l1.text, 'the end at 1.5×: ' + JSON.stringify({ l1, l2 }));

  // sideways: the other scrubber shows the end as well
  await turn(page, true);
  try {
    await controlsUp(page);
    const l3 = await endLabel(page);
    assert(l3.may.includes(l3.text) && l3.w >= 44 && l3.h >= 44, 'sideways the end, 44 pt: ' + JSON.stringify(l3));
  } finally {
    await turn(page, false);
  }

  // closed and opened again: still the end; a tap goes back to the time left
  await page.key('Escape', { settle: 100 });
  await page.waitFor((sel) => !document.querySelector(sel)?.checkVisibility(), { what: 'the player closed', timeout: 8000 }, PLAYER);
  await tapIn(page, '.btn--primary', /^(Resume|Play)/);
  await playing(page, '');
  await pauseWithControls(page);
  await showsEnd(page, /^ends \d\d:\d\d$/);
  await tapIn(page, END, /Show time left$/, { scope: 'doc' });
  await showsEnd(page, /^−\d+:\d\d/);
  assert.equal(await page.eval(() => localStorage.getItem('reel.endTime')), '0', 'time left is kept');
  await page.key('Escape', { settle: 100 });
});

test('phone speed: a trailer has no speed button, plays at normal speed and keeps the time left', { app: 'phone', fast: false, timeout: 60000 }, async (t) => {
  const { page, srv } = t;
  const w = srv.world;
  assert(srv.media.trailer, 'fixture trailer HLS (ffmpeg): ' + (srv.media.error || 'missing'));
  await bootPhone(t, { storage: { 'reel.endTime': '1' } });
  await openTab(page, 'Movies');
  await page.waitFor(() => document.querySelectorAll('.screen.lib .lib__grid .tile[role="button"]').length >= 12, { what: 'grid', timeout: 10000 });
  // a movie with a trailer whose tile is on screen (59-phone-trailer)
  const withTrailer = new Map(w.list('Movie').filter((m) => (m.RemoteTrailers || []).length).map((m) => [m.Name, m]));
  const name = await page.waitFor((names) => [...document.querySelectorAll('.screen.lib .lib__grid .tile[role="button"]')].find((el) => {
    const b = el.getBoundingClientRect();
    return names.includes(el.getAttribute('aria-label')) && el.checkVisibility() && b.top >= 0 && b.bottom <= innerHeight;
  })?.getAttribute('aria-label'), { what: 'a trailer movie on screen', timeout: 8000 }, [...withTrailer.keys()]);
  const movie = withTrailer.get(name);
  w.ml.trailers.set(/v=([\w-]{11})/.exec(movie.RemoteTrailers[0].Url)[1], {});
  await tapIn(page, '.lib__grid .tile[role="button"]', new RegExp('^' + movie.Name.replace(/[.*+?^${}()|[\]\\]/g, '\\$&') + '$'));
  await page.waitFor(`(${top})()?.querySelector('.detail__title')?.textContent.trim() === ${JSON.stringify(movie.Name)} && !document.querySelector('.zoom-art')`, { what: 'the movie page', timeout: 10000 });
  await tapIn(page, 'button, [role="button"]', /^Trailer$/);
  await page.waitFor(() => {
    const v = document.querySelector('video');
    return v && document.querySelector('.player')?.checkVisibility() && v.currentTime > 1 && !v.paused;
  }, { what: 'the trailer playing past 0:01', timeout: 20000 });
  await pauseWithControls(page);
  const s = await speed(page);
  assert.deepEqual([s.rate, s.def, s.name], [1, 1, null], 'no button, normal speed');
  const end = await page.eval(() => document.querySelector('.scrubber__time--end')?.textContent.trim() ?? '');
  assert(/^−\d+:\d\d$/.test(end), 'a trailer shows the time left although the end was chosen: ' + end);
  await page.key('Escape', { settle: 100 });
});
