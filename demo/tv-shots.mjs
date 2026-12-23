#!/usr/bin/env node
/* The TV screenshots kirill.es shows (demo/README.md): the TV app on the demo's
 * world — the library snapshot and its made-up watch state — served by the e2e
 * fakes in Node, as the TV app would see Jellyfin and reel-api.
 *
 *   node demo/tv-shots.mjs            builds the TV app, starts the fakes, prints the page to open
 *
 * Open the printed shot.html at a 1280×720 viewport: it lays the TV app out at
 * 1920×1080 (what it is designed for) and scales it by ⅔, so a screenshot of
 * the page is the 1280×720 frame kirill.es uses. Drive it from the page's
 * console (frames[0] is the app), see the README for the three shots.
 *
 * Unlike the phone demo, playback here keeps the title's real file: the
 * player's OSD shows its real resolution, HDR and audio, and its chapters
 * (fetched for the PLAY title, read-only, like the still). The video is one
 * frame of that file at PLAY_AT, tone-mapped to SDR and held for the whole
 * runtime, so the OSD reads the film's own timeline. Every other title plays
 * its trailer. Nothing on the real server changes: GET requests only. */
import { readFileSync, existsSync, mkdirSync, writeFileSync, cpSync } from 'node:fs';
import { execFileSync } from 'node:child_process';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { startFakeServer } from '../e2e/server/index.mjs';
import { createDemoWorld, DEMO_TOKEN, DEMO_USER } from './src/world.js';
import { applyDemoRoutes } from './src/routes.js';

const here = path.dirname(fileURLToPath(import.meta.url));
const repo = path.resolve(here, '..');
const DATA = path.resolve(process.env.DEMO_DATA || path.join(here, 'data'));
const OUT = path.join(DATA, 'tv-shots');
const PLAY = process.env.PLAY || 'Chainsaw Man - The Movie: Reze Arc';
const PLAY_AT = Number(process.env.PLAY_AT || 1500); // 25:00, Reze in the café
const PORTS = { jf: 8781, ml: 8782, tv: 8783, phone: 8784, web: 8785, pic: 8791 }; // pic: the TV app's hard-coded picture service
mkdirSync(OUT, { recursive: true });

const lib = JSON.parse(readFileSync(path.join(DATA, 'library.json'), 'utf8'));
const media = JSON.parse(readFileSync(path.join(DATA, 'media/index.json'), 'utf8'));
const play = lib.items.find((i) => i.Name === PLAY);
if (!play) throw new Error('no title ' + PLAY);

/* ---- the real server, read-only: the still and the chapters of PLAY ---- */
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
const still = path.join(OUT, `still-${play.Id}-${PLAY_AT}.mp4`);
if (!existsSync(still)) {
  const png = path.join(OUT, 'still.png');
  const url = `${E.VITE_JELLYFIN_URL}/Videos/${play.Id}/stream?static=true&api_key=${creds.token}`;
  const sdr = play.MediaSources[0].MediaStreams.some((s) => s.Type === 'Video' && s.VideoRange === 'HDR')
    ? 'zscale=t=linear:npl=100,format=gbrpf32le,zscale=p=bt709,tonemap=tonemap=mobius:param=0.4:desat=0,zscale=t=bt709:m=bt709:r=tv,'
    : '';
  execFileSync('ffmpeg', ['-v', 'error', '-y', '-ss', String(PLAY_AT), '-i', url, '-frames:v', '1', '-vf', sdr + 'scale=1920:-2:flags=lanczos,format=rgb24', png]);
  const run = Math.round(play.RunTimeTicks / 1e7);
  // 50 frames over exactly the runtime, all keyframes: seeking anywhere shows it at once
  execFileSync('ffmpeg', ['-v', 'error', '-y', '-loop', '1', '-framerate', `50/${run}`, '-i', png, '-frames:v', '50', '-c:v', 'libx264', '-preset', 'slow', '-crf', '16', '-g', '1', '-pix_fmt', 'yuv420p', '-movflags', '+faststart', still]);
}
const auth = `MediaBrowser Client="VibeReel Demo Snapshot", Device="snapshot", DeviceId="${creds.deviceId || 'reel-chrome-dev'}", Version="1.0", Token="${creds.token}"`;
const real = await (await fetch(`${E.VITE_JELLYFIN_URL}/Users/${creds.userId}/Items/${play.Id}`, { headers: { Authorization: auth } })).json();
const chapters = (real.Chapters || []).map(({ StartPositionTicks, Name }) => ({ StartPositionTicks, Name }));

