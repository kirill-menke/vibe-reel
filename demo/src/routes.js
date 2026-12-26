/* What the demo answers differently from the e2e fakes (e2e/server/jellyfin.mjs,
 * reelapi.mjs), applied to their routers. Shared by the browser (fake.js) and
 * the Node screenshot run, so both serve the same library the same way.
 *
 *  - Playback is the title's trailer: PlaybackInfo answers one progressive MP4
 *    source (H.264 + AAC, direct play), whose Id names the trailer file
 *    (media/<id>.mp4, the service worker maps the stream URL onto it). An
 *    episode plays its series' trailer.
 *  - Positions are kept on the title's own timeline: a report from the trailer
 *    is scaled up by runtime ÷ trailer length before the fake stores it, so
 *    Continue Watching, "1 h 9 m left" and watched-at-90 % behave as for the
 *    film. (The start position is scaled down in the player: demo/vite.config.js.)
 *  - reel-api's trending, charts, news and metadata are the snapshot's; adding,
 *    deleting and season searches are refused with a demo message. */
import { gid, TICKS } from '../../e2e/server/seed.mjs';

const DEMO_REFUSAL = 'This is a demo: adding and deleting titles is turned off.';

function replace(router, method, tpl, fn) {
  const had = router.routes.some((r) => r.method === method && r.tpl === tpl);
  if (!had) throw new Error(`demo routes: the fake has no ${method} ${tpl} to replace`);
  router.routes = router.routes.filter((r) => !(r.method === method && r.tpl === tpl));
  router.add(method, tpl, fn);
}
function wrap(router, method, tpl, fn) {
  const r = router.routes.find((x) => x.method === method && x.tpl === tpl);
  if (!r) throw new Error(`demo routes: the fake has no ${method} ${tpl} to wrap`);
  const orig = r.fn;
  replace(router, method, tpl, (ctx) => fn(ctx, orig));
}

/** The MediaSource of a trailer file, as Jellyfin would describe it. `audio` is the index of its one
 * audio track: the one asked for, which the app chose from the title's own file. */
export function trailerSource(it, t, audio = 1) {
  return {
    Protocol: 'File', Id: t.id, Path: undefined, Type: 'Default', Container: 'mp4', Size: t.size || 0, Name: it.Name,
    IsRemote: false, RunTimeTicks: Math.round(t.duration * TICKS), ReadAtNativeFramerate: false, IgnoreDts: false,
    IgnoreIndex: false, GenPtsInput: false, SupportsTranscoding: false, SupportsDirectStream: true, SupportsDirectPlay: true,
    IsInfiniteStream: false, RequiresOpening: false, RequiresClosing: false, RequiresLooping: false, SupportsProbing: true,
    VideoType: 'VideoFile', MediaAttachments: [], Formats: [], Bitrate: 600_000, DefaultAudioStreamIndex: audio,
    DefaultSubtitleStreamIndex: -1, HasSegments: false,
    MediaStreams: [
      {
        Index: 0, Type: 'Video', Codec: 'h264', Width: t.width, Height: t.height, BitRate: 500_000, BitDepth: 8,
        IsDefault: true, IsForced: false, IsExternal: false, IsInterlaced: false, VideoRange: 'SDR', VideoRangeType: 'SDR',
        DisplayTitle: t.height + 'p H264 SDR', AverageFrameRate: 23.976, RealFrameRate: 23.976, Profile: 'High', Level: 40
      },
      {
        Index: audio, Type: 'Audio', Codec: 'aac', Channels: 2, ChannelLayout: 'stereo', BitRate: 96_000, SampleRate: 48000,
        Language: 'eng', DisplayTitle: 'English - AAC - Stereo - Default', IsDefault: true, IsForced: false, IsExternal: false
      }
    ]
  };
}

/** @param {any} srv the fakes' server object ({ world, events }) @param {{ jf: any, ml: any }} routers
 * @param {{ playback?: boolean }} [opts] playback: false keeps the fake's own PlaybackInfo and
 *   reports (the title's real file), for the TV screenshots (demo/tv-shots.mjs) */
