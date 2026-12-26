<script>
  /* A series' page — the phone layout of the TV's SeriesDetail: hero with
   * Resume/Play of the next-up episode, sticky season pills, episode rows with
   * watch state, Cast, More Like This (other shows of the library), and the
   * not-yet-imported episodes of the download queue
   * interleaved as dimmed rows (a season that exists only in the queue gets
   * its own dim pill with its %; a season the news feed knows and nobody has
   * yet gets a dim pill too: selected, it says when it premieres or offers
   * "Get season N"). The next episode of a continuing show that has not
   * aired yet is one more dimmed row in its season, "Airs 3 Dec 2026": not
   * tappable, no menu. Tap an episode = play it (from its
   * progress); long-press = Play · Mark (un)watched · Mark E1–En · Mark
   * season; long-press a season pill = mark the season. Downloading/queued
   * rows aren't tappable; long-press one = Cancel download (with a confirm
   * step — cancel.svelte.js; a season pack goes as a whole).
   *
   * Request generations as on the TV: `seasonReq` guards the episode list
   * against a slower answer for a season the user already left, `dead` any
   * answer landing after the page was popped. */
  import { onDestroy, untrack, tick } from 'svelte';
  import NavBar from '../components/NavBar.svelte';
  import Button from '../components/Button.svelte';
  import Rail from '../components/Rail.svelte';
  import Tile from '../components/Tile.svelte';
  import ProgressBar from '../components/ProgressBar.svelte';
  import TechBadges from '../components/TechBadges.svelte';
  import Skeleton from '../components/Skeleton.svelte';
  import LoadError from '../components/LoadError.svelte';
  import ContextMenu from '../components/ContextMenu.svelte';
  import Icon from '../components/Icon.svelte';
  import Badge from '../components/Badge.svelte';
  import TitleArt from '../components/TitleArt.svelte';
  import DetailHero from '../components/detail/DetailHero.svelte';
  import MetaLine from '../components/detail/MetaLine.svelte';
  import ActionBar from '../components/detail/ActionBar.svelte';
  import Overview from '../components/detail/Overview.svelte';
  import CastRail from '../components/detail/CastRail.svelte';
  import SeasonPills from '../components/detail/SeasonPills.svelte';
  import EpisodeRow from '../components/detail/EpisodeRow.svelte';
  import StateMessage from '../components/StateMessage.svelte';
  import { runtimeOf, leftOf, resumeSecOf, progressOf, techBadges, seLabel, pendStatus, dlOf, newsSeasons, solidPoint, epTitle, lateIn, nextAiring, airedMissing, airsLine, airDay, localDay } from '../components/detail/detail.js';
  import { scrollPast } from '../lib/gestures.js';
  import { safeInsets, reducedMotion, DUR, EASE } from '../lib/safe.js';
  import { cfg } from '$lib/config.js';
  import { api, qs, errText, imgUrl, pickSize, seasonsPath, nextUpPath, episodesPaths, startSeason, itemPath, prefetch } from '$lib/api.js';
  import { yearOf } from '$lib/format.js';
  import { P, playEpisode, playItem } from '$lib/player.svelte.js';
  import { S, openItem } from '$lib/nav.svelte.js';
  import { setPlayed } from '$lib/played.js';
  import { pickTrailer, trailerIds, findShowTrailer, openTrailer } from '$lib/trailer.js';
  import { toast } from '$lib/toast.svelte.js';
  import { act, pendingGroups, matchGroup } from '$lib/activity.svelte.js';
  import { news, getSeason, newsLine, searchState } from '$lib/news.svelte.js';
  import { isCancelling, packOf, cancelWhat, confirmItems, cancelItem, canCancelPack } from '$lib/cancel.svelte.js';
  import { confirm, confirmMenu } from '../lib/confirm.svelte.js';
  import { mlMetadata } from '$lib/medialib.js';
  import { OFF, offlineSupported } from '../lib/offline.svelte.js';
  import { openSheet as openSheetR, push as pushRouteR } from '../lib/router.svelte.js';
  import { seasonAction } from '../lib/seasonsave.js';

  let { series, refresh = 0, active = false, late = false } = $props();

  let dead = false;
  onDestroy(() => {
    dead = true;
    seasonReq++;
    clearTimeout(importTimer);
    clearTimeout(staleTimer);
  });

  /* ---------------------------------------------------------------- data */
  let seasons = $state(/** @type {Jf.BaseItemDto[]} */ ([]));
  let idx = $state(0);
  /* a season without a Jellyfin season is selected (queue-only, or one of the
   * news feed's): its number */
  let pidx = $state(/** @type {number | null} */ (null));
  let eps = $state(/** @type {Jf.BaseItemDto[]} */ ([]));
  /* the season `eps` belongs to (its number, or the queue-only pidx): the
   * pending rows are merged by this, not by the selected season — while a
   * new season loads, the old list must not grow the new one's rows */
  let epsSeason = $state(/** @type {number | null} */ (null));
  let badgeEp = $state(/** @type {Jf.BaseItemDto | null} */ (null));
  let loading = $state(true);
  let seasonsErr = $state(/** @type {VR.ApiError | null} */ (null));
  let epErr = $state(/** @type {VR.ApiError | null} */ (null));
  let nextUp = $state(/** @type {Jf.BaseItemDto | null} */ (null));
  let seasonReq = 0;
  let nextReq = 0;

  /** @param {string | null | undefined} seasonId */
  function fetchEps(seasonId) {
    const [list, first] = episodesPaths(series.Id, seasonId);
    return Promise.all([/** @type {Promise<Jf.QueryResult>} */ (api(list)), /** @type {Promise<Jf.QueryResult>} */ (api(first)).catch(/** @returns {null} */ () => null)]).then(([r, b]) => ({
      items: r.Items || [],
      first: (b && b.Items && b.Items[0]) || null
    }));
  }

  /* `retry`: LoadError's retry — keep the card (and its error) until success.
   * `dir` (a user's pick, DET-06): +1 = a later season, −1 = an earlier one —
   * the old list dims if the answer takes > 120 ms, the new one slides in
   * from that side. */
  /** @param {number} i */
  async function loadSeason(i, retry = false, dir = 0) {
    const req = ++seasonReq;
    const t0 = performance.now();
    idx = i;
    pidx = null;
    if (!retry) {
      epErr = null;
      loading = true;
    }
    clearTimeout(staleTimer);
    if (dir) staleTimer = setTimeout(() => req === seasonReq && loading && (stale = true), 120);
    const s = seasons[i] || seasons[0];
    try {
      const r = await fetchEps(s && s.Id);
      if (dead || req !== seasonReq) return;
      epErr = null;
      badgeEp = r.first || badgeEp;
      eps = r.items;
      epsSeason = s ? (s.IndexNumber ?? null) : null;
    } catch (e) {
      if (dead || req !== seasonReq) return;
      eps = [];
      epsSeason = s ? (s.IndexNumber ?? null) : null;
      epErr = /** @type {VR.ApiError} */ (e);
    } finally {
      if (!dead && req === seasonReq) {
        loading = false;
        clearTimeout(staleTimer);
        stale = false;
        /* the first list: dissolve it in only if its skeleton was up */
        if (dir || (!retry && performance.now() - t0 > 250)) listIn(dir);
      }
    }
  }

  /* ---- season switch motion (DET-06) ---- */
  let listEl = $state(/** @type {HTMLDivElement | null} */ (null));
  let stale = $state(false);
  let staleTimer = 0;
  /** @type {Animation | null} */
  let listAnim = null;
  /** @param {number} dir */
  async function listIn(dir) {
    await tick();
    if (dead || !listEl) return;
    listAnim?.cancel();
    const rm = reducedMotion();
    const move = dir && !rm;
    listAnim = listEl.animate(
      [{ opacity: 0, transform: move ? `translateX(${dir * 12}px)` : 'none' }, { opacity: 1, transform: 'none' }],
      { duration: move ? DUR.base : DUR.rm, easing: EASE.out }
    );
  }
  /* touch-down on a pill: its episodes are usually in by the click */
  /** @param {string} key */
  function warm(key) {
    if (key[0] !== 's') return;
    const s = seasons[+key.slice(1)];
    if (!s) return;
    for (const p of episodesPaths(series.Id, s.Id)) prefetch(p).catch(() => {});
  }

  /* The season the page opens on: the one that holds the episode Resume/Play
   * starts (NextUp), so the button, the active pill and the "Up next" row
   * agree; without a NextUp episode (nothing watched, a failure, a season not
   * in the list) the first season not fully watched. Only the first open: a
   * refresh keeps the user's pill. The rows wait for NextUp at most 1 s
   * (Detail warms both requests) and never swap seasons afterwards. A retry
   * of a failed seasons request asks NextUp again, under the same limit. */
  let opening = /** @type {Promise<Jf.BaseItemDto | null>} */ (Promise.resolve(null));
  function openSeasons() {
    opening = Promise.race([loadNext(), new Promise((/** @type {(v: null) => void} */ done) => setTimeout(done, 1000, null))]);
    return loadSeasons();
  }

  async function loadSeasons() {
    try {
      const [r, nx] = await Promise.all([/** @type {Promise<Jf.QueryResult>} */ (api(seasonsPath(series.Id))), opening]);
      if (dead) return;
      seasons = (r.Items || []).filter((/** @type {Jf.BaseItemDto} */ s) => s.Type === 'Season');
      seasonsErr = null;
      let i = nx ? seasons.findIndex((s) => s.Id === nx.SeasonId) : -1;
      if (i < 0 && nx?.ParentIndexNumber != null) i = seasons.findIndex((s) => s.IndexNumber === nx.ParentIndexNumber);
      await loadSeason(i < 0 ? startSeason(seasons) : i);
    } catch (e) {
      if (dead) return;
      seasonsErr = /** @type {VR.ApiError} */ (e);
      loading = false;
    }
  }

  /** @returns {Promise<Jf.BaseItemDto | null>} the NextUp episode; null without one or on a failure */
  function loadNext() {
    const req = ++nextReq;
    return /** @type {Promise<Jf.QueryResult>} */ (api(nextUpPath(series.Id))) // usually warmed by Detail
      .then((r) => {
        const e = (r.Items || [])[0] || null;
        if (!dead && req === nextReq) nextUp = e;
        return e;
      })
      .catch(/** @returns {null} */ () => null);
  }

  /* Quiet refresh (after playback, a watched toggle, an import): re-list the
   * seasons keeping the selection by identity, the episodes on screen and the
   * next-up episode. Failures keep what is shown. */
  async function refreshAll() {
    today = localDay();
    loadNext();
    try {
      /** @type {Jf.QueryResult} */
      const r = await api(seasonsPath(series.Id));
      if (dead) return;
      const ns = (r.Items || []).filter((/** @type {Jf.BaseItemDto} */ s) => s.Type === 'Season');
      const selId = pidx == null ? seasons[idx]?.Id : null;
      seasons = ns;
      if (selId) idx = Math.max(0, ns.findIndex((/** @type {Jf.BaseItemDto} */ x) => x.Id === selId));
      else if (pidx != null) {
        const j = ns.findIndex((/** @type {Jf.BaseItemDto} */ x) => x.IndexNumber === pidx);
        if (j >= 0) {
          idx = j;
          pidx = null;
        }
      }
      if (pidx == null && seasons[idx]) {
        const req = ++seasonReq;
        const er = await fetchEps(seasons[idx].Id);
        if (dead || req !== seasonReq) return;
        badgeEp = er.first || badgeEp;
        eps = er.items;
        epsSeason = seasons[idx]?.IndexNumber ?? null;
        epErr = null;
        loading = false;
      }
    } catch {
      /* keep the page as is */
    }
  }

  /* More Like This: asked once, after the seasons and the next-up episode
   * are on their way; no Fields, as on the movie page (a poster Tile reads
   * only what /Similar returns anyway). A failure leaves the rail out. */
  let similar = $state.raw(/** @type {Jf.BaseItemDto[]} */ ([]));
  function loadSimilar() {
    /** @type {Promise<Jf.QueryResult>} */ (api('/Items/' + series.Id + '/Similar' + qs({ userId: cfg.userId, Limit: 12 })))
      .then((r) => !dead && (similar = r.Items || []))
      .catch(() => {});
  }

  untrack(() => {
    openSeasons();
    loadSimilar();
  });

  /* Detail re-read the series after the player closed: refresh the lists too */
  let seenRefresh = untrack(() => refresh);
  $effect(() => {
    if (refresh === seenRefresh) return;
    seenRefresh = refresh;
    untrack(refreshAll);
  });

  /* ---------------------------------------------------- download activity */
  const pend = $derived(matchGroup(pendingGroups('tv'), series));
  const pendEps = $derived(pend ? pend.items : []);
  /* Sonarr's episode list of the show: titles and stills for the queue's
   * rows, and the air date of the next episode. Asked once (session-cached
   * by mlMetadata), only for a show with a download pending or still
   * running: an ended one has nothing to come, and the answer is large.
   * A failure leaves the rows as they are. */
  let meta = $state(/** @type {Reel.Metadata | null} */ (null));
  /** @type {string | null} */
  let metaFor = null;
  $effect(() => {
    const id = pend?.mediaId || (series.Status === 'Continuing' && series.ProviderIds?.Tvdb) || null;
    if (!id || metaFor === id) return;
    metaFor = id;
    mlMetadata('tv', id)
      .then((m) => !dead && (meta = m))
      .catch(() => {});
  });
  const epMeta = $derived.by(() => {
    const m = new Map();
    for (const e of meta?.episodes || []) m.set(e.season + ':' + e.episode, e);
    return m;
  });
  /* the local day the air date is held against; renewed by every refresh and
   * when the app or tab is looked at again (a page left open over midnight) */
  let today = $state(localDay());
  $effect(() => {
    const onVis = () => {
      if (document.visibilityState === 'visible') today = localDay();
    };
    document.addEventListener('visibilitychange', onVis);
    return () => document.removeEventListener('visibilitychange', onVis);
  });
  const upcoming = $derived(nextAiring(meta?.episodes, today));
  const pendSeasons = $derived.by(() => {
    if (!pendEps.length) return [];
    const have = new Set(seasons.map((s) => s.IndexNumber));
    return [...new Set(pendEps.map((p) => p.season).filter(/** @type {(n: number | null | undefined) => n is number} */ ((n) => n != null && !have.has(n))))].sort((a, b) => a - b);
  });

  /* seasons the news feed has for this show and the bar has no pill for; the
   * feed may answer after the page painted, so they come last: no pill moves */
  const newSeasons = $derived(newsSeasons(news.items, series.ProviderIds?.Tvdb, [...seasons.map((s) => s.IndexNumber), ...pendSeasons]));

  /* real episodes + the not-yet-imported ones of the season they belong to +
   * the show's next unaired episode, when that season is its own */
  const rows = $derived.by(() => {
    /** An episode row (`e`), a not-yet-imported grab (`p`) or the next unaired episode (`u`); `n` orders them.
     * @type {Array<{ k: string, e: Jf.BaseItemDto, p?: undefined, u?: undefined, n: number } | { k: string, e?: undefined, p: Reel.ActivityItem, u?: undefined, n: number } | { k: string, e?: undefined, p?: undefined, u: NonNullable<typeof upcoming>, n: number }>} */
    const out = eps.map((e) => ({ k: 'e' + e.Id, e, n: e.IndexNumber ?? 0 }));
    if (epsSeason != null) {
      for (const p of pendEps) {
        if (p.season !== epsSeason) continue;
        if (p.episode != null && eps.some((e) => e.IndexNumber === p.episode)) continue;
        out.push({ k: 'p' + p.id, p, n: p.episode ?? 1e9 });
      }
      const u = upcoming;
      if (u && u.season === epsSeason && !out.some((r) => r.n === u.episode)) out.push({ k: 'u' + u.episode, u, n: u.episode });
      out.sort((a, b) => a.n - b.n);
    }
    return out;
  });

  /* Imports: a pending row leaves the feed before Jellyfin lists the real
   * episode — re-list after a pause for the library scan (3 s, 8 s, 20 s). */
  const IMPORT_DELAYS = [3000, 8000, 20000];
  let prevPend = new Set();
  let importTimer = 0;
  let importTries = 0;
  $effect(() => {
    const list = pendEps;
    const skip = act.stale || loading || !!seasonsErr;
    untrack(() => {
      const live = new Set(list.map((p) => p.id));
      const gone = !skip && [...prevPend].some((id) => !live.has(id));
      prevPend = live;
      if (!gone) return;
      importTries = 0;
      scheduleImport();
    });
  });
  function scheduleImport() {
    clearTimeout(importTimer);
    if (dead || importTries >= IMPORT_DELAYS.length) return;
    importTimer = setTimeout(() => {
      refreshAll();
      scheduleImport();
    }, IMPORT_DELAYS[importTries++]);
  }

  /* ---------------------------------------------------------- the header */
  /* 1920 on a desktop window (up to 2560 px wide), as MovieDetail */
  /* web: by the window's width in device pixels (E-01) */
  const bg = $derived(imgUrl(series, 'Backdrop', { w: __WEB__ ? pickSize(innerWidth, [1920, 2880, 3840]) : 1280 }) || imgUrl(series, 'Primary', { h: 1080 }));
  /* Jellyfin's TMDB trailer list — or, for a show TMDB lists no YouTube
   * trailer for, the one reel-api finds on YouTube (findShowTrailer: the action
   * appears when it lands, and not at all when nothing certain is found). */
  let foundTrailer = $state(/** @type {string | null} */ (null));
  const trailer = $derived(pickTrailer(series) || foundTrailer);
  $effect(() => {
    const tvdb = series.ProviderIds?.Tvdb;
    if (pickTrailer(series) || !tvdb) return;
    return untrack(() => findShowTrailer(tvdb, (t) => (foundTrailer = t)));
  });
  const genres = $derived((series.Genres || []).slice(0, 3).join(' · '));
  const yr = $derived(
    yearOf(series) + (series.Status === 'Continuing' ? '–' : series.EndDate && series.EndDate.slice(0, 4) != yearOf(series) ? '–' + series.EndDate.slice(0, 4) : '')
  );
  const nSeasons = $derived(seasons.filter((s) => (s.IndexNumber ?? 1) > 0).length);
  const badges = $derived(techBadges(badgeEp || series, series));
  const created = $derived((series.People || []).find((/** @type {Jf.BaseItemPerson} */ p) => /creator/i.test(p.Role || '')) || null);
  const overview = $derived((series.Overview || '') + (created ? ' Created by ' + created.Name + '.' : ''));
  const people = $derived((series.People || []).filter((/** @type {Jf.BaseItemPerson} */ p) => p.Type === 'Actor').slice(0, 14));

  /* the episode Resume/Play starts: NextUp, else the first unwatched (or the
   * first) of the season it opened on; one already watched (without a NextUp
   * episode, on a season whose every episode is) reads "Play again" */
  const next = $derived(nextUp || eps.find((e) => !e.UserData?.Played) || eps[0] || null);
  const nextSec = $derived(next ? resumeSecOf(next) : 0);
  const nextResume = $derived(!!next && nextSec > 30 && !next.UserData?.Played);
  const sPlayed = $derived(!!series.UserData?.Played);
  let seriesUd = $state(/** @type {Jf.UserItemData | null} */ (null));
  const seriesWatched = $derived(seriesUd ? !!seriesUd.Played : sPlayed);
  /* a caught-up viewer of a running show reads above the title when the next
   * episode airs. Not while one is downloading, nor while one that aired has
   * no file yet (after the library's last episode: the last one with a file,
   * or the last season's episode count where that reaches further):
   * that one is their next, and the date would name the episode after it. */
  const airsNext = $derived.by(() => {
    if (!seriesWatched || !upcoming || pendEps.length) return '';
    const last = seasons.reduce((/** @type {Jf.BaseItemDto | null} */ a, s) => ((s.IndexNumber ?? 0) > (a?.IndexNumber ?? 0) ? s : a), null);
    if (!last || airedMissing(meta?.episodes, today, last.IndexNumber ?? 0, last.ChildCount ?? 0)) return '';
    return 'Next episode airs ' + airDay(upcoming.air_date, today);
  });

  function withCtx() {
    P.detailItem = series;
    P.series = series;
    P.seasons = seasons;
  }
  /** @param {string} id */
  function playEp(id) {
    withCtx();
    playEpisode(id);
  }
  /** @param {Jf.BaseItemDto} e */
  function startOver(e) {
    withCtx();
    const epoch = S.epoch; // Back (or another page) while the item loads → don't start
    /** @type {Promise<Jf.BaseItemDto>} */ (api(itemPath(e.Id)))
      .then((ep) => {
        if (dead || S.epoch !== epoch) return;
        if (!ep.Genres?.length) ep.Genres = series.Genres;
        playItem(ep, 0);
      })
      .catch((err) => !dead && S.epoch === epoch && toast('Couldn’t start this episode: ' + errText(err)));
  }

  /* optimistic once confirmed in the action sheet (DET-11): the tick flips (and pops)
   * at once, a failure puts it back with the toast; no spinner */
  let busyWatched = false;
  function toggleSeries() {
    if (busyWatched) return;
    const was = seriesUd;
    const want = !seriesWatched;
    busyWatched = true;
    seriesUd = { ...(seriesUd || series.UserData || {}), Played: want };
    setPlayed(series.Id, want)
      .then((ud) => {
        if (dead) return;
        seriesUd = ud || { Played: want };
        toast(want ? 'Marked the whole series as watched' : 'Marked the whole series as unwatched');
        refreshAll();
      })
      .catch((e) => {
        if (!dead) seriesUd = was;
        toast('Couldn’t update: ' + errText(e));
      })
      .finally(() => (busyWatched = false));
  }
  $effect(() => {
    void series;
    seriesUd = null;
  });

  /* Per surface, the other build's branch folds away. Both restart the episode
   * Resume starts, from its beginning; the label names it, so it never reads
   * as starting the show over (the phone's caption is short: the season is
   * on the Resume button above). Phone: then Download, what is left to watch
   * of the shown season, saved in one go (lib/seasonsave.js) */
  const actions = $derived([
    trailer && { id: 'trailer', icon: 'trailer', label: 'Trailer', onclick: () => openTrailer(trailer, { title: series.Name, art: bg, more: trailerIds(series) }) },
    { id: 'watched', icon: 'check-circle', label: !seriesWatched ? 'Mark as watched' : 'Watched', on: seriesWatched, onclick: seriesMenu },
    ...(__WEB__
      ? [nextResume && { id: 'restart', icon: 'restart', label: 'Restart ' + seLabel(next), onclick: () => startOver(next) }]
      : [
          nextResume && { id: 'restart', icon: 'restart', label: 'Restart E' + (next.IndexNumber ?? 0), onclick: () => startOver(next) },
          offlineSupported() && seasonAction(eps)
        ])
  ]);

  /* ------------------------------------------------------------- pills */
  const pills = $derived([
    ...seasons.map((s, i) => ({
      key: 's' + i,
      label: s.Name || 'Season ' + s.IndexNumber,
      active: pidx == null && i === idx,
      watched: !!s.UserData?.Played && s.ChildCount !== 0
    })),
    ...pendSeasons.map((n) => {
      const its = pendEps.filter((p) => p.season === n);
      const pct = its.length ? Math.round((its.reduce((a, p) => a + (p.progress || 0), 0) / its.length) * 100) : 0;
      return { key: 'p' + n, label: 'Season ' + n, active: pidx === n, dim: true, pct };
    }),
    ...newSeasons.map((n) => ({ key: 'n' + n.season, label: 'Season ' + n.season, active: pidx === n.season, dim: true }))
  ]);

  /* the selected pill is a news season: what the page says in place of rows */
  const newSel = $derived(newSeasons.find((n) => n.season === pidx) || null);
  const newState = $derived(newSel ? searchState(newSel) : null);
  const newText = $derived.by(() => {
    if (!newSel) return '';
    if (newSel.kind === 'upcoming') return newsLine(newSel) + (newSel.premiere && newSel.monitored ? ' · Downloads when it airs' : '');
    if (newState === 'searching') return 'Searching…';
    if (newState === 'none') return 'Nothing found yet';
    if (newState === 'found') return 'Found — on its way into your library';
    return newsLine(newSel);
  });

  /* A season picked while the pills are pinned: start its list at the top,
   * right under the pinned pills, instead of mid-way down the new list. */
  let gapEl = $state(/** @type {HTMLDivElement | null} */ (null));
  function toListTop() {
    const sc = gapEl?.closest('.screen');
    if (!sc) return;
    const nav = safeInsets().top + 56;
    const at = /** @type {HTMLDivElement} */ (gapEl).offsetTop + /** @type {HTMLDivElement} */ (gapEl).offsetHeight - nav;
    if (sc.scrollTop > at) sc.scrollTop = at;
  }

  /** @param {string} key */
  function pick(key) {
    toListTop();
    const at = (/** @type {string} */ k) => pills.findIndex((p) => p.key === k);
    const was = pills.findIndex((p) => p.active);
    const dir = Math.sign(at(key) - was) || 1;
    if (key[0] === 's') {
      const i = +key.slice(1);
      if (i === idx && pidx == null) return;
      loadSeason(i, false, dir);
    } else {
      if (pidx === +key.slice(1)) return;
      seasonReq++;
      clearTimeout(staleTimer);
      stale = false;
      pidx = +key.slice(1);
      idx = -1;
      eps = [];
      epsSeason = pidx;
      epErr = null;
      loading = false;
      listIn(dir);
    }
  }

  /* ------------------------------------------------------- watched state */
  /** @param {Jf.BaseItemDto} e */
  function toggleEp(e) {
    const want = !e.UserData?.Played;
    setPlayed(e.Id, want)
      .then((ud) => {
        if (dead) return;
        e.UserData = ud || { ...e.UserData, Played: want, PlayedPercentage: 0, PlaybackPositionTicks: 0 };
        toast('E' + (e.IndexNumber ?? 0) + (want ? ' marked as watched' : ' marked as unwatched'));
        refreshAll();
      })
      .catch((err) => toast('Couldn’t update: ' + errText(err)));
  }

  /** @param {Jf.BaseItemDto} e */
  async function markUpTo(e) {
    const n = e.IndexNumber ?? 0;
    const todo = eps.filter((x) => (x.IndexNumber ?? 0) <= n && !x.UserData?.Played);
    try {
      for (const x of todo) {
        const ud = await setPlayed(x.Id, true);
        if (dead) return;
        x.UserData = ud || { ...x.UserData, Played: true, PlayedPercentage: 0, PlaybackPositionTicks: 0 };
      }
      toast('Marked E1–E' + n + ' as watched');
    } catch (err) {
      toast('Couldn’t update: ' + errText(/** @type {VR.ApiError} */ (err)));
    }
    refreshAll();
  }

  /** @param {number} i */
  function toggleSeason(i) {
    const s = seasons[i];
    if (!s) return;
    const want = !(s.UserData?.Played && s.ChildCount !== 0);
    setPlayed(s.Id, want)
      .then((ud) => {
        if (dead) return;
        s.UserData = ud || { ...s.UserData, Played: want };
        toast((s.Name || 'Season') + (want ? ' marked as watched' : ' marked as unwatched'));
        refreshAll();
      })
      .catch((err) => toast('Couldn’t update: ' + errText(err)));
  }
  const seasonDone = (/** @type {Jf.BaseItemDto | null | undefined} */ s) => !!s?.UserData?.Played && s.ChildCount !== 0;

  /* ------------------------------------------------------ context menus */
  /** The long-press menu: an episode row (`ep`), a season pill (`pill`) or a downloading row (`pend`).
   * @typedef {{ open: boolean, rect: DOMRect | null, items: VR.CtxItem[], ep: Jf.BaseItemDto | null,
   *   pill: { label: string, watched: boolean, active: boolean } | null, pend?: Reel.ActivityItem, label: string | null | undefined }} SeriesMenu */
  let menu = $state(/** @type {SeriesMenu} */ ({ open: false, rect: null, items: [], ep: null, pill: null, label: '' }));

  /* A downloading/queued row: long-press → "Cancel download…" → the action
   * sheet confirms (ACT-01; it used to be a second menu at the same spot). */
  /** @param {Reel.ActivityItem} p @param {VR.LongPressDetail} d */
  function pendMenu(p, d) {
    menu = {
      open: true,
      rect: d.rect,
      ep: null,
      pill: null,
      pend: p,
      label: 'Episode ' + (p.episode ?? '') + ' download',
      items: [{ label: 'Cancel download…', icon: 'x', danger: true, action: () => confirmMenu(confirmItems(cancelWhat(p), packOf(p).length, () => cancelItem(p))) }]
    };
  }

  /* Download to the phone (lib/offline.svelte.js) — or, once queued, go see it. */
  /** @param {Jf.BaseItemDto} e @returns {VR.CtxItem} */
  function dlItem(e) {
    const d = OFF.list.find((x) => x.id === e.Id && x.user === cfg.userId);
    if (!d) return { label: 'Download episode', icon: 'download', action: () => openSheetR('offline', { item: e }) };
    return { label: d.state === 'done' ? 'Downloaded — open Downloads' : 'Downloading — open Downloads', icon: d.state === 'done' ? 'check-circle' : 'download', action: () => pushRouteR('downloads') };
  }

  /** @param {Jf.BaseItemDto} e @param {VR.LongPressDetail} d */
  function epMenu(e, d) {
    const played = !!e.UserData?.Played;
    const n = e.IndexNumber ?? 0;
    const s = seasons[idx];
    const inProg = resumeSecOf(e) > 30 && !played;
    menu = {
      open: true,
      rect: d.rect,
      ep: e,
      pill: null,
      label: 'Episode ' + n + (e.Name ? ', ' + e.Name : ''),
      items: /** @type {VR.CtxItem[]} */ ([
        { label: inProg ? 'Resume' : 'Play', icon: 'play', action: () => playEp(e.Id) },
        inProg && { label: 'Play from beginning', icon: 'restart', action: () => startOver(e) },
        { label: played ? 'Mark as unwatched' : 'Mark as watched', icon: played ? 'eye-off' : 'check-circle', action: () => toggleEp(e) },
        /* only when it does more than "Mark as watched" would */
        n > 1 && eps.some((x) => (x.IndexNumber ?? 0) < n && !x.UserData?.Played) && { label: 'Mark E1–E' + n + ' as watched', icon: 'check', action: () => markUpTo(e) },
        s && { sep: true },
        s && { label: 'Mark ' + (s.Name || 'season') + (seasonDone(s) ? ' as unwatched' : ' as watched'), icon: 'check-circle', action: () => toggleSeason(idx) },
        offlineSupported() && { sep: true },
        offlineSupported() && dlItem(e)
      ].filter(Boolean))
    };
  }

  /* The whole series in one tap is a lot to undo — the action sheet confirms it
   * (ACT-01). Unwatching drops every resume point, so that one is red. */
  async function seriesMenu() {
    const un = seriesWatched;
    const ok = await confirm({
      title: series.Name,
      message: un ? 'Every episode goes back to unwatched, resume points included.' : 'Every episode is marked as watched.',
      action: un ? 'Mark the Whole Series as Unwatched' : 'Mark the Whole Series as Watched',
      danger: un
    });
    if (ok && !dead && seriesWatched === un) toggleSeries();
  }

  /** @param {string} key @param {VR.LongPressDetail} d */
  function pillMenu(key, d) {
    if (key[0] !== 's') return;
    const i = +key.slice(1);
    const s = seasons[i];
    if (!s) return;
    menu = {
      open: true,
      rect: d.rect,
      ep: null,
      pill: { label: s.Name || 'Season ' + s.IndexNumber, watched: seasonDone(s), active: i === idx && pidx == null },
      label: s.Name,
      items: [{ label: 'Mark ' + (s.Name || 'season') + (seasonDone(s) ? ' as unwatched' : ' as watched'), icon: 'check-circle', action: () => toggleSeason(i) }]
    };
  }

  /* ------------------------------------------------------- row helpers */
  /** @param {Jf.BaseItemDto} e */
  function epImg(e) {
    /* web: a card is up to 18.5 % of the window wide (pages.css), on a phone's
     * browser its still ~150 px — 640 on a HiDPI screen (E-09) */
    return imgUrl(e, 'Primary', { w: __WEB__ ? pickSize(Math.max(150, innerWidth * 0.185), [320, 640]) : 320 }) || imgUrl(e, 'Thumb', { w: __WEB__ ? pickSize(Math.max(150, innerWidth * 0.185), [320, 640]) : 320 });
  }
  /** @param {Jf.BaseItemDto} e */
  function epNum(e, withSeason = false) {
    return [withSeason ? 'S' + (e.ParentIndexNumber ?? 0) : '', 'E' + (e.IndexNumber ?? 0), runtimeOf(e.RunTimeTicks)].filter(Boolean).join(' · ');
  }
  /* ---- nav bar: solid once the backdrop has scrolled under it ---- */
  let heroH = $state(440);
  let solid = $state(false);
  const solidAt = $derived(solidPoint(heroH));
