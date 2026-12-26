/* The demo's world: the e2e fakes' in-memory state (e2e/server/seed.mjs's
 * createWorld shape), filled from the library snapshot (demo/snapshot.mjs)
 * instead of synthetic titles, with a made-up watch state for one account.
 *
 * Runs in the browser (demo/src/fake.js) and in Node (the README screenshots,
 * tools/readme-shots), so it touches neither the DOM nor the file system:
 * `lib` is library.json, `media` is media/index.json, `base` the URL prefix
 * the artwork is served under. */
import { gid, TICKS } from '../../e2e/server/seed.mjs';

const DAY = 86_400_000;
const HOUR = 3_600_000;
export const DEMO_TOKEN = 'vibereel-demo-token';
export const DEMO_USER = 'Kirill';

/* Continue Watching, most recent first: title → fraction watched. The first is
 * the Home hero. */
const RESUME = [
  ['No Country for Old Men', 0.46],
  ['American Beauty', 0.31],
  ['Chainsaw Man - The Movie: Reze Arc', 0.58],
  ['Pulp Fiction', 0.55],
  ['Memento', 0.61],
  ['The Wolf of Wall Street', 0.22]
];
/* Series watched up to (and including) season/episode: Next Up is the one after. */
const WATCHED_TO = [
  ['Succession', 1, 10],
  ['Silo', 1, 4],
  ['The White Lotus', 1, 6],
  ['MINDHUNTER', 1, 3],
  ['Mad Men', 1, 7],
  ['Avatar: The Last Airbender', 1, 12]
];
const WATCHED_MOVIES = ['Casablanca', 'The Departed', 'Gladiator', 'The Truman Show', 'Ratatouille', 'Spider-Man: Into the Spider-Verse', 'Your Name.', 'Léon: The Professional', 'The Usual Suspects', 'Get Out'];

/** @param {any} lib library.json @param {Record<string, {youtube: string, duration: number, width: number, height: number}>} media media/index.json @param {{ base: string, now?: number }} opts */
export function createDemoWorld(lib, media, { base, now = Date.now() }) {
  const iso = (ms) => new Date(ms).toISOString().replace(/\.\d+Z$/, '.0000000Z');
  const date = (ms) => new Date(ms).toISOString().slice(0, 10);
  const serverId = gid('vibereel-demo-server');

  const world = {
    now,
    serverId,
    serverName: 'VibeReel Demo',
    version: '12.1.0',
    users: new Map(),
    tokens: new Map(),
    items: new Map(),
    userData: new Map(),
    segments: new Map(),
    pic: { current: 'filmMaker', modes: ['filmMaker', 'cinema', 'standard', 'vivid', 'expert1'] },
    quickConnect: new Map(),
    quickConnectEnabled: false,
    sessions: [],
    playSessions: new Map(),
    streamShape: null,
    media,
    ml: {},
    byName(type, name) {
      for (const it of world.items.values()) if (it.Type === type && it.Name === name) return it;
      return null;
    },
    list(type) {
      return [...world.items.values()].filter((it) => it.Type === type);
    },
    /* the trailer that plays for an item: a movie's own, an episode's series' */
    trailerOf(it) {
      if (!it) return null;
      const owner = it.Type === 'Episode' || it.Type === 'Season' ? it.SeriesId : it.Id;
      return media[owner] ? { id: owner, ...media[owner] } : null;
    }
  };

  /* ---- the account ---- */
  const user = { Id: gid('user', DEMO_USER), Name: DEMO_USER, password: '', hasImage: false, admin: true, HasPassword: false, LastLoginDate: iso(now - DAY) };
  world.users.set(user.Id, user);
  world.user = user;
  world.tokens.set(DEMO_TOKEN, { userId: user.Id, deviceId: 'demo', client: 'VibeReel', device: 'Demo' });

  /* ---- items ---- */
  for (const raw of [...lib.items, ...lib.people]) {
    const it = { ...raw, ServerId: serverId, LocationType: raw.LocationType || 'FileSystem' };
    it.IsFolder ??= it.Type === 'Series' || it.Type === 'Season';
    it.MediaType ??= it.Type === 'Movie' || it.Type === 'Episode' ? 'Video' : 'Unknown';
    it.ImageTags ??= {};
    it.BackdropImageTags ??= [];
    it.RemoteTrailers ??= [];
    world.items.set(it.Id, it);
  }
  /* of the posters without lettering Jellyfin lists for a title, the one the app would choose
   * (demo/upright.mjs); every size of it is one file (public/sw.js) */
  for (const id of lib.upright || []) {
    world.items.get(id).RemoteImages = [{ ProviderName: 'TheMovieDb', Type: 'Primary', RatingType: 'Score', Url: `${base}jf/t/p/original/${id}.webp`, Width: 2000, Height: 3000, CommunityRating: 5, VoteCount: 1, Language: null }];
  }
  const series = world.list('Series');
  const seasons = world.list('Season');
  const episodes = world.list('Episode');
  const byIndex = (a, b) => (a.IndexNumber ?? 0) - (b.IndexNumber ?? 0);
  // specials (season 0) last, so Next Up walks the real seasons first
  const seasonOrder = (a, b) => ((a.IndexNumber || 1e3) - (b.IndexNumber || 1e3));
  for (const s of series) s.childIds = seasons.filter((x) => x.SeriesId === s.Id).sort(seasonOrder).map((x) => x.Id);
  for (const s of seasons) s.childIds = episodes.filter((e) => e.SeasonId === s.Id).sort(byIndex).map((e) => e.Id);

  /* ---- watch state ---- */
  const ud = (it, v) => world.userData.set(user.Id + ':' + it.Id, { PlaybackPositionTicks: 0, PlayCount: 0, IsFavorite: false, Played: false, ...v });
  RESUME.forEach(([name, f], i) => {
    const m = world.byName('Movie', name);
    if (m) ud(m, { PlaybackPositionTicks: Math.round(m.RunTimeTicks * f), PlayCount: 1, LastPlayedDate: iso(now - (2 + i * 19) * HOUR) });
  });
  WATCHED_MOVIES.forEach((name, i) => {
    const m = world.byName('Movie', name);
    if (m) ud(m, { Played: true, PlayCount: 1, LastPlayedDate: iso(now - (9 + i * 6) * DAY) });
  });
  WATCHED_TO.forEach(([name, season, upTo], i) => {
    const s = world.byName('Series', name);
    if (!s) return;
    let k = 0;
    for (const sid of s.childIds) {
      const se = world.items.get(sid);
      if (!se.IndexNumber || se.IndexNumber > season) continue;
      for (const eid of se.childIds) {
        const e = world.items.get(eid);
        if (se.IndexNumber < season || (e.IndexNumber ?? 0) <= upTo) ud(e, { Played: true, PlayCount: 1, LastPlayedDate: iso(now - (1 + i * 2) * DAY - (100 - k++) * HOUR) });
      }
    }
  });

  world.ml = createDemoMl(world, lib, { base, now, iso, date });
  return world;
}