export function applyDemoRoutes(srv, { jf, ml }, { playback = true } = {}) {
  const W = () => srv.world;
  const ML = () => srv.world.ml;
  const url = (name) => (name ? ML().base + 'ml/' + name : null);

  /* ---------------- Jellyfin ---------------- */
  if (playback) replace(jf, 'POST', '/Items/{itemId}/PlaybackInfo', (ctx) => {
    const it = W().items.get(ctx.params.itemId.toLowerCase());
    if (!it || it.MediaType !== 'Video') return ctx.status(404, 'Item not found');
    const t = W().trailerOf(it);
    if (!t) return { MediaSources: [], PlaySessionId: '' };
    const sess = gid('play', it.Id, Date.now(), Math.random());
    W().playSessions.set(sess, { itemId: it.Id, userId: ctx.userId, body: ctx.body || {} });
    return { MediaSources: [trailerSource(it, t, ctx.body?.AudioStreamIndex)], PlaySessionId: sess };
  });

  /* trailer time → title time */
  const scale = (b) => {
    if (!b || typeof b.PositionTicks !== 'number') return;
    const it = W().items.get(String(b.ItemId || '').toLowerCase());
    const t = W().trailerOf(it);
    if (!it?.RunTimeTicks || !t?.duration) return;
    b.PositionTicks = Math.round((b.PositionTicks * it.RunTimeTicks) / (t.duration * TICKS));
  };
  if (playback) for (const p of ['/Sessions/Playing', '/Sessions/Playing/Progress', '/Sessions/Playing/Stopped']) {
    wrap(jf, 'POST', p, (ctx, orig) => {
      scale(ctx.body);
      return orig(ctx);
    });
  }
  // a trailer has no subtitle tracks, and the e2e fixture VTT doesn't exist here
  replace(jf, 'GET', '/Videos/{routeItemId}/{routeMediaSourceId}/Subtitles/{routeIndex}/{routeStartPositionTicks}/Stream.{routeFormat}', (ctx) => ctx.status(404, 'No subtitles in the demo'));
  // signing out leaves the demo's token valid, so the remembered account signs straight back in
  replace(jf, 'POST', '/Sessions/Logout', (ctx) => ctx.status(204));

  /* ---------------- reel-api ---------------- */
  const added = (e) => !!ML().lookup(e.type, e.id)?.added;
  const shaped = (e) => ({ ...e, poster: url(e.poster), added: added(e) });

  replace(ml, 'GET', '/api/trending', (ctx) => {
    const type = ctx.q('type');
    if (type !== 'tv' && type !== 'movie') return ctx.json(422, { detail: 'bad type' });
    return { type, results: ML().snap.trending[type].map(shaped) };
  });
  replace(ml, 'GET', '/api/charts', () => ({
    categories: ML().snap.charts.categories.map((c) => ({ ...c, posters: (c.posters || []).map(url) }))
  }));
  replace(ml, 'GET', '/api/charts/{key}', (ctx) => {
    const c = ML().snap.charts.entries[ctx.params.key];
    if (!c) return ctx.json(404, { error: 'no_such_chart', detail: 'no_such_chart' });
    return { ...c, sections: (c.sections || []).map((s) => ({ ...s, results: s.results.map(shaped) })) };
  });
  replace(ml, 'GET', '/api/news', () => ({
    items: (ML().snap.news.items || []).map((n) => ({ ...n, poster: url(n.poster), fanart: url(n.fanart) }))
  }));

  replace(ml, 'GET', '/api/metadata/{type}/{id}', (ctx) => {
    const { type, id } = ctx.params;
    const e = ML().lookup(type, id);
    if (!e) return ctx.json(404, { error: 'not_found', detail: 'not_found' });
    const it = e.jf && W().items.get(e.jf);
    if (it) {
      const episodes = [];
      if (type === 'tv') for (const sid of it.childIds) {
        const se = W().items.get(sid);
        if (!se.IndexNumber) continue;
        for (const eid of se.childIds) {
          const ep = W().items.get(eid);
          episodes.push({ season: se.IndexNumber, episode: ep.IndexNumber, title: ep.Name, overview: ep.Overview || '', air_date: (ep.PremiereDate || '').slice(0, 10) || null, still: ep.ImageTags?.Primary ? ML().base + 'img/' + ep.Id + '-Primary.webp' : null, has_file: true });
        }
      }
      return {
        id: e.id, type, title: e.title, year: e.year, overview: e.overview, poster: e.poster,
        fanart: it.BackdropImageTags?.[0] ? ML().base + 'img/' + it.Id + '-Backdrop.webp' : null,
        runtime_min: e.runtime_min, genres: e.genres, rating: e.rating, certification: e.certification, status: e.status,
        episodes, trailer: type === 'movie' ? e.trailer : null, collection: null
      };
    }
    const m = ML().snap.metadata[type + ':' + id];
    // a title outside the library has no trailer file in the demo: no Trailer button
    if (m) return { ...m, poster: url(m.poster), fanart: url(m.fanart), trailer: null };
    return { id: e.id, type, title: e.title, year: e.year, overview: e.overview || '', poster: e.poster, fanart: null, runtime_min: e.runtime_min ?? null, genres: e.genres || [], rating: e.rating ?? null, certification: e.certification ?? null, status: e.status || 'released', episodes: [], trailer: null, collection: null };
  });

  const refuse = (ctx) => ctx.json(403, { error: 'demo', detail: DEMO_REFUSAL });
  replace(ml, 'POST', '/api/library', refuse);
  replace(ml, 'DELETE', '/api/library/{type}/{id}', refuse);
  replace(ml, 'POST', '/api/news/search', refuse);
  replace(ml, 'DELETE', '/api/activity/{type}/{id}', refuse);
}