</script>

<main class="screen" use:lateIn={late} use:scrollPast={{ y: solidAt, onchange: (s) => (solid = s) }}>
  <DetailHero src={bg} item={series} {late} bind:height={heroH} />
  <div class="detail__body">
    <div class="detail__head">
      <!-- a running show the viewer has watched to the end holds the line from
           the first paint: the date comes with a later answer and must not push
           the title and Play down. A show with episodes left never shows it -->
      {#if series.Status === 'Continuing' && seriesWatched}<p class="detail__eyebrow detail__eyebrow--held">{#if airsNext}<Badge icon="clock" text={airsNext} />{/if}</p>{/if}
      <TitleArt class="detail__title {series.Name.length > 38 ? 'detail__title--long' : ''}" item={series} text={series.Name} />
      <MetaLine
        parts={[yr, nSeasons ? nSeasons + (nSeasons === 1 ? ' season' : ' seasons') : '']}
        rating={series.CommunityRating}
        cert={series.OfficialRating}
      />
      {#if genres}<p class="detail__genres">{genres}</p>{/if}
    </div>
    {#if next}
      {#if nextResume}
        <div class="detail__resume"><ProgressBar p={progressOf(next)} /><span><span class="detail__resume-ep">{next.Name || seLabel(next)}</span><span class="detail__resume-left">{' · ' + leftOf(next)}</span></span></div>
      {/if}
      <Button variant="primary" block icon="play" onclick={() => playEp(next.Id)}>{nextResume ? 'Resume' : next.UserData?.Played ? 'Play again' : 'Play'} {seLabel(next)}</Button>
    {:else if loading}
      <Skeleton kind="pill" />
    {/if}
    <ActionBar {actions} />
    <Overview text={overview} />
    {#if badges.length}
      <TechBadges {badges} />
    {:else if loading && !badgeEp && series.RecursiveItemCount}
      <!-- the badges come with the first episode's answer: hold their row
           (when the show has files at all) so the pills don't drop under the finger -->
      <div class="detail__badgeslot" aria-hidden="true"></div>
    {/if}
  </div>

  {#if seasonsErr}
    <div class="detail__cardwrap">
      <LoadError card title="Couldn’t load the seasons" error={seasonsErr} retry={openSeasons} />
    </div>
  {:else}
    <div class="detail__gap" bind:this={gapEl}></div>
    <SeasonPills {pills} onpick={pick} onlong={pillMenu} onpress={warm} />
    <div class="episodes detail__episodes {stale ? 'detail__episodes--stale' : ''}" bind:this={listEl}>
      {#if loading && !rows.length}
        {#each [0, 1, 2] as i (i)}
          <div class="detail__epskel detail__skel-late"><Skeleton kind="thumb" /><div class="skel-stack"><Skeleton kind="line" w="40%" /><Skeleton kind="line" w="80%" /></div></div>
        {/each}
      {:else if epErr}
        <div class="detail__cardwrap">
          <LoadError card title="Couldn’t load the episodes" error={epErr} retry={() => loadSeason(idx, true)} />
        </div>
      {:else if newSel}
        {@const it = newSel}
        <div class="detail__newseason">
          {#if it.kind === 'aired'}
            <StateMessage icon="download" title={'Season ' + it.season + ' isn’t in your library yet'} text={newText}>
              {#snippet actions()}
                <Button
                  variant={newState === 'searching' || newState === 'found' ? 'surface' : 'primary'}
                  busy={newState === 'searching'}
                  disabled={newState === 'found'}
                  onclick={() => getSeason(it)}>{newState === 'searching' ? 'Searching' : newState === 'found' ? 'Found' : newState === 'none' ? 'Retry' : 'Get season ' + it.season}</Button
                >
              {/snippet}
            </StateMessage>
          {:else}
            <StateMessage icon="clock" title={'Season ' + it.season + ' isn’t out yet'} text={newText} />
          {/if}
        </div>
      {:else if !rows.length}
        <p class="detail__empty">No episodes in this season yet.</p>
      {:else}
        {#each rows as row (row.k)}
          {#if row.p}
            {@const p = row.p}
            {@const em = epMeta.get(p.season + ':' + p.episode)}
            <EpisodeRow
              img={em?.still || null}
              num={epTitle(em?.title, p.episode_title) ? 'E' + (p.episode ?? '?') : ''}
              title={epTitle(em?.title, p.episode_title) || 'Episode ' + (p.episode ?? '')}
              overview={em?.overview || ''}
              status={isCancelling(p) ? 'Cancelling…' : pendStatus(p)}
              dl={dlOf(p)}
              class={isCancelling(p) ? 'is-cancelling' : ''}
              onlongpress={isCancelling(p) || !canCancelPack(p) ? null : (d) => pendMenu(p, d)}
            />
          {:else if row.u}
            {@const u = row.u}
            <EpisodeRow
              img={u.still || null}
              num={epTitle(u.title) ? 'E' + u.episode : ''}
              title={epTitle(u.title) || 'Episode ' + u.episode}
              status={airsLine(u.air_date, today)}
              dl={{ status: 'queued', p: 0 }}
            />
          {:else}
            {@const e = row.e}
            {@const eud = e.UserData || {}}
            <EpisodeRow
              img={epImg(e)}
              num={epNum(e)}
              title={e.Name || 'Episode ' + (e.IndexNumber ?? '')}
              overview={e.Overview || ''}
              watched={!!eud.Played}
              progress={progressOf(e)}
              status={progressOf(e) ? leftOf(e) : next && e.Id === next.Id && !eud.Played ? 'Up next' : ''}
              onclick={() => playEp(e.Id)}
              onlongpress={(d) => epMenu(e, d)}
            />
          {/if}
        {/each}
      {/if}
    </div>
  {/if}

  <CastRail {people} />
  {#if similar.length}
    <Rail title="More Like This">
      {#each similar as s (s.Id)}<Tile item={s} onclick={() => openItem(s.Id, s.Type)} />{/each}
    </Rail>
  {/if}
</main>
<NavBar title={series.Name} {solid} />

{#snippet pillPreview()}
  <span class="pill {(/** @type {NonNullable<SeriesMenu["pill"]>} */ (menu.pill)).active ? 'pill--active' : ''}">{#if (/** @type {NonNullable<SeriesMenu["pill"]>} */ (menu.pill)).watched}<span class="tick"><Icon name="check" /></span>{/if}{(/** @type {NonNullable<SeriesMenu["pill"]>} */ (menu.pill)).label}</span>
{/snippet}
{#snippet pendPreview()}
  {@const p = (/** @type {{ pend: Reel.ActivityItem }} */ (menu)).pend}
  {@const em = epMeta.get(p.season + ':' + p.episode)}
  <EpisodeRow preview img={em?.still || null} num={'S' + (p.season ?? '?') + ' · E' + (p.episode ?? '?')} title={em?.title || p.episode_title || ''} status={pendStatus(p)} dl={dlOf(p)} />
{/snippet}
{#snippet epPreview()}
  <EpisodeRow preview img={epImg(/** @type {Jf.BaseItemDto} */ (menu.ep))} num={epNum(/** @type {Jf.BaseItemDto} */ (menu.ep), true)} title={(/** @type {Jf.BaseItemDto} */ (menu.ep)).Name || ''} />
{/snippet}
<ContextMenu
  open={menu.open}
  rect={menu.rect}
  items={menu.items}
  label={menu.label}
  preview={menu.ep ? epPreview : menu.pill ? pillPreview : menu.pend ? pendPreview : undefined}
  fit={menu.pill ? 'rect' : 'card'}
  onclose={() => (menu = { ...menu, open: false })}
/>