/* ---- the TV app, pointed at the fakes ---- */
const tvDir = path.join(OUT, 'tvdist');
execFileSync('npx', ['vite', 'build', '--outDir', tvDir, '--emptyOutDir'], {
  cwd: repo, stdio: ['ignore', 'ignore', 'inherit'],
  env: { ...process.env, VITE_JELLYFIN_URL: `http://127.0.0.1:${PORTS.jf}`, VITE_MEDIALIB_URL: `http://127.0.0.1:${PORTS.ml}` }
});
cpSync(path.join(DATA, 'ml'), path.join(tvDir, 'ml'), { recursive: true });

const srv = await startFakeServer({ ports: PORTS, tvDir, spec: false, reelSpec: false });
srv.world = createDemoWorld(lib, media, { base: `http://127.0.0.1:${PORTS.tv}/` });
const item = srv.world.items.get(play.Id);
item.Chapters = chapters;
applyDemoRoutes(srv, srv.routers, { playback: false });

const jf = srv.routers.jf;
const swap = (method, tpl, fn) => {
  jf.routes = jf.routes.filter((r) => !(r.tpl === tpl && r.method === method));
  jf.add(method, tpl, fn);
};
const image = (ctx) => {
  const f = path.join(DATA, 'img', `${ctx.params.itemId.toLowerCase()}-${ctx.params.imageType}.webp`);
  return existsSync(f) ? ctx.file(f, 'image/webp') : ctx.status(404, 'Image not found');
};
const stream = (ctx) => {
  const it = srv.world.items.get(ctx.params.itemId.toLowerCase());
  if (it?.Id === play.Id) return ctx.file(still, 'video/mp4');
  const t = srv.world.trailerOf(it);
  return t ? ctx.file(path.join(DATA, 'media', t.id + '.mp4'), 'video/mp4') : ctx.status(404, 'no file');
};
for (const m of ['GET', 'HEAD']) {
  swap(m, '/Items/{itemId}/Images/{imageType}', image);
  swap(m, '/Items/{itemId}/Images/{imageType}/{imageIndex}', image);
  swap(m, '/Videos/{itemId}/stream.{container}', stream);
  swap(m, '/Videos/{itemId}/stream', stream);
}

/* ---- the page to screenshot ---- */
const seed = {
  'reel.server': srv.urls.jf, 'reel.medialib': srv.urls.ml, 'reel.token': DEMO_TOKEN,
  'reel.userId': srv.world.user.Id, 'reel.userName': DEMO_USER, 'reel.deviceId': 'reel-demo-shots'
};
writeFileSync(path.join(tvDir, 'shot.html'), `<!doctype html><meta charset="utf-8"><title>TV shots</title>
<style>html,body{margin:0;background:#000;overflow:hidden}iframe{border:0;width:1920px;height:1080px;transform:scale(0.6666667);transform-origin:0 0}</style>
<script>localStorage.clear();for(const[k,v]of Object.entries(${JSON.stringify(seed)}))localStorage.setItem(k,v)</script>
<iframe src="index.html" allow="autoplay"></iframe>`);
console.log(`ready: ${srv.urls.tv}/shot.html (a 1280×720 viewport) — ${PLAY} plays its still at ${PLAY_AT}s; Ctrl-C stops`);
