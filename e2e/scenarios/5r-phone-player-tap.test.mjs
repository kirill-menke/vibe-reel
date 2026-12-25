/* Phone: a tap on the playing video shows the controls and never pauses, the
 * next one hides them, upright and sideways; the pause button pauses. (The
 * same promise for the desktop site open in a phone's browser:
 * 8p-web-touch-player.)
 *
 * The fake answers the phone with an HLS remux Chromium cannot play: every
 * PlaybackInfo answer is turned into a direct play of its progressive MP4 in
 * the page (`directPlay`, as 5n-phone-speed). */
import { test, assert } from '../lib/runner.mjs';
import { series } from '../lib/world.mjs';
import { sleep } from '../lib/page.mjs';
import { bootPhone, openTab, tapIn } from '../lib/phone.mjs';

const PLAYER = '[role="application"][aria-label="Video player"]';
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
/* the controls are up (or gone) and still, and whether the video is paused */
const controls = (page, up) => page.waitFor((sel, up) => {
  const c = document.querySelector(sel + ' [data-component="PlayerControls"]');
  return !!c && c.classList.contains('player__controls--hidden') === !up && c.getAnimations({ subtree: true }).every((a) => a.playState !== 'running');
}, { what: 'the controls ' + (up ? 'up' : 'gone'), timeout: 8000 }, PLAYER, up);
const paused = (page) => page.eval((sel) => document.querySelector(sel + ' video').paused, PLAYER);
const turn = async (page, landscape) => {
  await page.s.send('Emulation.setDeviceMetricsOverride', landscape
    ? { width: 852, height: 393, deviceScaleFactor: 3, mobile: true, screenOrientation: { type: 'landscapePrimary', angle: 90 } }
    : { width: 393, height: 852, deviceScaleFactor: 3, mobile: true, screenOrientation: { type: 'portraitPrimary', angle: 0 } });
  await page.waitFor((l) => matchMedia('(orientation: landscape)').matches === l, { what: landscape ? 'landscape' : 'portrait', timeout: 5000 }, landscape);
  await page.frames(2);
};

test('phone player: a tap on the video shows the controls without pausing, the next one hides them, upright and sideways', { app: 'phone', timeout: 90000 }, async (t) => {
  const { page, srv } = t;
  const nl = series(srv.world, 'Northern Line');
  await bootPhone(t);
  await openTab(page, 'Shows');
  await tapIn(page, '.lib__grid .tile[role="button"]', new RegExp('^' + nl.Name));
  await page.waitFor(`/^Resume/.test((${top})()?.querySelector('.btn--primary')?.textContent.trim() || '') && !document.querySelector('.zoom-art') && !(${top})().getAnimations({ subtree: true }).some((a) => a.playState === 'running' && a.effect?.getTiming().iterations !== Infinity)`, { what: 'the show page at rest with Resume', timeout: 10000 });
  await directPlay(page);
  await tapIn(page, '.btn--primary', /^Resume/);
  await page.waitFor((sel) => {
    const p = document.querySelector(sel);
    const v = p?.querySelector('video');
    return !!p?.checkVisibility() && !!v && v.readyState >= 2 && !v.paused && !p.querySelector('.vr-pload--show');
  }, { what: 'playing', timeout: 20000 }, PLAYER);

  for (const landscape of [false, true]) {
    const at = landscape ? ' sideways' : ' upright';
    await turn(page, landscape);
    await controls(page, false);
    // left of the middle, where the transport stands once the controls are up
    const p = await page.eval((sel) => {
      const r = document.querySelector(sel + ' video').getBoundingClientRect();
      return { x: r.left + r.width * 0.14, y: r.top + r.height * 0.4 };
    }, PLAYER);
    await page.tap(p.x, p.y);
    await controls(page, true);
    await sleep(700);   // past the double-tap window
    assert.equal(await paused(page), false, 'still playing after the first tap' + at);
    await page.tap(p.x, p.y);
    await controls(page, false);
    assert.equal(await paused(page), false, 'and after the second' + at);
    await sleep(500);
  }
});
