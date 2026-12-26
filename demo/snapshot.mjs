#!/usr/bin/env node
/* Snapshot of the real library for the demo build (demo/README.md).
 *
 *   node demo/snapshot.mjs                 → $DEMO_DATA (default demo/data)
 *   node demo/snapshot.mjs lists           reel-api's part alone (trending, Search's lists,
 *                                          news), around the library that is there
 *
 * Reads Jellyfin and reel-api as they are in .env.local (VITE_JELLYFIN_URL,
 * VITE_MEDIALIB_URL), signed in with phone/.devcreds.json. GET requests only:
 * nothing on the server changes (no play state, no sessions, no adds).
 *
 * Writes
 *   library.json   every movie, series, season, episode and credited person as
 *                  a Jellyfin BaseItemDto, cleaned of what must not be public:
 *                  file paths and release names, user data, server ids,
 *                  chapters and trickplay (the demo plays trailers, not files).
 *                  Plus `extras` (demo-only titles, from reel-api's metadata),
 *                  `trailers` (the YouTube trailer of every movie and series)
 *                  and reel-api's trending, charts and news.
 *   img/           one WebP per item and image type (<id>-<Type>.webp), sized
 *                  for a phone screen; ml/ the reel-api posters and fanart.
 * Existing images are kept (delete img/ to fetch them again). */
