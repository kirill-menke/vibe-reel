#!/usr/bin/env node
/* The TV screenshots kirill.es shows (demo/README.md): the TV app on the demo's
 * world — the library snapshot and its made-up watch state — served by the e2e
 * fakes in Node, as the TV app would see Jellyfin and reel-api, and driven with
 * the remote's keys in the e2e harness's headless Chrome.
 *
 *   node demo/tv-shots.mjs       → tv-home, tv-detail, tv-player, tv-search
 *                                  as 1280×720 WebP in $SHOTS_OUT (default $DEMO_DATA/tv-shots)
 *
 * Unlike the phone demo, playback here keeps the title's real file: the
 * player's OSD shows its real resolution, HDR and audio, and its chapters
 * (fetched for the PLAY title, read-only, like the still). The video is one
 * frame of that file at PLAY_AT, tone-mapped to SDR and held for the whole
 * runtime, so the OSD reads the film's own timeline. The artwork only the TV
 * asks for (title logos, full-size backdrops) comes from the real server too,
 * once. Nothing there changes: GET requests only. */
import { readFileSync, existsSync, mkdirSync, writeFileSync, cpSync } from 'node:fs';
import { execFileSync } from 'node:child_process';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { startFakeServer } from '../e2e/server/index.mjs';
import { launchChrome } from '../e2e/lib/chrome.mjs';
import { waitFocus, waitSplashGone, steer, kbType, sleep } from '../e2e/lib/tv.mjs';
import { addPending } from '../e2e/lib/world.mjs';
import { captureSettled, encodePng } from '../e2e/lib/visual.mjs';
import { createDemoWorld, DEMO_TOKEN, DEMO_USER } from './src/world.js';
import { applyDemoRoutes } from './src/routes.js';

const here = path.dirname(fileURLToPath(import.meta.url));
const repo = path.resolve(here, '..');
const DATA = path.resolve(process.env.DEMO_DATA || path.join(here, 'data'));
const WORK = path.join(DATA, 'tv-shots');
const OUT = path.resolve(process.env.SHOTS_OUT || WORK);
const DETAIL = process.env.DETAIL || 'Pulp Fiction';
const PLAY = process.env.PLAY || 'Chainsaw Man - The Movie: Reze Arc';
const PLAY_AT = Number(process.env.PLAY_AT || 1500); // 25:00, Reze in the café
const SEARCH = 'spi';
const DOWNLOADING = '569094'; // among its results: Spider-Man: Across the Spider-Verse
mkdirSync(path.join(WORK, 'img'), { recursive: true });

const lib = JSON.parse(readFileSync(path.join(DATA, 'library.json'), 'utf8'));
const media = JSON.parse(readFileSync(path.join(DATA, 'media/index.json'), 'utf8'));
const movie = (name) => {
  const it = lib.items.find((i) => i.Type === 'Movie' && i.Name === name);
  if (!it) throw new Error('no title ' + name);
  return it;
};
const detail = movie(DETAIL);
const play = movie(PLAY);

/* ---- the real server, read-only: logos, backdrops, the still and the chapters of PLAY ---- */
function env() {
  const out = {};
  for (const l of readFileSync(path.join(repo, '.env.local'), 'utf8').split('\n')) {
    const m = /^([A-Za-z_][A-Za-z0-9_]*)=(.*)$/.exec(l.trim());
    if (m) out[m[1]] = m[2];
  }
  return { ...out, ...process.env };
}
const E = env();
const creds = JSON.parse(readFileSync(path.join(repo, 'phone/.devcreds.json'), 'utf8'));
const auth = `MediaBrowser Client="VibeReel Demo Snapshot", Device="snapshot", DeviceId="${creds.deviceId || 'reel-chrome-dev'}", Version="1.0", Token="${creds.token}"`;
const jfGet = async (p) => {
  const r = await fetch(E.VITE_JELLYFIN_URL + p, { headers: { Authorization: auth } });
  if (!r.ok) throw new Error(`GET ${p} → ${r.status}`);
  return r;
};

