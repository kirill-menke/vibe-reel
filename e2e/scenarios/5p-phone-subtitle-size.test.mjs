/* Phone: subtitle size. The player's Audio & Subtitles sheet is the one place
 * that sets it: with a subtitle on, its Subtitles tab ends with a Size row
 * (− / value / +) in steps of 10 %, the player's cues scale with it at once,
 * and the size stays for the next title. Settings has no Size row.
 * (phone/src/player/TrackPanel.svelte nudgeSize, Player.svelte --sub-scale,
 * src/lib/settings.svelte.js subSize)
 *
 * The fake answers the phone with an HLS remux Chromium cannot play: every
 * PlaybackInfo answer is turned into a direct play of its progressive MP4
 * (`directPlay`, as 5n-phone-speed). UI-agnostic: accessible names, the row's
 * text, the player's custom property and the stored setting. */
import { test, assert } from '../lib/runner.mjs';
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
const playing = (page) => page.waitFor((sel) => {
  const p = document.querySelector(sel);
  const v = p?.querySelector('video');
  return !!p?.checkVisibility() && !!v && v.readyState >= 2 && !v.paused && !p.querySelector('.vr-pload--show');
}, { what: 'playing', timeout: 20000 }, PLAYER);
/* the sheet's Subtitles tab at rest */
const subsUp = (page) => page.waitFor(() => {
  const s = document.querySelector('[data-component="TrackPicker"]');
  return !!s && s.getAnimations({ subtree: true }).every((a) => a.playState !== 'running') && !!s.querySelector('[role="radiogroup"][aria-label="Subtitles"]');
}, { what: 'the Subtitles tab at rest', timeout: 8000 });
/* the Size row as the eye and the finger meet it, and what the player draws with */
const size = (page) => page.eval((sel) => {
  const row = [...document.querySelectorAll('[data-component="TrackPicker"] .vr-adjust')].find((r) => r.querySelector('.vr-adjust__l')?.textContent.trim() === 'Size');
  /* the touch target, not the drawn circle: does a tap 21 pt from the centre, each way, still land on the button? */
  const box = (n) => {
    const el = row?.querySelector(`button[aria-label="${n}"]`);
    const b = el?.getBoundingClientRect();
    if (!b) return null;
    const x = b.left + b.width / 2, y = b.top + b.height / 2;
    return [[x - 21, y], [x + 21, y], [x, y - 21], [x, y + 21]].every(([px, py]) => document.elementFromPoint(px, py)?.closest('button') === el);
  };
  return {
    value: row?.querySelector('.vr-adjust__v')?.textContent.trim() ?? null,
    smaller: box('Smaller subtitles'), bigger: box('Bigger subtitles'),
    scale: document.querySelector(sel)?.style.getPropertyValue('--sub-scale') ?? null,
    stored: JSON.parse(localStorage.getItem('reel.settings') || '{}').subSize ?? null
  };
}, PLAYER);
const valueIs = (page, v) => page.waitFor((v) => [...document.querySelectorAll('[data-component="TrackPicker"] .vr-adjust__v')].some((e) => e.textContent.trim() === v), { what: 'Size reads ' + v, timeout: 5000 }, v);
/* the subtitles chip under the video (its text is the track, or "Subtitles off") */
const openSubs = async (page) => {
  await tapIn(page, PLAYER + ' .pport__chips .pchip', /^(?!Audio$|Quality$|Chapters$|Episodes$)/, { scope: 'doc' });
  await subsUp(page);
};
const pickSub = async (page) => {
  if (await page.eval(() => !!document.querySelector('[data-component="TrackPicker"] button[aria-label="Bigger subtitles"]'))) return;
  await tapIn(page, '[data-component="TrackPicker"] [role="radiogroup"][aria-label="Subtitles"] [role="radio"]', /^English/, { scope: 'doc' });
};
const closePlayer = async (page) => {
  for (let i = 0; i < 3 && (await page.eval((sel) => !!document.querySelector(sel)?.checkVisibility(), PLAYER)); i++) await page.key('Escape', { settle: 400 });
  await page.waitFor((sel) => !document.querySelector(sel)?.checkVisibility(), { what: 'the player closed', timeout: 8000 }, PLAYER);
};

test('phone subtitle size: the player\'s Subtitles tab sets it in 10 % steps with 44 pt buttons, the cues follow at once, and the next title keeps it', { app: 'phone', timeout: 120000 }, async (t) => {
  const { page } = t;
  await bootPhone(t);
  await openTab(page, 'Movies');
  await tapIn(page, '.lib__grid .tile[role="button"]', /^The Silent Harbor/);
  await page.waitFor(`/^(Play|Resume)/.test((${top})()?.querySelector('.btn--primary')?.textContent.trim() || '') && !document.querySelector('.zoom-art') && !(${top})().getAnimations({ subtree: true }).some((a) => a.playState === 'running' && a.effect?.getTiming().iterations !== Infinity)`, { what: 'the movie page at rest', timeout: 10000 });
  await directPlay(page);
  await tapIn(page, '.btn--primary', /^(Play|Resume)/);
  await playing(page);

  await openSubs(page);
  await pickSub(page);
  await valueIs(page, '100 %');
  const s0 = await size(page);
  assert.deepEqual([s0.value, s0.scale], ['100 %', '1'], 'a subtitle on: Size at 100 %, the cues unscaled: ' + JSON.stringify(s0));
  assert(s0.smaller === true && s0.bigger === true, 'both buttons take a tap 21 pt from their centre (a 44 pt target): ' + JSON.stringify(s0));

  await tapIn(page, '[data-component="TrackPicker"] button', /^Bigger subtitles$/, { scope: 'doc' });
  await tapIn(page, '[data-component="TrackPicker"] button', /^Bigger subtitles$/, { scope: 'doc' });
  await valueIs(page, '120 %');
  await tapIn(page, '[data-component="TrackPicker"] button', /^Smaller subtitles$/, { scope: 'doc' });
  await valueIs(page, '110 %');
  const s1 = await size(page);
  assert.deepEqual([s1.scale, s1.stored], ['1.1', 110], 'the player draws at 110 % and the size is kept: ' + JSON.stringify(s1));

  await closePlayer(page);
  await tapIn(page, '.btn--primary', /^(Play|Resume)/);
  await playing(page);
  await openSubs(page);
  await pickSub(page);
  await valueIs(page, '110 %');
  const s2 = await size(page);
  assert.deepEqual([s2.value, s2.scale], ['110 %', '1.1'], 'opened again: still 110 %: ' + JSON.stringify(s2));
  await closePlayer(page);
});
