#!/usr/bin/env node
/* The phone app's stills on kirill.es (demo/README.md), from the built demo ($DEMO_OUT) in the
 * e2e harness's headless Chrome.
 *
 *   node demo/phone-shots.mjs     → phone-demo.webp   the live phone's poster: Home as the demo opens
 *                                   web-home.webp     the browser drawing's two panes, in their shape:
 *                                   web-player.webp   Home on SLIDE, and PLAY's trailer at PLAY_AT
 *                                   in $SHOTS_OUT (default $DEMO_DATA/phone-shots)
 *
 * Inter stands in for the iPhone's San Francisco. */
import { execFileSync } from 'node:child_process';
import { mkdirSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { preview } from 'vite';
import { launchChrome } from '../e2e/lib/chrome.mjs';

const here = path.dirname(fileURLToPath(import.meta.url));
const WORK = path.resolve(process.env.DEMO_DATA || path.join(here, 'data'), 'phone-shots');
const OUT = path.resolve(process.env.SHOTS_OUT || WORK);
const SLIDE = process.env.SLIDE || 'Peaky Blinders'; // one of the titles Home's hero shows
const PLAY = process.env.PLAY || 'Your Name.';
const PLAY_AT = Number(process.env.PLAY_AT || 20.6); // seconds into its trailer
const INTER = readFileSync(path.join(here, '../web/src/fonts/Inter-latin.woff2'), 'base64');
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
mkdirSync(WORK, { recursive: true });

const srv = await preview({ configFile: path.join(here, 'vite.config.js'), logLevel: 'error', preview: { host: '127.0.0.1', port: 8931 } });
const url = new URL(srv.resolvedUrls.local[0]);
const browser = await launchChrome({ runDir: WORK, allowPorts: [Number(url.port)], picUrl: url.origin });

const size = (page, width, height, scale) => page.s.send('Emulation.setDeviceMetricsOverride', {
  width, height, deviceScaleFactor: scale, mobile: true,
  screenOrientation: width < height ? { type: 'portraitPrimary', angle: 0 } : { type: 'landscapePrimary', angle: 90 }
});
async function open(query, width, height, scale) {
  const page = await browser.newPage({ mobile: true });
  await size(page, width, height, scale);
  await page.goto(url.href + 'index.html' + query);
  await page.waitFor(() => document.querySelectorAll('.tabbar__item').length === 4, { what: 'the demo', timeout: 20000 });
  await page.eval(async (font) => { document.fonts.add(await new FontFace('SF Pro Text', `url(data:font/woff2;base64,${font})`, { weight: '100 900' }).load()); }, INTER);
  await sleep(4000); // the hero's picture, its light and the logos; it moves on by itself after 7 s
  return page;
}
async function save(page, name, ...args) {
  const png = path.join(WORK, name + '.png');
  await page.screenshot(png);
  const out = path.join(OUT, name + '.webp');
  execFileSync('magick', [png, ...args, '-quality', '82', '-define', 'webp:method=6', out]);
  console.log(out);
}

try {
  const phone = await open('?frame', 393, 852, 3);
  await save(phone, 'phone-demo', '-resize', '590x1279!');

  /* 590 wide: the panes' shape, plus the tab bar's height, which is cut off again */
  const W = 590, H = 720;
  const pane = ['-crop', `${W * 2}x${632 * 2}+0+0`, '+repage', '-resize', '760x'];
  const page = await open('', W, H, 2);
  const slide = () => page.eval(() => [...document.querySelectorAll('.homehero__body')].find((b) => getComputedStyle(b).visibility !== 'hidden' && Number(getComputedStyle(b).opacity) > 0.9)?.querySelector('h1, .hero__title')?.textContent.trim());
  const touch = (type, x) => page.s.send('Input.dispatchTouchEvent', { type, touchPoints: x == null ? [] : [{ x, y: 230, id: 1 }] });
  for (let n = 0; (await slide()) !== SLIDE; n++) {
    if (n === 6) throw new Error('Home has no slide ' + SLIDE);
    await touch('touchStart', W - 60);
    for (let i = 1; i <= 10; i++) { await touch('touchMove', W - 60 - i * 40); await sleep(14); }
    await touch('touchEnd');
    await sleep(1600);
  }
  await sleep(1200);
  await save(page, 'web-home', ...pane);

  await page.eval((name) => {
    const it = [...window.__vrDemo.world.items.values()].find((i) => i.Name === name && i.Type === 'Movie');
    window.__router.push('detail', { id: it.Id, type: 'Movie' }, { animate: false });
  }, PLAY);
  await sleep(2000);
  await page.eval(() => [...document.querySelectorAll('.route')].filter((e) => e.checkVisibility()).at(-1).querySelector('.btn--primary').click());
  await page.waitFor(() => document.querySelector('video')?.currentTime > 0.3, { what: 'the trailer', timeout: 15000 });
  await size(page, 900, W, 2); // turned once: the player stops asking for it
  await sleep(1200);
  await size(page, W, H, 2);
  await sleep(1200);
  await page.eval((t) => { const v = document.querySelector('video'); v.pause(); v.currentTime = t; }, PLAY_AT);
  await sleep(1500);
  await page.eval(() => document.querySelector('video').play());
  await sleep(250); // its controls are still up
  await save(page, 'web-player', ...pane);
} finally {
  await browser.close();
  await srv.close();
}