/* reel-api's side (seed.mjs createMl's shape): every library title is in the
 * arr ("added") and on the account; trending, charts and news are the
 * snapshot's, served as they are by routes the demo replaces (fake.js). */
function createDemoMl(world, lib, { base, now, iso, date }) {
  const catalog = new Map();
  const stamp = (s) => (s || iso(now)).replace(/\.\d+Z$/, 'Z').replace(/\.0+Z$/, 'Z');
  const owners = new Map();
  const ytOf = (it) => world.trailerOf(it)?.youtube ?? null;
  const add = (e) => {
    catalog.set(e.type + ':' + e.id, e);
    return e;
  };
  for (const it of world.list('Movie')) {
    if (!it.ProviderIds?.Tmdb) continue;
    add({ id: it.ProviderIds.Tmdb, type: 'movie', title: it.Name, year: it.ProductionYear ?? null, overview: it.Overview || '', poster: base + 'img/' + it.Id + '-Primary.webp', added: true, votes: 100000, original_title: null, imdb_id: it.ProviderIds.Imdb || null, rating: it.CommunityRating ?? null, genres: it.Genres || [], runtime_min: Math.round((it.RunTimeTicks || 0) / TICKS / 60), certification: it.OfficialRating || null, status: 'released', seasons: null, trailer: ytOf(it), collection: null, jf: it.Id });
    owners.set('movie:' + it.ProviderIds.Tmdb, { owner: world.user.Id, at: stamp(it.DateCreated) });
  }
  for (const it of world.list('Series')) {
    if (!it.ProviderIds?.Tvdb) continue;
    const counts = it.childIds.map((sid) => world.items.get(sid)).filter((s) => s.IndexNumber).map((s) => s.childIds.length);
    add({ id: it.ProviderIds.Tvdb, type: 'tv', title: it.Name, year: it.ProductionYear ?? null, overview: it.Overview || '', poster: base + 'img/' + it.Id + '-Primary.webp', added: true, votes: 100000, original_title: null, imdb_id: it.ProviderIds.Imdb || null, rating: it.CommunityRating ?? null, genres: it.Genres || [], runtime_min: Math.round((it.RunTimeTicks || 0) / TICKS / 60) || 45, certification: it.OfficialRating || null, status: it.Status === 'Ended' ? 'ended' : 'continuing', seasons: counts, trailer: ytOf(it), collection: null, jf: it.Id });
    owners.set('tv:' + it.ProviderIds.Tvdb, { owner: world.user.Id, at: stamp(it.DateCreated) });
  }
  /* what reel-api knows beyond the library: everything trending or charted */
  const outside = (e) => {
    const k = e.type + ':' + e.id;
    if (!catalog.has(k)) add({ ...e, poster: e.poster ? base + 'ml/' + e.poster : null, added: false, genres: e.genres || [], seasons: e.type === 'tv' ? [1] : null, trailer: null, collection: null });
  };
  for (const t of ['movie', 'tv']) for (const e of lib.ml.trending[t]) outside(e);
  for (const c of Object.values(lib.ml.charts.entries)) for (const s of c.sections || []) for (const e of s.results) outside(e);

  const lk = (type, id) => catalog.get(type + ':' + id);
  return {
    snap: lib.ml, base,
    catalog, lookup: lk, date, owners, seasons: new Map(),
    lookupShape: (e) => ({ id: e.id, type: e.type, title: e.title, year: e.year, overview: e.overview, poster: e.poster, added: e.added, votes: e.votes, original_title: e.original_title ?? null }),
    own() {}, fill: () => [],
    quota: { movie: 10, tv: 10 },
    deletes: [], oldBackend: false,
    activity: [], news: [], charts: {}, trending: { movie: [], tv: [] }, collections: {}, probes: {},
    segments: new Map(), trailers: new Map(), trailerFiles: [], liveHls: new Map(), liveFiles: [], cutStreams: new Set(),
    adds: [], undos: [], cancels: [], searches: []
  };
}
