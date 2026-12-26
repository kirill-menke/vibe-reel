#!/usr/bin/env node
/* The upright picture each title of the demo opens on (demo/README.md).
 *
 *   node demo/upright.mjs                 → $DEMO_DATA/img/<id>-Upright.webp
 *                                           and `upright` in library.json: whose there is one of
 *
 * The app's own code chooses (phone/src/lib/keyart.svelte.js: candidates, score), from what
 * Jellyfin lists for the title, as it does on a real iPhone. GET requests only. The snapshot can be
 * older than the server's library, so a title is found by its TMDB id, not by its item's.
 * PICKS overrules it. Existing pictures are kept (delete one to choose again). */
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { execFileSync } from 'node:child_process';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { createServer } from 'vite';

const here = path.dirname(fileURLToPath(import.meta.url));
const repo = path.resolve(here, '..');
const DATA = path.resolve(process.env.DEMO_DATA || path.join(here, 'data'));
const WIDTH = 1000; // a 3x iPhone shows 1179, the frame on kirill.es at most 786

/* By title, TMDB's file: for one the server doesn't have, or a choice that doesn't suit a public page. */
const PICKS = {
  'The Lord of the Rings: The Return of the King': '/bF5zy7sK6NjahI8sINu0Hwj0BtO.jpg',
  'The Wolf of Wall Street': '/uutxsGjxZfZhGCp9IjoR1PNXDZh.jpg',
  'American Beauty': '/YBY5RUMYMKkvG9hniYVKVvCq8C.jpg',
  'A Clockwork Orange': '/mYRYX8NbBNtYMEv6kNsRwh1ap5Y.jpg',
  'The SpongeBob SquarePants Movie': '/x54tIfnGpIYbDt4GsJ0E5XjQeGq.jpg' // the first one has lettering after all
};

const env = Object.fromEntries(readFileSync(path.join(repo, '.env.local'), 'utf8').split('\n').filter((l) => /^\w+=/.test(l)).map((l) => [l.slice(0, l.indexOf('=')), l.slice(l.indexOf('=') + 1).trim()]));
const JF = process.env.VITE_JELLYFIN_URL || env.VITE_JELLYFIN_URL;
const creds = JSON.parse(readFileSync(path.join(repo, 'phone/.devcreds.json'), 'utf8'));
const jf = async (p) => {
  const r = await fetch(JF + p, { headers: { Authorization: `MediaBrowser Client="VibeReel Demo Snapshot", Device="snapshot", DeviceId="${creds.deviceId || 'reel-chrome-dev'}", Version="1.0", Token="${creds.token}"` } });
  if (!r.ok) throw new Error(`GET ${p} → ${r.status}`);
  return r.json();
};
const picture = async (url) => {
  const r = await fetch(url);
  if (!r.ok) throw new Error(`GET ${url} → ${r.status}`);
  return Buffer.from(await r.arrayBuffer());
};
const magick = (input, ...args) => execFileSync('magick', ['-', ...args], { input, maxBuffer: 64 << 20 });

/* the app's module reads its settings when it loads: an empty browser's */
globalThis.location ??= /** @type {any} */ (new URL('http://127.0.0.1/'));
globalThis.localStorage ??= /** @type {any} */ ({ getItem: () => null, setItem() {}, removeItem() {} });
const vite = await createServer({ configFile: path.join(repo, 'phone/vite.config.js'), appType: 'custom', logLevel: 'error', server: { middlewareMode: true, hmr: false, ws: false }, optimizeDeps: { noDiscovery: true } });
const { candidates, score } = await vite.ssrLoadModule('/src/lib/keyart.svelte.js');
await vite.close();

const lib = JSON.parse(readFileSync(path.join(DATA, 'library.json'), 'utf8'));
const titles = lib.items.filter((i) => i.Type === 'Movie' || i.Type === 'Series');
const key = (i) => i.Type + ':' + i.ProviderIds?.Tmdb;
const server = new Map((await jf(`/Items?userId=${creds.userId}&Recursive=true&IncludeItemTypes=Movie,Series&Fields=ProviderIds`)).Items.map((i) => [key(i), i.Id]));

const upright = [];
for (const it of titles) {
  const file = path.join(DATA, 'img', it.Id + '-Upright.webp');
  if (!existsSync(file)) {
    let url = PICKS[it.Name] && 'https://image.tmdb.org/t/p/original' + PICKS[it.Name];
    const id = server.get(key(it));
    if (!url && id) {
      const list = candidates((await jf(`/Items/${id}/RemoteImages?type=Primary&providerName=TheMovieDb`)).Images);
      const seen = await Promise.all(list.map(async (im, n) => score(im, magick(await picture(im.Url.replace('/original/', '/w92/')), '-resize', '24x36!', '-depth', '8', 'rgba:-'), n)));
      url = list[seen.indexOf(Math.max(...seen))]?.Url;
    }
    if (!url) {
      console.warn(`none: ${it.Name}`);
      continue;
    }
    writeFileSync(file, magick(await picture(url.replace('/original/', '/w1280/')), '-resize', WIDTH + 'x', '-quality', '78', 'webp:-'));
    console.log(`${it.Name}: ${url.split('/').pop()}`);
  }
  upright.push(it.Id);
}
lib.upright = upright;
writeFileSync(path.join(DATA, 'library.json'), JSON.stringify(lib));
console.log(`${upright.length} of ${titles.length} titles have an upright picture`);