const real = (await (await jfGet(`/Users/${creds.userId}/Items?Recursive=true&IncludeItemTypes=Movie,Series&EnableImageTypes=Logo`)).json()).Items;
const logos = new Map(real.filter((i) => i.ImageTags?.Logo).map((i) => [i.Id, i.ImageTags.Logo]));
for (const it of lib.items) {
  if (logos.has(it.Id)) it.ImageTags.Logo = logos.get(it.Id);
  else if (logos.has(it.SeriesId)) Object.assign(it, { ParentLogoItemId: it.SeriesId, ParentLogoImageTag: logos.get(it.SeriesId) });
}
const TV_ART = { Logo: 'maxWidth=800&quality=90&format=Webp', Backdrop: 'maxWidth=1920&quality=90&format=Webp' };
/* an image of the TV's own, fetched on first use; else the snapshot's */
async function artwork(id, type) {
  const own = path.join(WORK, 'img', `${id}-${type}.webp`);
  if (TV_ART[type] && !existsSync(own) && real.some((i) => i.Id === id)) {
    writeFileSync(own, Buffer.from(await (await jfGet(`/Items/${id}/Images/${type}?${TV_ART[type]}`)).arrayBuffer()));
  }
  return [own, path.join(DATA, 'img', `${id}-${type}.webp`)].find((f) => existsSync(f));
}

const still = path.join(WORK, `still-${play.Id}-${PLAY_AT}.mp4`);
if (!existsSync(still)) {
  const png = path.join(WORK, 'still.png');
  const url = `${E.VITE_JELLYFIN_URL}/Videos/${play.Id}/stream?static=true&api_key=${creds.token}`;
  const sdr = play.MediaSources[0].MediaStreams.some((s) => s.Type === 'Video' && s.VideoRange === 'HDR')
    ? 'zscale=t=linear:npl=100,format=gbrpf32le,zscale=p=bt709,tonemap=tonemap=mobius:param=0.4:desat=0,zscale=t=bt709:m=bt709:r=tv,'
    : '';
  execFileSync('ffmpeg', ['-v', 'error', '-y', '-ss', String(PLAY_AT), '-i', url, '-frames:v', '1', '-vf', sdr + 'scale=1920:-2:flags=lanczos,format=rgb24', png]);
  const run = Math.round(play.RunTimeTicks / 1e7);
  // 50 frames over exactly the runtime, all keyframes: seeking anywhere shows it at once
  execFileSync('ffmpeg', ['-v', 'error', '-y', '-loop', '1', '-framerate', `50/${run}`, '-i', png, '-frames:v', '50', '-c:v', 'libx264', '-preset', 'slow', '-crf', '16', '-g', '1', '-pix_fmt', 'yuv420p', '-movflags', '+faststart', still]);
}
const chapters = ((await (await jfGet(`/Users/${creds.userId}/Items/${play.Id}`)).json()).Chapters || []).map(({ StartPositionTicks, Name }) => ({ StartPositionTicks, Name }));

/* ---- the TV app, pointed at the fakes ---- */
const tvDir = path.join(WORK, 'tvdist');
const srv = await startFakeServer({ tvDir, spec: false, reelSpec: false });
execFileSync('npx', ['vite', 'build', '--outDir', tvDir, '--emptyOutDir'], {
  cwd: repo, stdio: ['ignore', 'ignore', 'inherit'],
  env: { ...process.env, VITE_JELLYFIN_URL: srv.urls.jf, VITE_MEDIALIB_URL: srv.urls.ml }
});
for (const d of ['ml', 'img']) cpSync(path.join(DATA, d), path.join(tvDir, d), { recursive: true }); // reel-api's posters

srv.world = createDemoWorld(lib, media, { base: srv.urls.tv + '/' });
srv.world.items.get(play.Id).Chapters = chapters;
applyDemoRoutes(srv, srv.routers, { playback: false });

const jf = srv.routers.jf;
const swap = (tpl, fn) => {
  jf.routes = jf.routes.filter((r) => !(r.tpl === tpl && (r.method === 'GET' || r.method === 'HEAD')));
  for (const m of ['GET', 'HEAD']) jf.add(m, tpl, fn);
};
const image = async (ctx) => {
  const f = await artwork(ctx.params.itemId.toLowerCase(), ctx.params.imageType);
  return f ? ctx.file(f, 'image/webp') : ctx.status(404, 'Image not found');
};
const stream = (ctx) => (ctx.params.itemId.toLowerCase() === play.Id ? ctx.file(still, 'video/mp4') : ctx.status(404, 'no file'));
swap('/Items/{itemId}/Images/{imageType}', image);
swap('/Items/{itemId}/Images/{imageType}/{imageIndex}', image);
swap('/Videos/{itemId}/stream.{container}', stream);
swap('/Videos/{itemId}/stream', stream);