import { readFileSync, writeFileSync, existsSync, mkdirSync, readdirSync, rmSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { createHash } from 'node:crypto';

const here = path.dirname(fileURLToPath(import.meta.url));
const repo = path.resolve(here, '..');
const OUT = path.resolve(process.env.DEMO_DATA || path.join(here, 'data'));

/* Titles the demo has although Jellyfin doesn't: reel-api's lookup id and type. */
const EXTRAS = [{ type: 'movie', id: '106646' }]; // The Wolf of Wall Street (2013)
/* Trailers neither TMDB nor reel-api's search has, by title: YouTube ids. */
const TRAILERS = {
  'Avatar: The Last Airbender': 'ooVvH2IYz0w' // a fan-cut trailer of the 2005 series: none official exists
};

function env() {
  const out = {};
  const f = path.join(repo, '.env.local');
  if (existsSync(f)) for (const l of readFileSync(f, 'utf8').split('\n')) {
    const m = /^([A-Za-z_][A-Za-z0-9_]*)=(.*)$/.exec(l.trim());
    if (m) out[m[1]] = m[2];
  }
  return { ...out, ...process.env };
}
const E = env();
const JF = E.VITE_JELLYFIN_URL;
const ML = E.VITE_MEDIALIB_URL || (JF && JF.replace(/:\d+$/, ':8790'));
if (!JF) throw new Error('VITE_JELLYFIN_URL is not set (.env.local)');
const creds = JSON.parse(readFileSync(path.join(repo, 'phone/.devcreds.json'), 'utf8'));
const AUTH = `MediaBrowser Client="VibeReel Demo Snapshot", Device="snapshot", DeviceId="${creds.deviceId || 'reel-chrome-dev'}", Version="1.0", Token="${creds.token}"`;
const U = creds.userId;

async function get(base, p, { json = true } = {}) {
  for (let attempt = 0; ; attempt++) {
    try {
      const r = await fetch(base + p, { headers: { Authorization: AUTH } });
      if (!r.ok) throw Object.assign(new Error(`GET ${p} → ${r.status}`), { status: r.status });
      return json ? r.json() : Buffer.from(await r.arrayBuffer());
    } catch (e) {
      if (e.status === 404 || attempt >= 2) throw e;
      await new Promise((res) => setTimeout(res, 500 * (attempt + 1)));
    }
  }
}
const jf = (p) => get(JF, p);
const ml = (p) => get(ML, p);

/* run fn over items, n at a time */
async function pool(items, n, fn) {
  const out = new Array(items.length);
  let i = 0;
  await Promise.all(Array.from({ length: n }, async () => {
    while (i < items.length) {
      const k = i++;
      out[k] = await fn(items[k], k);
    }
  }));
  return out;
}

const gid = (...p) => createHash('md5').update(p.join(':')).digest('hex');

/* ---------------------------------------------------------------- cleaning */
const DROP = new Set([
  'Path', 'UserData', 'PlayAccess', 'CanDelete', 'CanDownload', 'LocalTrailerCount', 'SpecialFeatureCount',
  'DisplayPreferencesId', 'Trickplay', 'Chapters', 'LockedFields', 'LockData', 'EnableMediaSourceDisplay',
  'ChannelId', 'ChildCount', 'RecursiveItemCount', 'ParentArtItemId',
  'ParentArtImageTag', 'ImageTags', 'BackdropImageTags', 'ImageBlurHashes', 'ExtraIds', 'DateLastSaved',
  'DateLastRefreshed', 'Etag', 'LocationType', 'MediaStreams', 'PartCount', 'MediaSourceCount', 'HasSubtitles',
  // nothing in the apps reads these
  'ExternalUrls', 'GenreItems', 'Tags', 'SeriesStudio', 'AirDays', 'CriticRating',
  // the real server's id (the demo has its own: src/world.js)
  'ServerId'
]);
/* what an image type is stored at (the app asks for many sizes; the demo
 * service worker answers every size with this one) */
const SIZE = {
  Primary: { Movie: 'maxWidth=500', Series: 'maxWidth=500', Season: 'maxWidth=500', Episode: 'maxWidth=800', BoxSet: 'maxWidth=500' },
  Backdrop: 'maxWidth=1280',
  Thumb: 'maxWidth=800',
  Logo: 'maxWidth=800'
};

/* A stream title can be anything the file's author typed, release-group tags included
 * ("… x265 … -GROUP", "Encoded by …"), and Jellyfin puts it in front of the DisplayTitle
 * ("<Title> - Japanese - DTS-HD MA"). So a title stays only when every word is track
 * vocabulary; otherwise it becomes what it says generically (Commentary / SDH / Forced), or
 * goes — from the DisplayTitle too. */
const TRACK_WORD = /^(english|german|deutsch|french|spanish|italian|japanese|korean|chinese|mandarin|cantonese|portuguese|russian|polish|dutch|swedish|danish|norwegian|finnish|turkish|czech|hungarian|greek|hebrew|arabic|hindi|thai|british|american|latin|castilian|brazilian|european|canadian|full|forced|sdh|cc|hi|signs|songs|commentary|stereo|mono|surround|dts|dts-hd|dts-x|dts:x|ma|master|audio|truehd|atmos|dolby|digital|plus|dd|dd\+|ddp|ac3|ac-3|eac3|e-ac3|aac|he-aac|pcm|lpcm|flac|opus|srt|pgs|ass|ssa|vobsub|subtitles?|track|original|dub|dubbed|descriptive|description|trivia|stripped|and|\+|@|kbps|kb|s|khz|ch|channels?|\d+)$/i;
const RELEASE = /\b(x26[45]|web-?dl|web-?rip|blu-?ray|bdrip|remux|\d{3,4}p)\b|\.(19|20)\d\d\./i;
function safeTitle(t) {
  if (t.split(/[\s/,()[\]·.:]+/).filter(Boolean).every((w) => TRACK_WORD.test(w))) return t;
  if (/commentary/i.test(t)) return 'Commentary';
  if (/\bsdh\b/i.test(t)) return 'SDH';
  if (/forced/i.test(t)) return 'Forced';
  return null;
}
const STREAM_DROP = /^(Path|Comment|Localized\w+|TimeBase|Score|AudioSpatialFormat|IsOriginal|ColorTransfer|ColorPrimaries|ColorSpace|RefFrames|NalLengthSize|PixelFormat|IsAnamorphic|IsAVC|CodecTimeBase)$/;
function cleanStream(s) {
  const o = {};
  for (const [k, v] of Object.entries(s)) if (!STREAM_DROP.test(k)) o[k] = v;
  if (o.Title) {
    const safe = safeTitle(o.Title);
    if (safe !== o.Title && o.DisplayTitle?.includes(o.Title)) {
      const rest = o.DisplayTitle.replace(o.Title, '').replace(/^\s*-\s*/, '').replace(/\s*-\s*$/, '');
      o.DisplayTitle = safe ? (rest ? safe + ' - ' + rest : safe) : rest;
    }
    if (safe) o.Title = safe;
    else delete o.Title;
  }
  if (o.DisplayTitle && RELEASE.test(o.DisplayTitle)) delete o.DisplayTitle;
  return o;
}

function cleanSource(ms, it) {
  const o = { ...ms, Name: it.Name, Path: undefined, ETag: undefined, MediaAttachments: [] };
  delete o.Path;
  delete o.ETag;
  o.MediaStreams = (ms.MediaStreams || []).map(cleanStream);
  return o;
}

/* the images an item keeps: those we download (Primary, Backdrop 0, Thumb, Logo) */
function imageFields(it, raw) {
  const tags = {};
  for (const t of ['Primary', 'Thumb', 'Logo']) if (raw.ImageTags?.[t]) tags[t] = raw.ImageTags[t];
  const backdrops = raw.BackdropImageTags?.length ? [raw.BackdropImageTags[0]] : [];
  const hashes = {};
  for (const t of ['Primary', 'Thumb', 'Backdrop']) {
    const h = raw.ImageBlurHashes?.[t];
    const key = t === 'Backdrop' ? backdrops[0] : tags[t];
    if (h && key && h[key]) hashes[t] = { [key]: h[key] };
  }
  it.ImageTags = tags;
  it.BackdropImageTags = backdrops;
  it.ImageBlurHashes = hashes;
}

function clean(raw) {
  const it = {};
  for (const [k, v] of Object.entries(raw)) if (!DROP.has(k) && v !== undefined) it[k] = v;
  imageFields(it, raw);
  if (raw.MediaSources) it.MediaSources = raw.MediaSources.map((ms) => cleanSource(ms, raw));
  if (raw.People) it.People = raw.People.map(({ Name, Id, Role, Type, PrimaryImageTag, ImageBlurHashes }) => {
    const p = { Name, Id, Role, Type };
    if (PrimaryImageTag) {
      p.PrimaryImageTag = PrimaryImageTag;
      const h = ImageBlurHashes?.Primary?.[PrimaryImageTag];
      if (h) p.ImageBlurHashes = { Primary: { [PrimaryImageTag]: h } };
    }
    return p;
  });
  if (raw.Type === 'Movie' || raw.Type === 'Series') delete it.ParentId; // a library folder's id
  return it;
}

/* --------------------------------------------------------------- trailers */
/* The app's pickTrailer (src/lib/trailer.js; copied: that module imports the
 * player engine): an "Official Trailer" wins, then any trailer, then a teaser,
 * dubs last. */
function youtubeId(url) {
  const m = /(?:youtube\.com\/(?:watch\?(?:.*&)?v=|embed\/|v\/|shorts\/)|youtu\.be\/)([\w-]{11})/.exec(url || '');
  return m ? m[1] : null;
}
function pickTrailer(item) {
  let best = null;
  let bestScore = -Infinity;
  for (const t of item.RemoteTrailers || []) {
    const id = youtubeId(t.Url);
    if (!id) continue;
    const n = (t.Name || '').toLowerCase();
    let score = 0;
    if (/trailer/.test(n)) score += 4;
    if (/official/.test(n)) score += 1;
    if (/teaser/.test(n)) score += 2;
    if (/\bdub/.test(n)) score -= 3.5;
    if (score > bestScore) {
      best = id;
      bestScore = score;
    }
  }
  return best;
}

/* ----------------------------------------------------------------- images */
let fetched = 0;
async function saveImage(url, file) {
  if (existsSync(file)) return true;
  try {
    const buf = await get(JF, url, { json: false });
    writeFileSync(file, buf);
    fetched++;
    return true;
  } catch (e) {
    if (e.status === 404) return false;
    throw e;
  }
}

async function saveRemote(url, file, width = 342) {
  if (!url) return null;
  if (existsSync(file)) return true;
  // reel-api links TMDB/TVDB/IMDb artwork; Jellyfin's resizer isn't in the path, so ImageMagick is
  const r = await fetch(url);
  if (!r.ok) return null;
  const src = Buffer.from(await r.arrayBuffer());
  const { execFileSync } = await import('node:child_process');
  writeFileSync(file, execFileSync('magick', ['-', '-resize', `${width}x>`, '-quality', '78', 'webp:-'], { input: src, maxBuffer: 64 << 20 }));
  fetched++;
  return true;
}

/* --------------------------------------------------------------- reel-api */
/* Trending, Search's lists (the first 30 titles of each, 15 of a genre's), news and
 * the pages of trending titles; artwork saved locally (ml/), the URLs replaced by
 * file names. `items` is the demo's library: what it lacks gets a page of its own,
 * and the bell speaks of its shows only. */
async function reelApi(items) {
  const have = new Set(items.map((i) => (i.Type === 'Movie' ? 'movie:' + i.ProviderIds?.Tmdb : i.Type === 'Series' ? 'tv:' + i.ProviderIds?.Tvdb : '')));
  const used = new Set();
  const mlImg = async (url, key) => {
    if (!url) return null;
    const name = key.replace(/[^\w.-]/g, '_') + '.webp';
    const width = key.startsWith('fanart') ? 1280 : 300;
    if (!(await saveRemote(url, path.join(OUT, 'ml', name), width).catch(() => null))) return null;
    used.add(name);
    return name;
  };
  const shape = async (e) => ({ ...e, poster: await mlImg(e.poster, `poster-${e.type}-${e.id}`) });
  const trending = {};
  for (const type of ['movie', 'tv']) trending[type] = await pool((await ml(`/api/trending?type=${type}`)).results, 6, shape);
  const { categories } = await ml('/api/charts');
  const charts = { categories, entries: {} };
  for (const c of categories) {
    const full = await ml(`/api/charts/${c.key}`);
    for (const s of full.sections || []) s.results = await pool(s.results.slice(0, c.group === 'genre' ? 15 : 30), 6, shape);
    charts.entries[c.key] = full;
    c.count = (full.sections || []).reduce((n, s) => n + s.results.length, 0);
    c.posters = (await pool(c.posters || [], 3, (u, i) => mlImg(u, `cat-${c.key}-${i}`))).filter(Boolean);
  }
  const news = await ml('/api/news');
  news.items = news.items.filter((n) => have.has('tv:' + n.media_id));
  for (const n of news.items) {
    n.poster = await mlImg(n.poster, `poster-tv-${n.media_id}`);
    n.fanart = await mlImg(n.fanart, `fanart-tv-${n.media_id}`);
  }
  const metadata = {};
  await pool([...trending.movie, ...trending.tv].filter((e) => !have.has(e.type + ':' + e.id)), 4, async (e) => {
    try {
      const m = await ml(`/api/metadata/${e.type}/${e.id}`);
      m.poster = e.poster;
      m.fanart = await mlImg(m.fanart, `fanart-${e.type}-${e.id}`);
      metadata[e.type + ':' + e.id] = m;
    } catch {}
  });
  for (const f of readdirSync(path.join(OUT, 'ml'))) if (!used.has(f)) rmSync(path.join(OUT, 'ml', f)); // an earlier snapshot's
  return { trending, charts, news, metadata };
}

/* ------------------------------------------------------------------- main */
mkdirSync(path.join(OUT, 'img'), { recursive: true });
mkdirSync(path.join(OUT, 'ml'), { recursive: true });

if (process.argv[2] === 'lists') {
  const lib = JSON.parse(readFileSync(path.join(OUT, 'library.json'), 'utf8'));
  lib.ml = await reelApi(lib.items);
  writeFileSync(path.join(OUT, 'library.json'), JSON.stringify(lib));
  console.log(`lists: ${lib.ml.charts.categories.length}, trending ${lib.ml.trending.movie.length} + ${lib.ml.trending.tv.length}, news ${lib.ml.news.items.length}, ${fetched} pictures fetched now`);
  process.exit(0);
}

const FIELDS = 'Overview,Genres,People,Studios,Taglines,ProviderIds,RemoteTrailers,MediaSources,DateCreated,PremiereDate,ProductionYear,OfficialRating,CommunityRating,CriticRating,RunTimeTicks,Status,EndDate,ImageBlurHashes,SeriesStudio,OriginalTitle,SortName,AirTime,AirDays';
const top = (await jf(`/Users/${U}/Items?Recursive=true&IncludeItemTypes=Movie,Series&SortBy=SortName`)).Items;
console.log(`library: ${top.filter((i) => i.Type === 'Movie').length} movies, ${top.filter((i) => i.Type === 'Series').length} series`);

const raws = [];
await pool(top, 6, async (t) => raws.push(await jf(`/Users/${U}/Items/${t.Id}`)));
for (const s of raws.filter((i) => i.Type === 'Series')) {
  const seasons = (await jf(`/Shows/${s.Id}/Seasons?userId=${U}&Fields=${FIELDS}`)).Items;
  for (const se of seasons) {
    raws.push(await jf(`/Users/${U}/Items/${se.Id}`));
    const eps = (await jf(`/Shows/${s.Id}/Episodes?userId=${U}&seasonId=${se.Id}`)).Items;
    await pool(eps, 6, async (e) => raws.push(await jf(`/Users/${U}/Items/${e.Id}`)));
  }
}

const items = raws.map(clean);
const byId = new Map(items.map((i) => [i.Id, i]));

/* People: everyone credited on a movie, series or episode */
/* People: everyone credited on a movie or series. An episode keeps only those
 * (the series' regulars): its guest stars would be thousands of photos. */
const personIds = new Set();
for (const it of items) if (it.Type === 'Movie' || it.Type === 'Series') for (const p of it.People || []) personIds.add(p.Id);
for (const it of items) if (it.People && it.Type !== 'Movie' && it.Type !== 'Series') it.People = it.People.filter((p) => personIds.has(p.Id));
console.log(`people: ${personIds.size}`);
const people = (await pool([...personIds], 8, async (id) => {
  try {
    return await jf(`/Users/${U}/Items/${id}`);
  } catch (e) {
    if (e.status === 404) return null;
    throw e;
  }
})).filter(Boolean).map((p) => {
  const o = clean(p);
  const KEEP = ['Name', 'Id', 'ServerId', 'Type', 'SortName', 'Overview', 'PremiereDate', 'EndDate', 'ProductionYear', 'ProductionLocations', 'ProviderIds', 'ImageTags', 'BackdropImageTags', 'ImageBlurHashes', 'IsFolder', 'MediaType'];
  return Object.fromEntries(KEEP.filter((k) => o[k] !== undefined).map((k) => [k, o[k]]));
});
for (const p of people) byId.set(p.Id, p);

/* Images: Primary, Backdrop 0, Thumb and Logo of every item, the Primary of every person */
const jobs = [];
for (const it of items) {
  const prim = SIZE.Primary[it.Type] || 'maxWidth=500';
  if (it.ImageTags.Primary) jobs.push([it, 'Primary', `/Items/${it.Id}/Images/Primary?${prim}&quality=82&format=Webp`]);
  if (it.BackdropImageTags[0]) jobs.push([it, 'Backdrop', `/Items/${it.Id}/Images/Backdrop/0?${SIZE.Backdrop}&quality=78&format=Webp`]);
  if (it.ImageTags.Thumb) jobs.push([it, 'Thumb', `/Items/${it.Id}/Images/Thumb?${SIZE.Thumb}&quality=80&format=Webp`]);
  if (it.ImageTags.Logo) jobs.push([it, 'Logo', `/Items/${it.Id}/Images/Logo?${SIZE.Logo}&quality=90&format=Webp`]);
}
for (const p of people) if (p.ImageTags.Primary) jobs.push([p, 'Primary', `/Items/${p.Id}/Images/Primary?maxHeight=280&quality=76&format=Webp`]);
const missing = [];
await pool(jobs, 8, async ([it, type, url]) => {
  const ok = await saveImage(url, path.join(OUT, 'img', `${it.Id}-${type}.webp`));
  if (!ok) missing.push([it, type]);
});
for (const [it, type] of missing) {
  if (type === 'Backdrop') it.BackdropImageTags = [];
  else delete it.ImageTags[type];
  delete it.ImageBlurHashes[type];
}
// a credit keeps its photo only when the person's image exists
for (const it of items) for (const p of it.People || []) if (!byId.get(p.Id)?.ImageTags?.Primary) {
  delete p.PrimaryImageTag;
  delete p.ImageBlurHashes;
}
console.log(`images: ${jobs.length - missing.length} (${fetched} fetched now), ${missing.length} missing`);

/* Trailers: TMDB's list on the item for a movie (and a series that has one),
 * reel-api's YouTube search for the rest */
const trailers = {};
for (const it of items.filter((i) => i.Type === 'Movie' || i.Type === 'Series')) {
  let yt = TRAILERS[it.Name] || pickTrailer(it);
  if (!yt && it.Type === 'Series' && it.ProviderIds?.Tvdb) {
    try {
      yt = (await ml(`/api/metadata/tv/${it.ProviderIds.Tvdb}/trailer`)).trailer;
    } catch {}
  }
  if (yt) trailers[it.Id] = { youtube: yt, title: it.Name };
  else console.warn(`no trailer: ${it.Type} ${it.Name}`);
}

/* Demo-only titles: a Jellyfin-shaped movie from reel-api's metadata */
const extras = [];
for (const x of EXTRAS) {
  const m = await ml(`/api/metadata/${x.type}/${x.id}`);
  const id = gid('demo-extra', x.type, x.id);
  const tag = (k) => gid('tag', id, k).slice(0, 32);
  const year = m.year;
  const it = {
    Name: m.title, OriginalTitle: m.title, Id: id, SortName: m.title.replace(/^(the|a|an) /i, '').toLowerCase(),
    Type: 'Movie', IsFolder: false, MediaType: 'Video', ProductionYear: year,
    PremiereDate: `${year}-12-25T00:00:00.0000000Z`, DateCreated: '2026-11-01T20:00:00.0000000Z',
    RunTimeTicks: m.runtime_min * 60 * 10_000_000, Overview: m.overview, Genres: m.genres,
    CommunityRating: m.rating, OfficialRating: m.certification, ProviderIds: { Tmdb: x.id },
    RemoteTrailers: m.trailer ? [{ Url: 'https://www.youtube.com/watch?v=' + m.trailer, Name: 'Official Trailer' }] : [],
    People: [], Studios: [], Taglines: [], Container: 'mkv',
    ImageTags: { Primary: tag('Primary') }, BackdropImageTags: [tag('Backdrop')], ImageBlurHashes: {}
  };
  await saveRemote(m.poster, path.join(OUT, 'img', `${id}-Primary.webp`), 500);
  await saveRemote(m.fanart, path.join(OUT, 'img', `${id}-Backdrop.webp`), 1280);
  // a plausible file for the tech grid: the most common one in the library
  const model = items.find((i) => i.Type === 'Movie' && i.MediaSources?.[0]?.MediaStreams.some((s) => s.VideoRangeType === 'DOVIWithHDR10'));
  if (model) it.MediaSources = [{ ...structuredClone(model.MediaSources[0]), Id: id, Name: m.title, RunTimeTicks: it.RunTimeTicks }];
  extras.push(it);
  if (m.trailer) trailers[id] = { youtube: m.trailer, title: m.title };
}

const library = {
  snapshot: new Date().toISOString(),
  items: [...items, ...extras],
  people,
  trailers,
  ml: await reelApi([...items, ...extras])
};
writeFileSync(path.join(OUT, 'library.json'), JSON.stringify(library));
console.log(`wrote ${path.join(OUT, 'library.json')}: ${library.items.length} items, ${people.length} people, ${Object.keys(trailers).length} trailers`);
