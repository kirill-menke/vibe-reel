<script>
  import { onMount, onDestroy } from 'svelte';
  import DetailHero from '../components/DetailHero.svelte';
  import MetaRow from '../components/MetaRow.svelte';
  import ProgLine from '../components/ProgLine.svelte';
  import Episodes from '../components/Episodes.svelte';
  import Loading from '../components/Loading.svelte';
  import LoadError from '../components/LoadError.svelte';
  import Icon from '../components/Icon.svelte';
  import CastRail from '../components/CastRail.svelte';
  import Rail from '../components/Rail.svelte';
  import { pickTrailer, trailerIds, findShowTrailer, openTrailer as playInApp } from '../lib/trailer.js';
  import { cfg } from '../lib/config.js';
  import { episodesPaths, startSeason, api, qs, imgUrl, errText, seasonsPath, prefetch, itemPath, GRID_FIELDS } from '../lib/api.js';
  import { endsLine, watchClock } from '../lib/clock.svelte.js';
  import { fmtDate, fmtRuntime, fmtTime, ticksToSec, timeLeft, yearOf } from '../lib/format.js';
  import { heroBadges } from '../lib/tracks.js';
  import { P, playEpisode, playItem } from '../lib/player.svelte.js';
  import { S, takeDetailFocus } from '../lib/nav.svelte.js';
  import { toast } from '../lib/toast.svelte.js';
  import { focusKey, focusKeyInstant } from '../lib/focus.js';
  import { pendingGroups, matchGroup, STATUS_LABEL, dlBar, dlTail, ringClass } from '../lib/activity.svelte.js';
  import { etaWords } from '../lib/words.js';
  import { canStream, playPending } from '../lib/pendingplay.js';
  import { mlMetadata } from '../lib/medialib.js';
  import { setPlayed } from '../lib/played.js';
  // import refresh (see "episodes finishing their import" below)
  import { untrack, tick } from 'svelte';
  import { act } from '../lib/activity.svelte.js';
  import { recoverFocus, focusLost } from '../lib/focus.js';

  /** @type {{ series: Jf.BaseItemDto }} */
  let { series } = $props();

  /* Trailer: TMDB's YouTube list from Jellyfin — or, for a show TMDB lists no
     YouTube trailer for, the one reel-api finds on YouTube (findShowTrailer:
     the button appears when it lands, and not at all when nothing certain is
     found). Played in our own player (openTrailer). */
  let foundTrailer = $state(/** @type {string | null} */ (null));
  const trailer = $derived(pickTrailer(series) || foundTrailer);
  onMount(() => (pickTrailer(series) ? undefined : findShowTrailer(series.ProviderIds?.Tvdb, (t) => (foundTrailer = t))));
  function openTrailer() {
    playInApp(trailer, { title: series.Name, art: bg, more: trailerIds(series) });
  }

  /** @type {Jf.BaseItemDto[]} */
  let seasons = $state([]);
  /** @type {Jf.BaseItemDto[]} */
  let eps = $state([]);
  let listOf = $state('');   // the season `eps` belongs to: `idx` moves at the press, the list when it has loaded
  /* The season's first episode *with* MediaSources — the hero's tech badges are
     the only reader of those on this page (a row plays via playEpisode(), which
     fetches the full item), so the list itself goes without. See fetchEps(). */
  let badgeEp = $state(/** @type {Jf.BaseItemDto | null} */ (null));
  let idx = $state(0);
  /* A season that exists only in the download queue (no Jellyfin season item
   * yet). null = a real season is selected via idx; a number = that pending
   * season's episodes are shown from activity alone. */
  let pidx = $state(/** @type {number | null} */ (null));
  let loading = $state(true);
  /* /Seasons failing used to leave a page with nothing focusable; an episode
     list failing, a silent empty list. Both now say so with a Retry. */
  let seasonsErr = $state(/** @type {VR.ApiError | null} */ (null));
  let epErr = $state(/** @type {VR.ApiError | null} */ (null));

  /* ---- episodes still on the way (download activity) ----
   * Matched by tvdb id / title; every derived below is live off the 4s poll. */
  const pend = $derived(matchGroup(pendingGroups('tv'), series));
  const pendEps = $derived(pend ? pend.items : []);

  /* Sonarr metadata for the pending rows — real episode titles, overviews,
   * air dates and TVDB stills, so a not-yet-imported episode renders like a
   * downloaded one. One fetch per series (mlMetadata caches for the session);
   * needs the extended backend's media_id, placeholders otherwise. */
  /** @type {Reel.Metadata | null} */
  let pendMeta = $state(null);
  /** @type {string | null} */
  let pendMetaFor = null;
  $effect(() => {
    const id = pend?.mediaId;
    if (!id || pendMetaFor === id) return;
    pendMetaFor = id;
    mlMetadata('tv', id)
      .then((m) => (pendMeta = m))
      .catch(() => {});
  });
  const epMeta = $derived.by(() => {
    const m = new Map();
    for (const e of pendMeta?.episodes || []) m.set(e.season + ':' + e.episode, e);
    return m;
  });

  /* seasons the queue knows but Jellyfin doesn't — extra pills */
  const pendSeasons = $derived.by(() => {
    if (!pendEps.length) return [];
    const have = new Set(seasons.map((s) => s.IndexNumber));
    return [...new Set(pendEps.map((p) => p.season).filter(/** @type {(n: number | null | undefined) => n is number} */ ((n) => n != null && !have.has(n))))].sort((a, b) => a - b);
  });

  const seasonNum = $derived(pidx != null ? pidx : ((seasons[idx] || {}).IndexNumber ?? null));

  /* The visible list: real episodes plus the not-yet-imported ones for this
   * season, interleaved in episode order. A pending grab whose episode already
   * exists in Jellyfin (a quality upgrade) stays out of the list — the badge on
   * the grid tile covers that. */
  const rows = $derived.by(() => {
    /** An episode row (`e`) or a not-yet-imported grab (`p`); `n` orders them.
     * @type {Array<{ k: string, e: Jf.BaseItemDto, p?: undefined, n: number } | { k: string, e?: undefined, p: Reel.ActivityItem, n: number }>} */
    const out = eps.map((e) => ({ k: 'e' + e.Id, e, n: e.IndexNumber ?? 0 }));
    if (seasonNum != null) {
      for (const p of pendEps) {
        if (p.season !== seasonNum) continue;
        if (p.episode != null && eps.some((e) => e.IndexNumber === p.episode)) continue;
        out.push({ k: 'p' + p.id, p, n: p.episode ?? 1e9 });
      }
      out.sort((a, b) => a.n - b.n);
    }
    return out;
  });

  const bg = $derived(imgUrl(series, 'Backdrop', { w: 1920 }) || imgUrl(series, 'Primary', { h: 1080 }));
  const season = $derived(seasons[idx] || /** @type {Jf.BaseItemDto} */ ({}));
  const nextEp = $derived(eps.find((e) => !(e.UserData && e.UserData.Played)) || eps[0] || null);
  /* Partly watched: the button says Resume and where, as a film's does, and the
     bar and the time left stand beside the episode's name. */
  const nextUd = $derived(nextEp?.UserData || {});
  const nextResume = $derived(ticksToSec(nextUd.PlaybackPositionTicks));
  const nextCanResume = $derived(nextResume > 30 && !nextUd.Played);
  const nextPct = $derived(nextUd.PlayedPercentage ? Math.min(100, nextUd.PlayedPercentage) : 0);
  /* when the button's episode ends: "35m left · ends 22:41" */
  const nextEnds = $derived(nextEp ? endsLine(nextEp) : '');
  onMount(watchClock);
  /* Tech badges (1080p, DD+, …) describe the files, so they read off an episode
     and only fall back to the series while the episode list is still loading. */
  const badges = $derived(heroBadges((eps[0] && badgeEp?.Id === eps[0].Id ? badgeEp : null) || series, series));

  const yr = $derived(
    yearOf(series) + (series.Status === 'Continuing' ? '– ' : series.EndDate ? '–' + series.EndDate.slice(0, 4) : '')
  );

  const count = (/** @type {number} */ n) => n + (n === 1 ? ' episode' : ' episodes');
  const seasonSum = $derived(
    loading && !rows.length
      ? ''
      : pidx != null
        ? count(rows.length) + ' on the way'
        : [
            yearOf(season) || yearOf(series),
            eps.length || rows.length === eps.length ? count(eps.length) : '',
            // a season still downloading would otherwise read "0 episodes"
            rows.length > eps.length ? rows.length - eps.length + ' on the way' : ''
          ]
            .filter(Boolean)
            .join(' · ')
  );

  const created = $derived(
    (series.People || []).find((p) => p.Type === 'Director' || /creator/i.test(p.Role || '')) || null
  );
  const overview = $derived((series.Overview || '') + (created ? ' Created by ' + created.Name + '.' : ''));

  /* More Like This: other shows of the library. Asked once the episodes are in,
   * so it never competes with them; a failure leaves the rail out. */
  let similar = $state.raw(/** @type {Jf.BaseItemDto[]} */ ([]));
  /** @type {Promise<void> | null} */
  let similarP = null;
  function loadSimilar() {
    return (similarP ??= /** @type {Promise<Jf.QueryResult>} */ (
      api('/Items/' + series.Id + '/Similar' + qs({ userId: cfg.userId, Limit: 12, Fields: GRID_FIELDS }))
    ).then(
      (r) => {
        similar = r.Items || [];
      },
      () => {}
    ));
  }

  /* Back from an actor or a similar show lands on the tile it was opened from
   * (as on MovieDetail), once what sits above it has its height. */
  let back = takeDetailFocus();
  /** @returns {Promise<boolean>} true when focus is there */
  async function restoreBack() {
    const k = back;
    back = null;
    if (!k) return false;
    if (k.startsWith('tile-')) await loadSimilar();
    return !dead && focusKeyInstant(k);
  }

  /* `stay` = the user picked this season with OK, so focus must not leave the
     pill they pressed. Only the initial load (mount) is allowed to jump to the
     Next-up button. Either way we go through focusKey(), which awaits tick() —
     the episode list has just been replaced and the focus engine measures the
     flushed DOM. */
  /* Bumped by every season pick (and on destroy): a slower answer for a season
     the user has already moved off — or for a page already left — must not
     overwrite the list on screen or grab focus. */
  let seasonReq = 0;
  /* A season's episode rows need Overview + the image tags, not MediaSources
     (~3–5 KB per episode with every stream): measured on the NAS, one show's
     season 132 KB → 37 KB, another's 103 KB → 23 KB. The first episode's
     MediaSources (for the hero badges) come from a parallel Limit=1 call; its
     failure only costs the badges. UserData/PremiereDate/RunTimeTicks/
     IndexNumber come back without being asked for. */
  /** @param {string} seasonId @returns {Promise<{ items: Jf.BaseItemDto[], first: Jf.BaseItemDto | null }>} */
  function fetchEps(seasonId) {
    const [list, first] = episodesPaths(series.Id, seasonId);
    return Promise.all([
      /** @type {Promise<Jf.QueryResult>} */ (api(list)),
      /** @type {Promise<Jf.QueryResult>} */ (api(first)).catch(/** @returns {null} */ () => null)
    ]).then(([r, b]) => ({ items: r.Items || [], first: (b && b.Items && b.Items[0]) || null }));
  }
  /* `retry` = a LoadError retry, which reconnect.js also fires by itself (on
     resume / Wi-Fi back / every minute). The user may be on the hero or a
     pill by then — only land focus if it has nowhere live to be (the pressed
     Retry button was unmounted with the error — or is still on it) or is already
     on the pills. */
  function mayRefocus() {
    const a = /** @type {HTMLElement | null} */ (document.activeElement);
    return !a || a === document.body || !a.isConnected || a.offsetParent === null || !!a.closest('.seasonrow, .loaderr');
  }
  /** @param {number} i index into `seasons` @param {boolean} [stay] @param {boolean} [retry] */
  async function loadSeason(i, stay = false, retry = false) {
    const req = ++seasonReq;
    idx = i;
    pidx = null;
    /* A retry keeps the error card up while it runs, so LoadError shows
       "Retrying…" in place (and keeps focus) instead of the season reading
       "0 episodes" over an empty list until the request settles. */
    if (!retry) epErr = null;
    const s = seasons[i] || seasons[0];
    try {
      const r = await fetchEps(s && s.Id);
      if (req !== seasonReq) return;
      epErr = null;
      badgeEp = r.first;
      eps = r.items;
      listOf = s?.Id || '';
      loading = false;
      if (await restoreBack()) return;
      if (retry && !mayRefocus()) return;
      await focusKey(!stay && nextEp ? 'play' : 'season-' + idx);
    } catch (e) {
      if (req !== seasonReq) return;
      eps = [];
      epErr = /** @type {VR.ApiError} */ (e);
      loading = false;
    }
  }

  /* Playing an episode is Items/{id} → PlaybackInfo, serial (~85 ms for the
     item on the TV). Warm the item once the D-pad rests on a row or the Play
     button, like Tile.svelte; the dwell keeps a sweep down the list from
     firing a request per row. A watched toggle drops the warm
     (invalidatePlayState), so a stale resume point is never played. */
  /** @type {ReturnType<typeof setTimeout> | null} */
  let epDwell = null;
  /** @param {string} id */
  function warmEp(id) {
    clearTimeout(epDwell);
    epDwell = setTimeout(() => prefetch(itemPath(id)).catch(() => {}), 350);
  }
  function unwarmEp() {
    clearTimeout(epDwell);
  }

  /* Start over: the same fetch playEpisode() makes (a full item, with its
     MediaSources), played from 0 instead of the resume point. */
  /** @param {Jf.BaseItemDto} e */
  function startOver(e) {
    /** @type {Promise<Jf.BaseItemDto>} */ (api(itemPath(e.Id)))
      .then((ep) => {
        if (!ep.Genres?.length) ep.Genres = series.Genres;
        playItem(ep, 0);
      })
      .catch((err) => toast('Couldn’t start this episode: ' + errText(err)));
  }

  /* Show a pending-only season: no Jellyfin query to make, the rows come
   * straight out of the activity store. */
  /** @param {number} n season number */
  function selectPend(n) {
    seasonReq++;
    pidx = n;
    idx = -1;
    eps = [];
    epErr = null;
    loading = false;
    focusKey('pseason-' + n);
  }

  /* OK on a pending row: stream it while it downloads when the grab has bytes
   * on disk; otherwise say why it can't play yet. */
  /** @param {Reel.ActivityItem} p */
  function pendClick(p) {
    if (canStream(p)) {
      playPending(p, pend, epMeta.get(p.season + ':' + p.episode));
      return;
    }
    toast(
      p.status === 'downloading'
        ? 'Still downloading — ' + Math.round((p.progress || 0) * 100) + '%'
        : (STATUS_LABEL[p.status] || p.status) + ' — not here yet'
    );
  }

  /* Hold OK on an episode row: flip its watched state. The server answers with
   * the new UserData, which replaces the row's in place — tick, progress bar
   * and the Next-up button all derive from it. */
  /** @param {Jf.BaseItemDto} e */
  function toggleEp(e) {
    const want = !(e.UserData && e.UserData.Played);
    setPlayed(e.Id, want)
      .then((ud) => {
        e.UserData = ud || { ...e.UserData, Played: want, PlayedPercentage: 0, PlaybackPositionTicks: 0 };
        toast(epNum(e) + (want ? ' marked watched' : ' marked unwatched'));
      })
      .catch((err) => toast('Couldn’t update: ' + errText(err)));
  }

  /* Hold OK on a season pill marks the whole season — one slip of the thumb
   * used to rewrite a season's watch state. The first hold only arms the pill
   * ("Hold again to …"); a second hold within ARM_MS commits. Moving off the
   * pill or waiting it out disarms. */
  const ARM_MS = 4000;
  let armed = $state(/** @type {number | null} */ (null));
  /** @type {ReturnType<typeof setTimeout> | null} */
  let armTimer = null;
  function disarm() {
    clearTimeout(armTimer);
    armed = null;
  }
  /** @param {number} i */
  function holdSeason(i) {
    if (!seasons[i]) return;
    if (armed !== i) {
      disarm();
      armed = i;
      armTimer = setTimeout(disarm, ARM_MS);
      return;
    }
    disarm();
    toggleSeason(i);
  }
  onDestroy(() => {
    clearTimeout(armTimer);
    clearTimeout(epDwell);
    seasonReq++;
  });

  /* The whole season. Jellyfin applies it to every episode below; if that
   * season is the one on screen, re-list it. */
  /** @param {number} i */
  function toggleSeason(i) {
    const s = seasons[i];
    if (!s) return;
    // the pill's own reading (sDone): an empty season is Played but shows no ✓
    // and offers "mark watched" — toggling the raw flag would unmark it instead
    const want = !(s.UserData && s.UserData.Played && s.ChildCount !== 0);
    setPlayed(s.Id, want)
      .then((ud) => {
        s.UserData = ud || { ...s.UserData, Played: want };
        toast(s.Name + (want ? ' marked watched' : ' marked unwatched'));
        if (i === idx) loadSeason(i, true);
      })
      .catch((err) => toast('Couldn’t update: ' + errText(err)));
  }

  /** @param {Jf.BaseItemDto} e */
  function epNum(e) {
    return 'S' + (e.ParentIndexNumber || 0) + ':E' + (e.IndexNumber || 0);
  }

  /** @param {Jf.BaseItemDto} e @returns {VR.EpCard} */
  function epCard(e) {
    const ud = e.UserData || {};
    const pct = ud.PlayedPercentage ? Math.min(100, ud.PlayedPercentage) : 0;
    const left = pct && !ud.Played ? timeLeft(e) : '';
    return {
      key: 'ep-' + e.Id,
      num: e.IndexNumber ?? null,
      name: e.Name || '',
      still: imgUrl(e, 'Primary', { w: 440 }) || imgUrl(e, 'Thumb', { w: 440 }),
      sub: [left || fmtRuntime(e.RunTimeTicks), e.PremiereDate ? fmtDate(e.PremiereDate) : ''].filter(Boolean).join(' · '),
      plot: e.Overview || '',
      plays: true,
      watched: !!ud.Played,
      pct,
      open: () => playEpisode(e.Id),
      hold: () => toggleEp(e),
      enter: () => warmEp(e.Id),
      leave: unwarmEp
    };
  }

  /** @param {Reel.ActivityItem} p a grab whose episode Jellyfin doesn't have yet @returns {VR.EpCard} */
  function pendCard(p) {
    const em = epMeta.get(p.season + ':' + p.episode);
    return {
      key: 'pep-' + p.id,
      num: p.episode,
      name: em?.title || p.episode_title || '',
      still: em?.still || null,
      sub: etaWords(dlTail(p)),
      plot: em?.overview || (p.status === 'downloading' ? 'Downloading — ' + Math.round((p.progress || 0) * 100) + '%' : STATUS_LABEL[p.status] || p.status),
      plays: canStream(p),
      dl: { state: ringClass(p), fill: dlBar(p).fill },
      open: () => pendClick(p)
    };
  }

  const cards = $derived(rows.map((r) => (r.p ? pendCard(r.p) : epCard(r.e))));

  const pills = $derived([
    ...seasons.map((s, i) => {
      // Jellyfin reports an empty season (all of it still downloading) as Played;
      // ChildCount keeps that from wearing a watched ✓
      const done = !!s.UserData?.Played && s.ChildCount !== 0;
      return /** @type {VR.EpSeason} */ ({
        key: 'season-' + i,
        name: s.Name || '',
        active: pidx == null && i === idx,
        done,
        armed: armed === i ? 'Hold again to mark ' + s.Name + (done ? ' unwatched' : ' watched') : '',
        pick: () => {
          disarm();
          loadSeason(i, true);
        },
        hold: () => holdSeason(i),
        blur: () => armed === i && disarm()
      });
    }),
    // seasons that only exist in the download queue so far
    ...pendSeasons.map((n) => ({ key: 'pseason-' + n, name: 'Season ' + n, active: pidx === n, pend: true, pick: () => selectPend(n) }))
  ]);

  async function loadSeasons(retry = false) {
    seasonsErr = null;
    loading = true;
    try {
      const r = /** @type {Jf.QueryResult} */ (await api(seasonsPath(series.Id))); // usually warmed by Detail/Tile
      seasons = (r.Items || []).filter((s) => s.Type === 'Season');
      P.seasons = seasons;
      // open on the first season that isn't fully watched (the one warmed ahead)
      await loadSeason(startSeason(seasons), false, retry);
    } catch (e) {
      seasonsErr = /** @type {VR.ApiError} */ (e);
      loading = false;
    }
  }

  /* ---- episodes finishing their import ----
   * A pending row disappears the moment its grab leaves the activity feed, but
   * the real episode only shows up once the season is re-listed — so an
   * imported episode used to vanish from the list until the next visit. When
   * pending rows leave the feed, re-list the seasons (a queue-only season may
   * now exist) and the selected season's episodes after a pause for
   * Jellyfin's scan, again at 8 s / 20 s while they are still missing. The
   * selection is kept by season identity, not index. If a vanished row (or a
   * queue-only season pill) had focus, focus goes to the nearest row at once,
   * then onto the real episode when it lands, unless the user moved on. A
   * stale feed keeps its last list, so it never looks like an import. */
  const IMPORT_DELAYS = [3000, 8000, 20000];
  let prevPend = new Map();   // pending item id -> { id, season, episode }
  /** @type {Array<{ id: string, season: number | null, episode: number | null }>} */
  let importAwait = [];       // vanished rows whose real episode hasn't appeared
  /** @type {{ p?: { id: string, season: number | null, episode: number | null }, season?: number | null, parked: Element | null } | null} */
  let importLost = null;      // { p, parked } | { season, parked }: what had focus
  let importTimer = 0;
  let importTries = 0;

  $effect(() => {
    const list = pendEps;
    const skip = act.stale || loading || !!seasonsErr;
    untrack(() => {
      const live = new Set(list.map((p) => p.id));
      const gone = skip ? [] : [...prevPend.values()].filter((p) => !live.has(p.id));
      prevPend = new Map(list.map((p) => [p.id, { id: p.id, season: p.season, episode: p.episode }]));
      if (!gone.length) return;
      importAwait.push(...gone);
      const fk = S.focusKey || '';
      const hadRow = gone.find((p) => fk === 'pep-' + p.id);
      const hadPill = fk.startsWith('pseason-') ? +fk.slice(8) : null;
      if (hadRow || hadPill != null) {
        importLost = hadRow ? { p: hadRow, parked: null } : { season: hadPill, parked: null };
        recoverFocus().then(() => importLost && (importLost.parked = document.activeElement));
      }
      importTries = 0;
      scheduleImport();
    });
  });

  function scheduleImport() {
    clearTimeout(importTimer);
    if (dead || importTries >= IMPORT_DELAYS.length) {
      importAwait = [];
      importLost = null;
      return;
    }
    importTimer = setTimeout(importCheck, IMPORT_DELAYS[importTries++]);
  }
  /* A check in flight at unmount must neither re-arm nor write P.seasons /
     focus into whatever screen came next. */
  let dead = false;
  onDestroy(() => {
    dead = true;
    clearTimeout(importTimer);
  });

  async function importCheck() {
    if (loading) return scheduleImport();
    try {
      const rs = /** @type {Jf.QueryResult} */ (await api('/Shows/' + series.Id + '/Seasons' + qs({ UserId: cfg.userId, Fields: 'UserData,ChildCount' })));
      if (dead) return;
      const ns = (rs.Items || []).filter((x) => x.Type === 'Season');
      // remap the live selection onto the new list — a new season may sort in before it
      const selId = pidx == null ? seasons[idx]?.Id : null;
      seasons = ns;
      P.seasons = ns;
      if (selId) idx = Math.max(0, ns.findIndex((x) => x.Id === selId));
      else if (pidx != null) {
        const j = ns.findIndex((x) => x.IndexNumber === pidx);
        if (j >= 0) {
          idx = j;   // the queue-only season is a real one now
          pidx = null;
        }
      }
      if (pidx == null && seasons[idx]) {
        const my = seasons[idx].Id;
        const er = await fetchEps(my);
        if (dead) return;
        if (pidx == null && seasons[idx]?.Id === my) {
          badgeEp = er.first;
          eps = er.items;
          listOf = my || '';
          epErr = null;
        }
      }
    } catch {
      return scheduleImport();
    }
    const have = new Set(seasons.map((x) => x.IndexNumber));
    const curNum = pidx == null ? seasons[idx]?.IndexNumber : null;
    /** @param {{ season: number | null, episode: number | null }} p */
    const epOf = (p) => eps.find((e) => e.ParentIndexNumber === p.season && e.IndexNumber === p.episode);
    // still waiting: its season isn't in Jellyfin yet, or it is the one on screen and the episode isn't
    importAwait = importAwait.filter((p) => !have.has(p.season) || (p.season === curNum && !epOf(p)));
    const lf = importLost;
    if (lf) {
      const target = lf.p ? (lf.p.season === curNum && epOf(lf.p) ? 'ep-' + /** @type {Jf.BaseItemDto} */ (epOf(lf.p)).Id : null) : lf.season === curNum ? 'season-' + idx : null;
      if (target) {
        importLost = null;
        await tick();
        if (focusLost() || document.activeElement === lf.parked) await focusKey(target);
      }
    }
    if (importAwait.length) scheduleImport();
    else importLost = null;
  }

  onMount(() => {
    P.series = series;
    P.detailItem = series;
    loadSeasons().then(() => {
      if (!dead) loadSimilar();
    });
  });