/* ---- the shots ---- */
const browser = await launchChrome({ runDir: WORK, allowPorts: Object.values(srv.ports), picUrl: srv.urls.pic });
try {
  const page = await browser.newPage();
  await page.goto(srv.urls.tv + '/LICENSES.txt'); // on the app's origin, to sign in before it starts
  await page.eval((ls) => { for (const [k, v] of Object.entries(ls)) localStorage.setItem(k, v); }, {
    'reel.server': srv.urls.jf, 'reel.medialib': srv.urls.ml, 'reel.token': DEMO_TOKEN,
    'reel.userId': srv.world.user.Id, 'reel.userName': DEMO_USER, 'reel.deviceId': 'reel-demo-shots'
  });
  const shoot = async (name, { still = true } = {}) => {
    const png = path.join(WORK, name + '.png');
    if (still) writeFileSync(png, encodePng(await captureSettled(page, { k: 1, timeout: 30000 })));
    else await page.screenshot(png); // the player's clock never rests
    const out = path.join(OUT, name + '.webp');
    execFileSync('magick', [png, '-resize', '1280x720', '-quality', '80', '-define', 'webp:method=6', out]);
    console.log(out);
  };
  // the artwork gets its src only once it is decoded
  const backdrop = () => page.waitFor(() => [...document.querySelectorAll('.screen .backdrop img')].some((i) => i.src && i.complete && i.naturalWidth), { what: 'the artwork', timeout: 20000 });
  const open = async (it) => {
    await steer(page, 'tile-' + it.Id);
    await page.key('OK');
    await waitFocus(page, 'play');
  };

  await page.goto(srv.urls.tv + '/index.html');
  await waitSplashGone(page);
  await waitFocus(page, 'tab-home');
  await page.key('Down', { settle: 500 }); // the hero's button …
  await page.key('Down', { settle: 500 }); // … the first Continue Watching card
  await waitFocus(page, /^tile-/);
  await backdrop();
  await shoot('tv-home');

  await page.key('Up', { settle: 500 });
  await page.key('Up', { settle: 500 });
  await steer(page, 'tab-movies');
  await page.key('OK');
  await page.waitFor(() => document.querySelector('.screen .grid .tile'), { what: 'the Movies grid' });
  await open(detail);
  await backdrop();
  await shoot('tv-detail');

  addPending(srv.world, { type: 'movie', media_id: DOWNLOADING, progress: 0.43 });
  await page.key('Back');
  await waitFocus(page, 'tile-' + detail.Id);
  await steer(page, 'nav-search');
  await page.key('OK', { settle: 500 });
  await page.key('OK', { settle: 500 }); // the keyboard
  await kbType(page, SEARCH);
  await page.waitFor((id) => /43\s?%/.test(document.querySelector(`#search [data-focus="lk-movie-${id}"]`)?.textContent || ''), { what: 'the download among the results', timeout: 15000 }, DOWNLOADING);
  await shoot('tv-search');

  for (const f of ['q2', 'nav-search']) { // the keyboard folds, Search closes
    await page.key('Back');
    await waitFocus(page, f);
  }
  await open(play);
  await page.key('OK');
  await page.waitFor(() => { const v = document.querySelector('video'); return v.readyState > 2 && !v.paused && v.currentTime > 60; }, { what: 'the still playing', timeout: 15000 });
  await sleep(2500); // the loading card's fade
  await page.key('Down', { settle: 1200 }); // the OSD up
  await shoot('tv-player', { still: false });

  const bad = [...page.errors, ...browser.guard.blocked].filter((e) => !/status of 404/.test(e.text || ''));
  if (bad.length) console.error('the page reported:', bad);
} finally {
  await browser.close();
  await srv.close();
}
