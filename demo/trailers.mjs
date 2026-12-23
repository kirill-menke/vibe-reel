#!/usr/bin/env node
/* The demo's trailers (demo/README.md): every `trailers` entry of
 * $DEMO_DATA/library.json, fetched from YouTube with yt-dlp and encoded once
 * for the phone player: H.264 High 480p (CRF 28), AAC stereo 96 kb/s,
 * faststart MP4 — about 0.5 Mb/s, 6–10 MB a trailer.
 *
 *   node demo/trailers.mjs        → $DEMO_DATA/media/<item id>.mp4 + media/index.json
 *
 * Existing files are kept; index.json is rewritten from what is on disk
 * ({ "<item id>": { youtube, duration (s), width, height } }). */
import { readFileSync, writeFileSync, existsSync, mkdirSync, renameSync, readdirSync, unlinkSync } from 'node:fs';
import { execFileSync, spawn } from 'node:child_process';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const here = path.dirname(fileURLToPath(import.meta.url));
const OUT = path.resolve(process.env.DEMO_DATA || path.join(here, 'data'));
const MEDIA = path.join(OUT, 'media');
const TMP = path.join(OUT, 'yt');
mkdirSync(MEDIA, { recursive: true });
mkdirSync(TMP, { recursive: true });
const { trailers } = JSON.parse(readFileSync(path.join(OUT, 'library.json'), 'utf8'));

function run(cmd, args) {
  return new Promise((resolve, reject) => {
    const p = spawn(cmd, args, { stdio: ['ignore', 'ignore', 'pipe'] });
    let err = '';
    p.stderr.on('data', (d) => (err += d));
    p.on('close', (code) => (code === 0 ? resolve() : reject(new Error(`${cmd} exited ${code}: ${err.slice(-600)}`))));
  });
}

async function one(id, t) {
  const out = path.join(MEDIA, id + '.mp4');
  if (existsSync(out)) return;
  const base = path.join(TMP, t.youtube);
  let src = readdirSync(TMP).find((f) => f.startsWith(t.youtube + '.') && !f.endsWith('.part'));
  if (!src) {
    await run('yt-dlp', ['-q', '--no-warnings', '--no-playlist', '-f', 'bv*[height<=720]+ba/b[height<=720]/bv*+ba/b', '-o', base + '.%(ext)s', 'https://www.youtube.com/watch?v=' + t.youtube]);
    src = readdirSync(TMP).find((f) => f.startsWith(t.youtube + '.') && !f.endsWith('.part'));
  }
  await run('ffmpeg', ['-v', 'error', '-y', '-i', path.join(TMP, src), '-map', '0:v:0', '-map', '0:a:0',
    '-vf', 'scale=-2:480:flags=lanczos', '-c:v', 'libx264', '-preset', 'slow', '-crf', '28', '-profile:v', 'high', '-level', '4.0',
    '-pix_fmt', 'yuv420p', '-g', '72', '-c:a', 'aac', '-b:a', '96k', '-ac', '2', '-movflags', '+faststart', out + '.tmp.mp4']);
  renameSync(out + '.tmp.mp4', out);
  unlinkSync(path.join(TMP, src));
  console.log('ok', t.title);
}

const ids = Object.entries(trailers);
let i = 0;
const failed = [];
await Promise.all([0, 1, 2].map(async () => {
  while (i < ids.length) {
    const [id, t] = ids[i++];
    try {
      await one(id, t);
    } catch (e) {
      failed.push(t.title);
      console.error('FAILED', t.title, t.youtube, e.message);
    }
  }
}));

const index = {};
for (const [id, t] of ids) {
  const f = path.join(MEDIA, id + '.mp4');
  if (!existsSync(f)) continue;
  const p = JSON.parse(execFileSync('ffprobe', ['-v', 'error', '-select_streams', 'v:0', '-show_entries', 'stream=width,height:format=duration', '-of', 'json', f]));
  index[id] = { youtube: t.youtube, duration: Math.round(Number(p.format.duration) * 1000) / 1000, width: p.streams[0].width, height: p.streams[0].height };
}
writeFileSync(path.join(MEDIA, 'index.json'), JSON.stringify(index, null, 1));
console.log(`${Object.keys(index).length}/${ids.length} trailers in ${MEDIA}` + (failed.length ? `; failed: ${failed.join(', ')}` : ''));