</script>

<div class="screen">
  <div class="page">
    <DetailHero kind="series" {bg} item={series} title={series.Name || ''} {overview}>
      {#snippet meta()}
        <MetaRow
          parts={[
            yr,
            seasons.length ? seasons.length + (seasons.length === 1 ? ' season' : ' seasons') : '',
            series.RecursiveItemCount ? series.RecursiveItemCount + ' episodes' : ''
          ]}
          rating={series.CommunityRating}
          cert={series.OfficialRating}
          genres={series.Genres?.slice(0, 3)}
          {badges}
        />
      {/snippet}
      {#if nextEp}
        <!-- what the button plays: its name, how far in it is, when it ends -->
        <div class="nextline">
          <div class="epline">{epNum(nextEp)}{nextEp.Name ? ' · ' + nextEp.Name : ''}</div>
          {#if nextEnds}<ProgLine pct={nextCanResume ? nextPct : 0} text={nextEnds} />{/if}
        </div>
      {/if}
      <div class="actions">
        {#if nextEp}
          <!-- playEpisode() resumes from the saved position by itself -->
          <button class="btn primary focus" data-focus="play" onclick={() => playEpisode(nextEp.Id)} onfocus={() => warmEp(nextEp.Id)} onblur={unwarmEp}
            ><Icon name="play" inline />{nextCanResume
              ? 'Resume ' + epNum(nextEp) + ' · ' + fmtTime(nextResume)
              : (nextUd.Played ? 'Watch again · ' : 'Play ') + epNum(nextEp)}</button
          >
          {#if nextCanResume}
            <button class="btn focus" data-focus="restart" onclick={() => startOver(nextEp)}><Icon name="restart" inline />Start over</button>
          {/if}
        {/if}
        {#if trailer}
          <button class="btn focus" data-focus="trailer" onclick={openTrailer}><Icon name="trailer" inline />Trailer</button>
        {/if}
      </div>
    </DetailHero>

    {#if seasonsErr}
      <LoadError title="Couldn’t load the seasons of “{series.Name}”" error={seasonsErr} retry={() => loadSeasons(true)} fkey="seasons-err" under />
    {:else}
      <Episodes
        seasons={pills}
        eps={loading || epErr ? [] : cards}
        list={pidx != null ? 'p' + pidx : listOf}
        start={nextEp ? 'ep-' + nextEp.Id : ''}
        sum={seasonSum}
        hint={eps.length > 0}
      >
        {#if loading}
          <Loading inline />
        {:else if epErr}
          <LoadError title="Couldn’t load the episodes" error={epErr} retry={() => loadSeason(idx, true, true)} fkey="eps-err" inline />
        {:else}
          <div class="msg">No episodes here yet.</div>
        {/if}
      </Episodes>
    {/if}

    {#if !loading}
      <CastRail people={series.People} />
      {#if similar.length}<Rail title="More Like This" items={similar} />{/if}
    {/if}
  </div>
</div>
