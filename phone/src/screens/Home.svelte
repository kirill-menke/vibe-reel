<script>
  /* Home — hero carousel + rails (design screens/02-home*.html).
   *
   * Data logic ported from the TV's src/screens/Home.svelte:
   *   Continue Watching  /UserItems/Resume: the latest one is the hero's first
   *                      slide, the rail lists the others (`rail`)
   *   Next Up            /Shows/NextUp, minus series already in Continue Watching
   *                      (counted before the hide filter, as on the TV). On the
   *                      web these episodes join the Continue Watching rail
   *                      instead of having a rail of their own, merged with the
   *                      titles in progress by what was watched last (paintWeb;
   *                      a show's date from `played`, the episodes played last)
   *   Recently added     /Items/Latest (movies; shows)
   *   Trending           mlTrending via lookup.svelte.js (session cache), tiles open
   *                      through lookupOpener() like the TV's rails / Search
   *   Remove from CW/NU  homehide.js (local, per account) + toast with Undo
   *
   * The screen stays mounted for the session (phone router), so instead of the
   * TV's remount-per-visit it refetches the play-state rails when the player
   * modal closes (R.playerClosed), after a watched toggle, when it comes back
   * into view after a while — and, with no gesture, whenever
   * lib/freshness.svelte.js sees the library change on the server (added,
   * watched elsewhere, an import landing; it also asks on every return to the
   * foreground): only the rails it touches, applied once the finger is off the
   * screen, scroll kept. A rail whose answer matches what is shown (same
   * items, positions, art: railSig) isn't touched at all.
   *
   * Cold start: Home paints synchronously from the last session's snapshot
   * (lib/homesnap.svelte.js, seeded into the api.js store) and the live
   * answers replace it the way a background change does. While `stale`, a
   * Continue Watching / Next Up / hero start waits for the live item (a
   * snapshot item has no MediaSources). Without the server (conn.offline)
   * nothing starts, except on the phone a title saved on the iPhone: its
   * copy plays (playSaved), and every other Continue Watching / Next Up
   * tile is shown disabled (offTile). Every rail change animates the same
   * way: a new tile grows in, a removed one shrinks away, the rest glide
   * (flip), and a rail that empties folds its height (polish HOME-03/04). */
  import { onMount, onDestroy, untrack, tick } from 'svelte';
  import { flip } from 'svelte/animate';
  import { slide } from 'svelte/transition';
  import TopBar from '../components/TopBar.svelte';
  import TitleArt from '../components/TitleArt.svelte';
  import Tile from '../components/Tile.svelte';
  import Rail from '../components/Rail.svelte';
  import Button from '../components/Button.svelte';
  import Icon from '../components/Icon.svelte';
  import ProgressBar from '../components/ProgressBar.svelte';
  import Skeleton from '../components/Skeleton.svelte';
  import LoadError from '../components/LoadError.svelte';
  import StateMessage from '../components/StateMessage.svelte';
  import ContextMenu from '../components/ContextMenu.svelte';
  import { R } from '../lib/router.svelte.js';
  import { scrollPast, pullStretch, longpress } from '../lib/gestures.js';
  import { onLibraryChange, rebase, whenSettled, keepScroll } from '../lib/freshness.svelte.js';
  import { reducedMotion, rm, rmOut, DUR, easeSheet } from '../lib/safe.js';
  import { avgColor, blurFor } from '../lib/blurhash.js';
  import { seedHome, saveHome, homeSnap } from '../lib/homesnap.svelte.js';
  import { HeroCarousel, heroArt } from '../lib/carousel.js';
  import { artId, keyArt, askKeyArt, noKeyArt, heroSize, blurSize, upright } from '../lib/keyart.svelte.js';
  import { lightOfHash } from '../lib/artlight.js';
  import { conn } from '../lib/conn.svelte.js';
  import { entryOf, playOffline } from '../lib/offline.svelte.js';
  import { cfg } from '$lib/config.js';
  import { api, qs, imgUrl, revalidate, cached, empty, errText, itemPath, ITEM_FIELDS, pickSize } from '$lib/api.js';
  import { ticksToSec, yearOf } from '$lib/format.js';
  import { S, openItem, openLogin, openSearch, openPending } from '$lib/nav.svelte.js';
  import { playItem, playFromHome, videoEl } from '$lib/player.svelte.js';
  import { setPlayed } from '$lib/played.js';
  import { hiddenFilter, hideFromHome } from '$lib/homehide.js';
  import { toast } from '$lib/toast.svelte.js';
  import { onReconnect } from '$lib/reconnect.js';
  import { trending as trend, refreshTrending, lookupOpener, inLibrary, addState, addToLibrary, lookupGroup, findJellyfin } from '$lib/lookup.svelte.js';
  import { act, pendingGroups, matchGroup, unclaimedGroups, tileStatus } from '$lib/activity.svelte.js';
  import { isCancelling } from '$lib/cancel.svelte.js';
  import { pendingMenu } from '../lib/pendmenu.js';
  import { posterThumb } from '$lib/medialib.js';
  import { tilePlay, playLabel } from '../../../web/src/lib/tileplay.js';
  import { newTabItem } from '../../../web/src/lib/tabintent.js';
  import { byRecency } from '../../../web/src/lib/cworder.js';
  import { etaText, downloadOf } from './Library.svelte';

  let { params = {}, active = false } = $props();

  /* ------------------------------------------------------------ data ---- */
  const uid = cfg.userId;
  const IMG = 'Primary,Backdrop,Thumb,Logo'; // Logo: the hero's title
  // what a Recently Added tile and a "new" hero slide show; no Overview: nothing here prints one
  const LATEST_FIELDS = 'Genres,ProductionYear,PremiereDate,ProviderIds,RunTimeTicks';
  const U = /** @type {Record<VR.HomeRailKey, string>} */ ({
    resume: '/UserItems/Resume' + qs({ userId: uid, Limit: 16, MediaTypes: 'Video', Fields: ITEM_FIELDS, EnableImageTypes: IMG }),
    nextup:
      '/Shows/NextUp' +
      qs({ UserId: uid, Limit: 16, Fields: ITEM_FIELDS, EnableImageTypes: IMG, EnableResumable: false, EnableRewatching: false }),
    movies: '/Items/Latest' + qs({ userId: uid, Limit: 16, IncludeItemTypes: 'Movie', Fields: LATEST_FIELDS, EnableImageTypes: IMG }),
    shows: '/Items/Latest' + qs({ userId: uid, Limit: 16, IncludeItemTypes: 'Series', Fields: LATEST_FIELDS, EnableImageTypes: IMG })
  });
  // the web orders its Continue Watching rail by when each show was watched last (paintWeb)
  if (__PHONE__ && __WEB__) {
    U.played =
      '/Items' +
      qs({ userId: uid, IncludeItemTypes: 'Episode', Recursive: true, Filters: 'IsPlayed', SortBy: 'DatePlayed', SortOrder: 'Descending', Limit: 16, EnableUserData: true, EnableImages: false, EnableTotalRecordCount: false });
  }

  let loading = $state(true);
  let failed = $state(/** @type {VR.ApiError | null} */ (null)); // the error when both core rails failed with nothing painted
  let retrying = $state(false);
  let painted = $state(false);
  let dead = false;
  let gen = 0;
  let lastLoad = 0;

  /* raw: a repaint replaces a rail (or keeps it, see keep()), never mutates
   * it — deep proxies over ~16 items with MediaSources each bought nothing */
  let resume = $state.raw(/** @type {Jf.BaseItemDto[]} */ ([]));
  let nextUp = $state.raw(/** @type {Jf.BaseItemDto[]} */ ([]));
  let movies = $state.raw(/** @type {Jf.BaseItemDto[]} */ ([]));
  let shows = $state.raw(/** @type {Jf.BaseItemDto[]} */ ([]));
  /** @type {VR.HomeRaw | null} */
  let lastRaw = null; // unfiltered server answer: removals / undo repaint from it
  /** @type {Partial<VR.TrendingState>} */
  let snapTrend = $state.raw({}); // the snapshot's Trending lists, until the live ones land
  const trendShows = $derived(trend.tv || snapTrend.tv || []);
  const trendMovies = $derived(trend.movie || snapTrend.movie || []);

  /** @param {VR.HomeRaw} r */
  function paint(r) {
    lastRaw = r;
    homeSnap.shown = true;
    const hidden = hiddenFilter();
    const all = r.resume?.Items || [];
    if (__PHONE__ && __WEB__) {
      paintWeb(r, all, hidden);
      return;
    }
    const cw = all.filter((i) => !hidden.cw(i));
    const watching = new Set(all.map((i) => i.SeriesId).filter(Boolean));
    const next = (r.nextup?.Items || []).filter((i) => !watching.has(i.SeriesId) && !hidden.nu(i));
    /* nothing in progress: the first next episode is the hero's (`slides`,
     * kind 'next'), not a tile of Next Up. It rides in `resume`, marked by
     * `nextIds` as on the web, and the rail leaves the hero's title out. */
    const lead = cw.length ? [] : next.slice(0, 1);
    nextIds = new Set(lead.map((i) => i.Id));
    resume = keep(resume, cw.concat(lead));
    nextUp = keep(nextUp, lead.length ? next.slice(1) : next);
    movies = keep(movies, arr(r.movies));
    shows = keep(shows, arr(r.shows));
  }
  /* The web's paint: one Continue Watching rail answers "what do I go on
   * with" — the titles in progress and the next episodes of the other shows
   * being watched, by what was watched last (cworder.js; the first one is the
   * hero). `nextUp` stays empty, so the markup draws no second rail; `nextIds`
   * says which cells of the one rail are next episodes (no progress, their
   * own caption, hidden per series). On the phone it holds at most the one
   * episode the hero plays next. */
  /** @type {Set<string | undefined>} */
  let nextIds = new Set();
  /** @param {VR.HomeRaw} r @param {Jf.BaseItemDto[]} all @param {ReturnType<typeof hiddenFilter>} hidden */
  function paintWeb(r, all, hidden) {
    const watching = new Set(all.map((i) => i.SeriesId).filter(Boolean));
    const next = (r.nextup?.Items || []).filter((i) => !watching.has(i.SeriesId) && !hidden.nu(i));
    nextIds = new Set(next.map((i) => i.Id));
    resume = keep(resume, byRecency(all.filter((i) => !hidden.cw(i)), next, r.played?.Items || []));
    movies = keep(movies, arr(r.movies));
    shows = keep(shows, arr(r.shows));
  }
  /** @param {VR.HomeRailAnswer | null | undefined} d @returns {Jf.BaseItemDto[]} */
  const arr = (d) => (Array.isArray(d) ? d : d?.Items || []);

  /* What a tile or the hero shows of an item: a repaint keeps the old object
   * of an item whose signature didn't change, and the old array when none
   * did — Svelte then has nothing to reconcile (no flip measuring every tile,
   * no prop updates). Every repaint used to rebuild all four rails as deep
   * proxies, and a background check compared them by JSON.stringify of whole
   * items, MediaSources included (~200 KB a rail, twice). Plays never read
   * a rail's copy for its MediaSources: they take lastRaw's (currentItem). */
  const ud = (/** @type {Jf.UserItemData | null | undefined} */ u) => (u ? [u.PlaybackPositionTicks, u.PlayedPercentage, u.Played, u.UnplayedItemCount] : 0);
  const itemSig = (/** @type {Jf.BaseItemDto} */ it) =>
    JSON.stringify([
      it.Id, it.Type, it.Name, it.SeriesName, it.SeriesId, it.IndexNumber, it.ParentIndexNumber, it.RunTimeTicks,
      it.ProductionYear, it.PremiereDate, it.Genres?.[0], it.ImageTags, it.BackdropImageTags?.[0],
      it.ParentBackdropImageTags?.[0], it.ParentThumbImageTag, it.ParentLogoImageTag, it.SeriesPrimaryImageTag, it.ProviderIds,
      !!it.ImageBlurHashes, !!it.MediaSources, ud(it.UserData)
    ]);
  /** @type {WeakMap<Jf.BaseItemDto, string>} */
  const sigs = new WeakMap(); // item → itemSig (answers are never mutated)
  /** @param {Jf.BaseItemDto} it */
  function sigOf(it) {
    let x = sigs.get(it);
    if (x === undefined) sigs.set(it, (x = itemSig(it)));
    return x;
  }
  const railSig = (/** @type {VR.HomeRailAnswer | null | undefined} */ d) => arr(d).map(sigOf).join('\n');
  /** @param {Jf.BaseItemDto[]} prev @param {Jf.BaseItemDto[]} next @returns {Jf.BaseItemDto[]} */
  function keep(prev, next) {
    const old = new Map(prev.map((i) => [i.Id, i]));
    let changed = prev.length !== next.length;
    const out = next.map((it, k) => {
      const o = old.get(it.Id);
      if (!o || sigOf(o) !== sigOf(it)) return (changed = true), it;
      if (prev[k] !== o) changed = true;
      return o;
    });
    return changed ? out : prev;
  }

  /* ---- the last session's Home, painted before the first frame (HOME-03) */
  const PATHS = Object.values(U);
  let stale = $state(false); // painted from the snapshot; the live answers haven't landed
  {
    const snap = seedHome(PATHS);
    const rs = /** @type {Jf.QueryResult | null} */ (cached(U.resume)), nu = /** @type {Jf.QueryResult | null} */ (cached(U.nextup));
    if (snap && (rs || nu)) {
      snapTrend = snap.trend;
      paint({ resume: rs || empty(), nextup: nu || empty(), movies: cached(U.movies), shows: cached(U.shows) });
      painted = true;
      loading = false;
      stale = true;
      lastLoad = Date.now(); // the live load is on its way (onMount)
    }
  }
  const snapTrendGet = { get tv() { return trend.tv || snapTrend.tv; }, get movie() { return trend.movie || snapTrend.movie; } };
  const save = () => saveHome(PATHS, snapTrendGet);

  /* A start from a Continue Watching / Next Up item waits for the live answer
   * while Home shows the snapshot: whenLive() → true once it landed. */
  let inflight = 0;
  /** @type {((ok: boolean) => void)[]} */
  let liveWaiters = [];
  function whenLive() {
    if (!stale) return Promise.resolve(true);
    if (!inflight) loadFailed();
    return new Promise((res) => liveWaiters.push(res));
  }
  /** @param {boolean} ok */
  function settleLive(ok) {
    const w = liveWaiters;
    liveWaiters = [];
    for (const res of w) res(ok);
  }
  /* the current copy of a play-state item: a live one carries MediaSources,
   * a snapshot one doesn't (its rail's live answer failed) */
  /** @param {string} id @returns {Jf.BaseItemDto | null} */
  function currentItem(id) {
    for (const k of /** @type {('resume' | 'nextup')[]} */ (['resume', 'nextup'])) {
      const x = (lastRaw?.[k]?.Items || []).find((i) => i.Id === id);
      if (x) return x;
    }
    return null;
  }
  /* iOS lifts the <video>'s gesture restriction on a load() inside the tap —
   * the engine does it in play(), which a wait for the live item delays past
   * the tap, so do it here (same guard as play()) */
  function primeVideo() {
    const v = videoEl();
    if (v && !v.getAttribute('src')) {
      try {
        v.load();
      } catch {}
    }
  }
  let waiting = $state(/** @type {string | null} */ (null)); // id of the item a start is waiting for (pressed look)
  /* Without the server a title saved on this iPhone still starts: its copy,
   * from where the copy was left, or from where the item painted here was
   * left when that is later. */
  const saved = (/** @type {Jf.BaseItemDto} */ it) => entryOf(it.Id)?.state === 'done';
  /* …and a Continue Watching / Next Up tile that cannot start says so: faded
   * like the hero's disabled Resume, so the saved ones stand out (phone only) */
  const offTile = (/** @type {Jf.BaseItemDto} */ it) => !__WEB__ && conn.offline && !saved(it);
  /** @param {Jf.BaseItemDto} it */
  async function playSaved(it) {
    if (!saved(it)) return;
    waiting = it.Id;
    await playOffline(it.Id, { last: it });
    if (waiting === it.Id) waiting = null;
  }
  /** @param {Jf.BaseItemDto} it @param {(x: Jf.BaseItemDto) => unknown} start */
  async function playLive(it, start) {
    if (conn.offline) {
      if (!__WEB__) await playSaved(it);
      return;
    }
    if (!stale) {
      // a menu opened over the snapshot may hold its (MediaSources-less) copy
      const x = currentItem(it.Id);
      return start(x?.MediaSources ? x : it);
    }
    primeVideo();
    const ep = S.epoch;
    waiting = it.Id;
    const ok = await whenLive();
    if (waiting === it.Id) waiting = null;
    if (dead || S.epoch !== ep) return;
    const x = ok ? currentItem(it.Id) : null;
    if (x?.MediaSources) return start(x);
    toast(ok && !x ? '“' + titleOf(it) + '” isn’t in progress any more' : 'Couldn’t reach the server');
  }

  /* Each grab resolves to { d } or { d: last copy | empty, e } — a failure is
   * told apart from an empty rail. The last copy keeps its `e`: at a cold
   * start it is the snapshot's (no MediaSources, days-old positions), and a
   * failed load that passed it off as live cleared `stale` — a later tap then
   * resumed from the snapshot's position (REV-01). Timed out: a wedged
   * request must not spin forever. */
  /** @param {VR.HomeRailKey} k @returns {Promise<{ d: any, e?: any }>} d: the answer (or the fallback copy), e: the error */
  function grab(k) {
    const ctl = new AbortController();
    const t = setTimeout(() => ctl.abort(), 12000);
    return revalidate(U[k], { signal: ctl.signal })
      .then((d) => ({ d }))
      .catch((e) => ({ d: cached(U[k]) || (k === 'movies' || k === 'shows' ? [] : empty()), e }))
      .finally(() => clearTimeout(t));
  }

  /* Loads the Jellyfin rails (all of them unless `keys` says which).
   * Resolves true on success; a failure with something already painted keeps
   * the last good copy (no error card). */
  const KEYS = /** @type {VR.HomeRailKey[]} */ (Object.keys(U));
  /** @type {Set<VR.HomeRailKey>} */
  const failedKeys = new Set(); // rails whose last live answer failed (they show an older copy)
  /** @param {VR.HomeRailKey[]} [keys] */
  async function load(keys = KEYS) {
    const mine = ++gen;
    inflight++;
    let ok = false;
    try {
      ok = await loadRails(mine, keys);
    } finally {
      inflight--;
    }
    if (mine === gen) settleLive(ok);
    return ok;
  }
  /* Retry just the rails that failed (all of them before the first answer):
   * one Next Up that keeps failing used to keep `stale` set, and with it a
   * reload of all four rails every 30 s. */
  const loadFailed = () => load(failedKeys.size ? [...failedKeys] : KEYS);
  /** @param {number} mine @param {VR.HomeRailKey[]} keys */
  async function loadRails(mine, keys) {
    const got = await Promise.all(keys.map(grab));
    if (dead || mine !== gen) return false;
    const a = Object.fromEntries(keys.map((k, i) => [k, got[i]]));
    // everything failed (a full load: both play-state rails) — nothing live to show
    if (keys === KEYS ? a.resume.e && a.nextup.e : got.every((x) => x.e)) {
      if (!painted) failed = (a.resume || got[0]).e;
      loading = false;
      return false;
    }
    failed = null;
    lastLoad = Date.now();
    const r = { ...lastRaw };
    for (const k of keys) {
      if (a[k].e) failedKeys.add(k);
      else failedKeys.delete(k);
      // a retry that failed again keeps what is shown; a full load takes the
      // last good copy (grab's fallback), as before
      if (!a[k].e || keys === KEYS || !lastRaw) r[k] = a[k].d;
    }
    if (stale) {
      /* over the snapshot: applied like a background change — once no finger
       * is down, what's under it kept in place, tiles gliding to their spots */
      await whenSettled();
      if (dead || mine !== gen) return false;
      const restore = keepScroll(page);
      paint(r);
      // a rail that failed still shows its snapshot copy: stay stale for it
      stale = failedKeys.has('resume') || failedKeys.has('nextup');
      rewarm();
      await tick();
      restore();
    } else {
      paint(r);
      rewarm(); // resolved hero items carry play state: resolve them again
    }
    painted = true;
    loading = false;
    save();
    return true;
  }

  // LoadError contract: return the promise, clear the error only on success
  async function retry() {
    retrying = true;
    try {
      await load();
    } finally {
      retrying = false;
    }
  }

  /* A change on the server (lib/freshness.svelte.js): re-read just those rails
   * in the background, then paint them once no finger is on the screen, with
   * what's under it kept in place. Rails whose answer didn't change aren't
   * touched. */
  let page = $state(/** @type {HTMLElement | null} */ (null)); // the .screen scroller
  /** @param {VR.HomeRailKey[]} keys */
  async function quietLoad(keys) {
    if (loading || failed || dead || !lastRaw) return;
    // still on the snapshot (a rail's live answer failed): the change calls
    // for the whole live set, not a partial repaint over old copies (REV-01)
    if (stale) {
      if (!inflight) load();
      return;
    }
    const mine = gen;
    const got = await Promise.all(keys.map((k) => revalidate(U[k]).then((d) => /** @type {[VR.HomeRailKey, any]} */ ([k, d]), /** @returns {null} */ () => null)));
    if (dead || mine !== gen) return;
    await whenSettled();
    if (dead || mine !== gen || !lastRaw) return;
    const r = { ...lastRaw };
    let changed = false;
    for (const x of got) {
      if (!x) continue;
      failedKeys.delete(x[0]);
      // the fresh answer either way (its MediaSources are what a play takes);
      // a repaint only when something a tile shows changed
      if (railSig(x[1]) !== railSig(lastRaw[x[0]])) changed = true;
      r[x[0]] = x[1];
    }
    lastLoad = Date.now();
    if (!changed) {
      lastRaw = r;
      return;
    }
    const restore = keepScroll(page);
    paint(r);
    rewarm(); // resolved hero items carry play state
    await tick();
    restore();
    save();
  }
  onDestroy(
    onLibraryChange((c) => {
      const k = new Set();
      if (c.movie) k.add('movies');
      if (c.tv) k.add('shows').add('nextup');
      if (c.played || c.progress) k.add('resume');
      if (c.played) {
        k.add('nextup');
        if (__PHONE__ && __WEB__) k.add('played'); // the order of Continue Watching
        k.add(c.type === 'tv' ? 'shows' : 'movies'); // watched ticks, the hero's unwatched pick
      }
      if (k.size) quietLoad([...k]);
    })
  );

  onMount(() => {
    load();
    for (const t of /** @type {Reel.MediaType[]} */ (['tv', 'movie'])) refreshTrending(t, 10 * 60 * 1000).catch(() => {});
  });
  // fresh Trending lists go into the snapshot too
  $effect(() => {
    if ((trend.tv || trend.movie) && untrack(() => painted && !stale)) untrack(save);
  });
  onDestroy(() => (dead = true));

  /* Back online / in front / every 30 s: the error card retries; a rail that
   * failed retries alone. Painted from the snapshot and the live load failed
   * (offline start): back online, replace it (REV-01). A return after a long
   * time away no longer reloads every rail: freshness.svelte.js asks the
   * server on every return to the foreground and revalidates exactly the
   * rails that moved (any play elsewhere moves its last-played marker —
   * position, watched, another item), so the full reload repeated that and
   * could race its quietLoad. Trending isn't Jellyfin's: it refreshes here. */
  onDestroy(
    onReconnect(
      (why, away) => {
        if (why === 'visible') go(0); // back in front: the hero is on the title to resume
        if (failed && !retrying) return retry();
        if ((stale || failedKeys.size) && !inflight && !conn.offline) return loadFailed();
        if (why === 'visible' && /** @type {number} */ (away) > 10 * 60 * 1000) {
          for (const t of /** @type {Reel.MediaType[]} */ (['tv', 'movie'])) refreshTrending(t, 60 * 60 * 1000).catch(() => {});
        }
      },
      { every: 30000 }
    )
  );

  /* the server is reachable again (App's checkServer / the banner's Retry —
   * iOS may never fire `online` when only the tailnet comes back): a Home
   * still showing the snapshot loads the live rails (REV-01) */
  $effect(() => {
    if (!conn.offline && untrack(() => stale && !inflight && !dead && !loading)) untrack(loadFailed);
  });

  /* play state changed underneath: the player closed (engine invalidated the
   * SWR entries on its Stopped), so revalidate */
  let seenClosed = R.playerClosed;
  $effect(() => {
    const n = R.playerClosed;
    if (n === seenClosed) return;
    seenClosed = n;
    untrack(() => (go(0), load()));
  });

  /* back on the Home tab after a while (another client may have played on) */
  $effect(() => {
    if (!active) return;
    untrack(() => {
      if (painted && !loading && Date.now() - lastLoad > 60000) load();
    });
  });

  /* the Home tab shown again: the hero is on its first slide, the title to
   * resume (a page pushed from Home and left again keeps the slide) */
  let seenTab = R.tab;
  $effect(() => {
    const t = R.tab;
    if (t === seenTab) return;
    seenTab = t;
    if (t === 'home') untrack(() => go(0));
  });

  /* ------------------------------------------------------------ text ---- */
  /** @param {number} sec */
  function dur(sec) {
    const t = Math.max(1, Math.round(sec / 60));
    const h = Math.floor(t / 60);
    const m = t % 60;
    return h ? h + ' h' + (m ? ' ' + m + ' min' : '') : m + ' min';
  }
  const se = (/** @type {Jf.BaseItemDto} */ it) => (it.ParentIndexNumber != null || it.IndexNumber != null ? `S${it.ParentIndexNumber ?? 0} · E${it.IndexNumber ?? 0}` : '');
  /** @param {Jf.BaseItemDto} it */
  function leftOf(it) {
    const rem = ticksToSec(it.RunTimeTicks) - ticksToSec(it.UserData?.PlaybackPositionTicks);
    return rem > 0 ? dur(rem) + ' left' : '';
  }
  const isEp = (/** @type {Jf.BaseItemDto} */ it) => it.Type === 'Episode';
  /* Continue Watching items are in progress by definition — a rewatch keeps
   * Played: true next to its resume point (a rewatched episode: "26 min left" over
   * an empty bar, plus a watched tick on the tile). Show the position anyway. */
  const pct = (/** @type {Jf.BaseItemDto} */ it) => {
    if (__PHONE__ && __WEB__ && nextIds.has(it.Id)) return 0;
    const p = it.UserData?.PlayedPercentage;
    return p ? Math.min(100, p) / 100 : 0;
  };
  /** @param {...(string | number | null | undefined)} a */
  const join = (...a) => a.filter(Boolean).join(' · ');
  const cwSub = (/** @type {Jf.BaseItemDto} */ it) => (isEp(it) ? join(se(it), leftOf(it)) : leftOf(it) || String(yearOf(it) || ''));
  /* the rail tiles put the sub on the title's line, so on the phone it is
   * compact — "S2 · E4 · 23m left", "1h 12m left", "S1 · E4 · 45m"; the web's
   * wider tiles keep the long form of the hero above them ("1 h 12 min left") */
  /** @param {number} sec */
  function short(sec) {
    if (__WEB__) return dur(sec);
    const t = Math.max(1, Math.round(sec / 60));
    const h = Math.floor(t / 60);
    return h ? h + 'h' + (t % 60 ? ' ' + (t % 60) + 'm' : '') : t + 'm';
  }
  /** @param {Jf.BaseItemDto} it */
  function leftShort(it) {
    const rem = ticksToSec(it.RunTimeTicks) - ticksToSec(it.UserData?.PlaybackPositionTicks);
    return rem > 0 ? short(rem) + ' left' : '';
  }
  const cwTileSub = (/** @type {Jf.BaseItemDto} */ it) =>
    __PHONE__ && __WEB__ && nextIds.has(it.Id) ? nuTileSub(it) : isEp(it) ? join(se(it), leftShort(it)) : leftShort(it) || String(yearOf(it) || '');
  const nuTileSub = (/** @type {Jf.BaseItemDto} */ it) => join(se(it), it.RunTimeTicks ? short(ticksToSec(it.RunTimeTicks)) : '');
  const nextSub = (/** @type {Jf.BaseItemDto} */ it) => join(se(it), it.RunTimeTicks ? dur(ticksToSec(it.RunTimeTicks)) : '');
  const titleOf = (/** @type {Jf.BaseItemDto} */ it) => (isEp(it) ? it.SeriesName || it.Name : it.Name);
  const genreLine = (/** @type {Jf.BaseItemDto} */ it) => join(String(yearOf(it) || ''), it.Genres?.[0]);
  const thumbOf = (/** @type {Jf.BaseItemDto} */ it) => imgUrl(it, 'Thumb', { w: 760 }) || imgUrl(it, 'Backdrop', { w: 760 }) || imgUrl(it, 'Primary', { w: 760 });
  /* the loading placeholder takes the image's own colour (blurhash DC term) */
  const tintOf = (/** @type {Jf.BaseItemDto} */ it, /** @type {string | null | undefined} */ url) => avgColor(blurFor(it, url));
  const posterOf = (/** @type {Jf.BaseItemDto} */ it) => imgUrl(it, 'Primary', { h: 540 }); // = Tile's own pick for a poster

  /* ------------------------------------------------------------ hero ---- */
  /* The latest title in progress first (it is not in the rail below: `rail`),
   * then what's new in the library, five in all. A new series plays its next
   * (first) episode, resolved ahead. With nothing in progress the first one
   * is the next episode of the show watched last (kind 'next'), and a new
   * title only when there is none either. The web shows the first one only,
   * standing still: no paging, no motion; there it is the head of the one
   * Continue Watching rail, so a next episode whose show was watched after
   * every title in progress is the hero too (paintWeb). */
  const slides = $derived.by(() => {
    /** @type {VR.HomeSlide[]} */
    const out = [];
    // nothing in progress comes again as "new": the rail has it (by show:
    // a new slide of a series plays the episode the rail offers), and
    // neither does the show of the phone's next episode
    const have = new Set();
    for (const it of resume) {
      if (nextIds.has(it.Id)) {
        if (!out.length) out.push({ it, kind: 'next' });
        if (!__WEB__) have.add(it.SeriesId);
        break;
      }
      if (!out.length) out.push({ it, kind: 'cw' });
      have.add(it.SeriesId || it.Id);
    }
    // interleave movies and shows so two of the same kind don't sit together
    const mix = [];
    const m = movies.filter((i) => !i.UserData?.Played);
    const s = shows.filter((i) => !i.UserData?.Played);
    for (let i = 0; mix.length < 5 && (i < m.length || i < s.length); i++) {
      if (s[i]) mix.push(s[i]);
      if (m[i]) mix.push(m[i]);
    }
    for (const it of mix) {
      if (out.length >= 5) break;
      if (have.has(it.Id)) continue;
      have.add(it.Id);
      out.push({ it, kind: 'new' });
    }
    if (__PHONE__ && __WEB__) return out.slice(0, 1);
    return out;
  });
  /* Continue Watching without the title the hero resumes or plays next: it
   * shows once. By id, not by place: the hero's is the first one that isn't hidden. */
  const heroId = $derived(slides[0] && slides[0].kind !== 'new' ? slides[0].it.Id : null);
  const rail = $derived(heroId ? resume.filter((i) => i.Id !== heroId) : resume);

  let cur = $state(0);
  /** @type {string | null} */
  let curId = null;
  /* A hero resting on its first slide stays there whatever that slide becomes
   * (a title started elsewhere takes the place); one swiped further keeps
   * the item it shows across a refetch (its index may move). */
  $effect.pre(() => {
    const list = slides;
    untrack(() => {
      const i = cur && curId ? list.findIndex((s) => s.it.Id === curId) : 0;
      cur = i >= 0 ? i : Math.min(cur, Math.max(0, list.length - 1));
      curId = list[cur]?.it.Id || null;
    });
  });
  /** @param {number} i */
  function go(i) {
    const n = slides.length;
    if (!n) return;
    cur = (i + n) % n;
    curId = slides[cur].it.Id;
    warm(cur);
    warm((cur + 1) % n);
  }
  /* Backdrops are held for the settled slide and its two neighbours only —
   * the slides a swipe can reach next, decoded ahead (no flash). The rest
   * give theirs back (url null): decoded each is 8–9 MB, and every
   * slide ever shown used to stay (~41 MB for five). */
  const near = $derived.by(() => {
    const n = slides.length, k = new Set();
    for (let d = 0; d < n; d++) if (d <= 1 || d === n - 1) k.add(slides[(cur + d) % n]?.it.Id);
    return k;
  });
  const heroBg = (/** @type {Jf.BaseItemDto} */ it) => imgUrl(it, 'Backdrop', { w: __WEB__ ? pickSize(innerWidth, [1920, 2880, 3840]) : 1920 }) || imgUrl(it, 'Primary', { h: 1080 });
  // the source of the slide's blurred copies (lib/carousel.js): 480 wide
  const heroBlur = (/** @type {Jf.BaseItemDto} */ it) => imgUrl(it, 'Backdrop', { w: 480 }) || imgUrl(it, 'Primary', { w: 480 });
  /* What a slide shows. The phone, held upright: the title's key art
   * (lib/keyart.svelte.js), and the colours of its poster until somebody knows
   * which that is. Else the backdrop. `tint`: the light it throws on the page. */
  /** @param {Jf.BaseItemDto} it @returns {VR.HeroArt & { tint?: string | null }} */
  function slideArt(it) {
    const id = artId(it);
    if (!__WEB__ && id && upright()) {
      const art = keyArt(id);
      const posters = it.ImageBlurHashes?.Primary || {};
      const hash = posters[(it.SeriesId ? it.SeriesPrimaryImageTag : it.ImageTags?.Primary) || ''] || null;
      if (!art) return { url: null, hash, tall: true, tint: lightOfHash(hash) };
      if (art.url) return { url: heroSize(art.url), blur: blurSize(art.url), hash, tall: true, tint: art.tint, onfail: () => noKeyArt(id) };
    }
    const bg = heroBg(it);
    const hash = blurFor(it, bg);
    return { url: bg, blur: heroBlur(it), hash, tint: __WEB__ ? null : lightOfHash(hash) };
  }
  const arts = $derived(slides.map((s) => slideArt(s.it)));
  if (!__WEB__) {
    $effect(() => {
      const ids = active && upright() ? slides.map((s) => artId(s.it)) : [];
      untrack(() => ids.forEach(askKeyArt));
    });
  }

  /* The carousel follows the finger (lib/carousel.js): p moves continuously,
   * the backdrops blur/crossfade and the text crossfades as a function of it.
   * `cur` is the settled slide; `dom` the one nearer to p, whose buttons are
   * the only live ones mid-drag. Only a swipe moves it: the hero holds
   * Resume, so it stays on the slide it opened on (the first) until then. */
  let dom = $state(0);
  const car = new HeroCarousel({
    onsettle: go,
    ondominant: (i) => (dom = i)
  });
  $effect(() => {
    const n = slides.length, c = cur; // slides: repaint after a reorder too
    untrack(() => car.set(n, c));
  });

  let ctx = $state(
    /** @type {{ kind: string; item: Jf.BaseItemDto; pend?: undefined; rect: DOMRect; source?: HTMLElement; items: VR.CtxItem[]; } | { kind: 'pend'; item?: undefined; pend: VR.ActivityGroup; rect: DOMRect; source?: undefined; items: VR.CtxItem[]; } | null} */ (null)
  );

  /* The full item a "new" slide plays: a movie's own item (the Latest answer
   * carries no MediaSources), a series' next (first) episode. Resolved ahead
   * so the tap starts playback synchronously (iOS media-gesture rule). */
  /** @type {Map<string, Jf.BaseItemDto | null | Promise<Jf.BaseItemDto | null>>} */
  const full = new Map(); // id → item | Promise
  let fullTick = $state(0);
  /** @param {number} i */
  function warm(i) {
    const s = slides[i];
    if (!s || s.kind !== 'new' || full.has(s.it.Id)) return;
    const it = s.it;
    const p = (
      it.Type === 'Series'
        ? /** @type {Promise<Jf.QueryResult>} */ (api('/Shows/NextUp' + qs({ UserId: uid, SeriesId: it.Id, Limit: 1, Fields: ITEM_FIELDS, EnableResumable: true })))
            .then((r) => r.Items?.[0] || /** @type {Promise<Jf.QueryResult>} */ (api('/Shows/' + it.Id + '/Episodes' + qs({ UserId: uid, Limit: 1, IsMissing: false, Fields: ITEM_FIELDS }))).then((e) => e.Items?.[0]))
            .then((ep) => ep || null)
        : /** @type {Promise<Jf.BaseItemDto>} */ (api(itemPath(it.Id)))
    ).then(
      (x) => {
        full.set(it.Id, x);
        fullTick++;
        return x;
      },
      /** @returns {null} */
      () => {
        full.delete(it.Id);
        return null;
      }
    );
    full.set(it.Id, p);
  }
  $effect(() => {
    if (slides.length) untrack(() => (warm(cur), warm((cur + 1) % slides.length)));
  });
  const ready = (/** @type {Jf.BaseItemDto} */ it) => (void fullTick, full.get(it.Id));
  /* after a repaint: resolve the hero's items again (they carry play state).
   * The effect above only re-runs when the slides change — a repaint that
   * kept every rail doesn't — and a tap must find its item resolved. */
  function rewarm() {
    full.clear();
    fullTick++;
    const n = slides.length;
    if (n) (warm(cur), warm((cur + 1) % n));
  }

  let heroWait = $state(/** @type {string | null} */ (null));
  /** @param {VR.HomeSlide} s */
  async function heroPlay(s) {
    if (conn.offline) {
      if (!__WEB__) {
        heroWait = s.it.Id; // the spinner while the copy is read
        await playSaved(s.it);
        if (heroWait === s.it.Id) heroWait = null;
      }
      return;
    }
    if (s.kind !== 'new') {
      // the live copy (lastRaw's): a kept slide item may be an older object
      if (!stale) return playLive(s.it, (x) => playFromHome(x, 'hero'));
      heroWait = s.it.Id; // the Resume spinner while the live item lands
      await playLive(s.it, (x) => playFromHome(x, 'hero'));
      if (heroWait === s.it.Id) heroWait = null;
      return;
    }
    const ep = S.epoch; // navigated away while the item loads → don't start
    let x = full.get(s.it.Id);
    if (!x) {
      warm(slides.indexOf(s));
      x = full.get(s.it.Id);
    }
    if (x instanceof Promise) {
      heroWait = s.it.Id; // the item is still resolving: spinner on Play
      x = await x;
      heroWait = null;
    }
    if (dead || S.epoch !== ep) return;
    if (!x) return toast('Couldn’t start “' + s.it.Name + '”');
    const sec = ticksToSec(x.UserData?.PlaybackPositionTicks);
    playItem(x, sec > 30 ? Math.floor(sec) : 0);
  }
  /** @param {Jf.BaseItemDto} it */
  function details(it) {
    if (isEp(it) && it.SeriesId) openItem(it.SeriesId, 'Series');
    else openItem(it.Id, it.Type);
  }
  /* phone: a tap on the picture is Details as well (a swipe's own click never
   * gets here: lib/carousel.js) */
  /** @param {MouseEvent} e */
  function heroTap(e) {
    const s = slides[dom];
    if (s && !(/** @type {Element} */ (e.target).closest('button'))) details(s.it);
  }

  /* ----------------------------------------------------- page chrome ---- */
  let solid = $state(false);
  let heroH = $state(0);
  const pastY = $derived(heroH ? Math.max(8, heroH - 400) : 8); // solid before the hero text slides under it
  const hasHero = $derived(!loading && !failed && slides.length > 0);
  // what stretches into the rubber-band gap above the hero (carousel.js
  // writes the transforms of the layers *inside* each media, never these)
  const STRETCH = ':scope > .homehero__media, :scope > .skel, :scope > .hero__scrim';

  /* ------------------------------------------------------ tile actions ---- */
  const playTile = (/** @type {Jf.BaseItemDto} */ it) => playLive(it, (x) => playFromHome(x, 'tile-' + x.Id));

  /** @param {'cw' | 'nextup'} kind @param {Jf.BaseItemDto} item */
  function removeTile(kind, item) {
    if (!lastRaw) return;
    const undo = hideFromHome(kind, item);
    paint(lastRaw);
    toast('Removed from ' + ((__PHONE__ && __WEB__) || kind === 'cw' ? 'Continue Watching' : 'Next Up'), () => {
      undo();
      if (!lastRaw || dead) return;
      paint(lastRaw);
      // back in its rail: bring it into view (the track kept its scroll offset)
      tick().then(() =>
        document
          .querySelector(`.home [data-cell="${__PHONE__ && __WEB__ ? 'cw' : kind}-${item.Id}"]`)
          ?.scrollIntoView({ inline: 'nearest', block: 'nearest', behavior: reducedMotion() ? 'auto' : 'smooth' })
      );
    });
  }

  /** @param {Jf.BaseItemDto} item @param {boolean} played */
  async function markPlayed(item, played) {
    try {
      await setPlayed(item.Id, played);
      if (dead) return;
      toast(played ? 'Marked as watched' : 'Marked as unwatched');
      rebase(); // our own change: repainted here, not again on the next check
      load();
    } catch (e) {
      toast('Couldn’t update “' + titleOf(item) + '”: ' + errText(/** @type {VR.ApiError} */ (e)));
    }
  }

  /** The hero's menu has no "Go to …": Details sits beside it.
   * @param {string} kind @param {Jf.BaseItemDto} item @param {boolean} [hero] @returns {VR.CtxItem[]} */
  function menuFor(kind, item, hero) {
    const ep = isEp(item);
    if (kind === 'cw' || kind === 'nextup') {
      /** @type {VR.CtxItem[]} */
      const go = hero ? [] : [{ label: ep ? 'Go to show' : 'Go to movie', icon: ep ? 'shows' : 'movies', action: () => details(item) }];
      return [
        { label: 'Play from beginning', icon: 'restart', action: () => playLive(item, (x) => playItem(x, 0)), disabled: conn.offline },
        ...go,
        { label: 'Mark as watched', icon: 'check-circle', action: () => markPlayed(item, true) },
        { sep: true },
        {
          label: (__PHONE__ && __WEB__) || kind === 'cw' ? 'Remove from Continue Watching' : 'Remove from Next Up',
          icon: 'minus-circle',
          danger: true,
          action: () => removeTile(kind, item)
        }
      ];
    }
    const played = !!item.UserData?.Played;
    /** @type {VR.CtxItem[]} */
    const list = [
      { label: played ? 'Mark as unwatched' : 'Mark as watched', icon: played ? 'x' : 'check-circle', action: () => markPlayed(item, !played) },
      { label: item.Type === 'Series' ? 'Go to show' : 'Go to movie', icon: item.Type === 'Series' ? 'shows' : 'movies', action: () => details(item) }
    ];
    if (__WEB__) {
      list.push(newTabItem(() => details(item)));
      const label = playLabel(item);
      if (label) list.unshift({ label, icon: 'play', action: () => tiles?.play(item) });
    }
    return list;
  }

  /** @param {string} kind @param {Jf.BaseItemDto} item @param {VR.LongPressDetail} detail @param {boolean} [hero] @param {HTMLElement} [source] */
  function openMenu(kind, item, detail, hero, source) {
    if (kind === 'cw' && nextIds.has(item.Id)) kind = 'nextup';
    ctx = { kind, item, rect: detail.rect, source, items: menuFor(kind, item, hero) };
  }
  /* phone: the hero's ⋯, and a long press on its text, open the menu of the
   * title it resumes or plays next: its tile's, without "Go to …". A new
   * arrival has neither. The web's ⋯ is below. */
  const heroPress = __WEB__ ? () => {} : longpress;
  /** the menu lifts out of the hero's text, as after a hold on it
   * @param {MouseEvent} e @param {Jf.BaseItemDto} it */
  function heroMore(e, it) {
    const body = /** @type {HTMLElement} */ (/** @type {HTMLElement} */ (e.currentTarget).closest('.hero__body'));
    openMenu('cw', it, { x: e.clientX, y: e.clientY, rect: body.getBoundingClientRect(), node: body }, true, body);
  }

  if (__PHONE__ && __WEB__) {
    /* web: the hero's ⋯ (web/src/lib/heromore.js) opens the menu of the title it resumes or plays next */
    $effect(() => {
      const p = page;
      if (!p) return;
      const open = (/** @type {Event} */ e) => {
        const s = slides[0];
        if (s && s.kind !== 'new') openMenu('cw', s.it, /** @type {CustomEvent<VR.LongPressDetail>} */ (e).detail, true);
      };
      p.addEventListener('vr-heromenu', open);
      return () => p.removeEventListener('vr-heromenu', open);
    });
    /* …and its text says more about that title (web/src/lib/herofacts.js) */
    $effect(() => {
      page?.dispatchEvent(new CustomEvent('vr-hero', { bubbles: true, detail: hasHero ? slides[0].it : null }));
    });
  }

  /* web: Play on a Recently Added poster under the pointer, as in the Movies
   * and Shows grids, and as the first item of the tile's menu
   * (web/src/lib/tileplay.js decides and starts; the player closes back to
   * Home). The rail's name and the cell's place say which title a tile shows:
   * the pending ones lead the rail. A cell on its way out still holds a
   * place, so the tile's name has to agree. */
  /** @type {ReturnType<typeof tilePlay> | null} */
  let tiles = null;
  if (__WEB__) {
    /** @param {Element} tile */
    const itemOf = (tile) => {
      const rail = tile.closest('.rail')?.getAttribute('aria-label');
      const movie = rail === 'Recently Added Movies';
      if (!movie && rail !== 'Recently Added Shows') return null;
      const cell = tile.parentElement;
      const i = Array.prototype.indexOf.call(cell?.parentElement?.children || [], cell) - (movie ? pendMovies : pendShows).length;
      const it = (movie ? movies : shows)[i];
      return it && tile.getAttribute('aria-label') === it.Name ? it : null;
    };
    $effect(() => {
      const p = page;
      if (!p) return;
      const t = (tiles = tilePlay(p, '.rail__track > .home__cell > .tile', itemOf, () => dead || !active));
      return () => {
        t.stop();
        tiles = null;
      };
    });
    // a repaint (the player closed, a watched toggle): the buttons say what a click does now
    $effect(() => {
      void movies;
      void shows;
      void pendMovies;
      void pendShows;
      tiles?.relabel();
    });
  }

  /* ------------------------------------------------ downloads / lookup ---- */
  /** @param {Jf.BaseItemDto} item */
  function libDownload(item) {
    const type = item.Type === 'Series' ? 'tv' : 'movie';
    return matchGroup(pendingGroups(type), item);
  }

  /* lookupOpener() may search Jellyfin first (a title already in the library):
   * the tapped tile stays pressed meanwhile, so the tap visibly registered */
  let opening = $state(/** @type {string | null} */ (null)); // key of the tile being opened
  /** @param {Reel.TrendingItem} item */
  async function openTrending(item) {
    if (opening) return;
    opening = item.type + item.id;
    const ep = S.epoch;
    try {
      const go = await lookupOpener(item);
      if (!dead && S.epoch === ep) go();
    } finally {
      opening = null;
    }
  }

  /* a movie that is downloading says when it is done, as its tile in the
   * Movies grid does ("1 h 11 min left"); the ring holds the percent. A
   * show's group can hold queued episodes, whose time nobody knows yet. */
  /** @param {VR.ActivityGroup} g @returns {string} */
  const etaOf = (g) => (!act.stale && g.type === 'movie' && g.status === 'downloading' ? etaText(g.timeleft) : '');

  /* web: the caption of the title's tile in the Movies / Shows grid and in
   * Charts (a show's season and episodes, a movie's time left), as the
   * poster already shows the status; a problem keeps its reason, which the
   * grid cuts to "Problem".
   * phone: the time left in the compact form of Home's other captions
   * ("1h 11m left"), which fits the rail's poster at the largest Text Size;
   * without one "Downloading" alone: the ring holds the percent, and the
   * poster cut "Downloading 43%" short */
  /** @param {VR.ActivityGroup | null} g @returns {VR.TileDownload | null} */
  function dlOf(g) {
    if (!g) return null;
    const dl = g.status === 'downloading' || g.status === 'importing';
    const sub = tileStatus(g);
    return {
      status: dl ? 'downloading' : 'queued',
      p: g.status === 'importing' ? 1 : g.progress || 0,
      sub: __WEB__ ? (g.status === 'warning' ? sub : downloadOf(g).sub) : etaOf(g).replace(' h ', 'h ').replace(' min', 'm') || sub.replace(/ \d+%$/, '')
    };
  }

  /* a pending tile's name: the caption no longer repeats the status once it
   * is the time left, so the name carries both */
  /** @param {VR.ActivityGroup} g */
  const pendName = (g) => [g.title, tileStatus(g), etaOf(g)].filter(Boolean).join(', ');

  /* A requested title Jellyfin does not have yet leads the Recently Added
   * rail it will land in, as it leads the Movies / Shows grid, with the
   * grid tile's menu (Open · Cancel download…). A rail is only the 16 newest
   * titles, so a group none of its tiles claims can still belong to an older
   * library title (an upgrade, a new episode of a show): each such group is
   * looked up once (`asked`; a failed lookup is asked again with the next
   * feed) and drawn only once Jellyfin said it has no such title (`absent`). */
  /** @type {VR.ActivityGroup[]} */
  const NO_GROUPS = [];
  let absent = $state.raw(/** @type {Set<string>} */ (new Set())); // group keys Jellyfin does not have
  /** @type {Set<string>} */
  const asked = new Set();
  // computed only while Home is shown; a hidden Home keeps its tiles as they were
  /** @type {{ movie: VR.ActivityGroup[], tv: VR.ActivityGroup[] } | null} */
  let lastUnclaimed = null;
  const unclaimed = $derived(
    !painted || loading
      ? null
      : active
        ? (lastUnclaimed = { movie: unclaimedGroups(pendingGroups('movie'), movies), tv: unclaimedGroups(pendingGroups('tv'), shows) })
        : lastUnclaimed
  );
  const pendMovies = $derived(unclaimed ? unclaimed.movie.filter((g) => absent.has(g.key)) : NO_GROUPS);
  const pendShows = $derived(unclaimed ? unclaimed.tv.filter((g) => absent.has(g.key)) : NO_GROUPS);
  $effect(() => {
    if (!unclaimed) return;
    for (const g of [...unclaimed.movie, ...unclaimed.tv]) {
      if (asked.has(g.key)) continue;
      asked.add(g.key);
      findJellyfin({ id: g.mediaId || '', type: g.type, title: g.title, year: g.year }).then(
        (jf) => {
          if (!jf && !dead) absent = new Set(absent).add(g.key);
        },
        () => asked.delete(g.key)
      );
    }
  });
</script>

<main
  class="screen home {hasHero ? '' : 'screen--below-topbar'}"
  aria-busy={loading || undefined}
  bind:this={page}
  use:scrollPast={{ y: pastY, onchange: (s) => (solid = s) }}
>
  {#if loading && !painted}
    <section class="hero" aria-hidden="true" use:pullStretch={STRETCH}>
      <div class="skel skel--hero"></div>
      <div class="hero__scrim"></div>
      <div class="hero__body">
        <Skeleton kind="line" w="120px" h="10px" />
        <Skeleton kind="line-lg" w="220px" h="40px" />
        <Skeleton kind="line" w="160px" />
        <div class="hero__actions"><Skeleton kind="pill" w="132px" /><Skeleton kind="pill" w="104px" /></div>
      </div>
    </section>
    <section class="rail" aria-hidden="true">
      <div class="rail__head"><Skeleton kind="line" w="150px" h="14px" /></div>
      <div class="rail__track">
        <div class="tile tile--landscape"><Skeleton kind="thumb" /><Skeleton kind="line" w="120px" /></div>
        <div class="tile tile--landscape"><Skeleton kind="thumb" /><Skeleton kind="line" w="90px" /></div>
      </div>
    </section>
  {:else if failed}
    <LoadError
      title={failed.status === 401 || failed.status === 403 ? 'Jellyfin didn’t accept this sign-in' : __WEB__ && !failed.network && /** @type {number} */ (failed.status) < 502 ? 'Couldn’t load Home' : 'Couldn’t reach the server'}
      reason={failed.network || /** @type {number} */ (failed.status) >= 502
        ? new URL(cfg.server, location.href).host + (__WEB__ ? ' didn’t answer. Check your connection, then try again.' : ' didn’t answer. Check your connection, and Tailscale if you use it, then try again.')
        : ''}
      error={failed}
      {retry}
      busy={retrying}
      auto={false}
    >
      <Button variant="surface" onclick={() => openLogin(true)}>Switch server</Button>
    </LoadError>
  {:else}
    {#if slides.length}
      {#if !__WEB__}
        <!-- each slide's light on the page: under the hero's foot and the first rails (lib/carousel.js) -->
        <div class="home__lights" aria-hidden="true">
          {#each slides as s, i (s.it.Id)}<i data-i={i} style:--tint={arts[i].tint}></i>{/each}
        </div>
      {/if}
      <!-- svelte-ignore a11y_click_events_have_key_events, a11y_no_noninteractive_element_interactions (Details is a button too) -->
      <section
        class="hero homehero"
        aria-roledescription="carousel"
        aria-label="Featured"
        bind:clientHeight={heroH}
        use:car.attach
        use:pullStretch={STRETCH}
        onclick={__WEB__ ? undefined : heroTap}
      >
        <!-- pictures: the blurhash, then pre-blurred copies under the sharp
             image, all driven by lib/carousel.js (opacity/transform only). The
             hash is there for every slide at once (it costs nothing); the
             image is held for the current slide and its neighbours. -->
        {#each slides as s, i (s.it.Id)}
          <div class="homehero__media" data-i={i} aria-hidden="true" use:heroArt={near.has(s.it.Id) ? arts[i] : { ...arts[i], url: null }}>
            <canvas class="homehero__hash"></canvas>
            <canvas class="homehero__blur"></canvas>
            <canvas class="homehero__blur"></canvas>
            <img class="homehero__sharp" alt="" />
            {#if !__WEB__}<i class="homehero__foot" style:--tint={arts[i].tint}></i>{/if}
          </div>
        {/each}
        <div class="hero__scrim"></div>
        {#each slides as s, i (s.it.Id)}
          {@const it = s.it}
          {@const on = i === dom}
          <div
            class="hero__body homehero__body"
            data-i={i}
            data-kind={s.kind}
            aria-hidden={!on}
            inert={!on || undefined}
            use:heroPress={{ onlongpress: (d) => openMenu('cw', it, d, true), disabled: s.kind === 'new' }}
          >
            <p class="hero__eyebrow">{s.kind === 'cw' ? 'Continue watching' : s.kind === 'next' ? 'Next episode' : 'New in your library'}</p>
            <!-- a logo is held as the backdrops are: for the slides a swipe can reach next -->
            <TitleArt class="hero__title" item={near.has(it.Id) ? it : null} text={titleOf(it) || ''} />
            <p class="hero__meta">{isEp(it) ? it.Name : genreLine(it) || ' '}</p>
            {#if s.kind === 'cw'}
              <div class="hero__progress">
                <ProgressBar p={pct(it)} /><span>{cwSub(it)}</span>
              </div>
            {:else if s.kind === 'next'}
              <div class="hero__progress"><span>{nextSub(it)}</span></div>
            {/if}
            <div class="hero__actions">
              <Button
                variant="primary"
                icon="play"
                disabled={__WEB__ || !conn.offline ? conn.offline || (s.kind === 'new' && ready(it) === null) : !saved(it)}
                busy={heroWait === it.Id}
                onclick={() => heroPlay(s)}>{s.kind === 'cw' ? 'Resume' : 'Play'}</Button
              >
              <Button variant="glass" icon={__WEB__ ? '' : 'info'} class={__WEB__ ? '' : 'hero__info'} onclick={() => details(it)}>Details</Button>
              {#if !__WEB__ && s.kind !== 'new'}
                <button type="button" class="iconbtn hero__more" aria-label={'More actions for ' + titleOf(it)} onclick={(e) => heroMore(e, it)}
                  ><Icon name="more" /></button
                >
              {/if}
            </div>
            {#if slides.length > 1}<div class="hero__dots homehero__dotslot"></div>{/if}
          </div>
        {/each}
        {#if slides.length > 1}
          <!-- one pager for all slides; each dot's width/colour follows p -->
          <div class="dots hero__dots homehero__dots" aria-hidden="true">
            {#each slides as d, j (d.it.Id)}<span class="dots__dot" data-i={j}></span>{/each}
          </div>
        {/if}
      </section>
    {:else if !movies.length && !shows.length}
      <StateMessage
        card
        icon="movies"
        title="Your library is empty"
        text="Add something from Trending below, or search for a title — it lands here as soon as it’s downloaded."
      >
        {#snippet actions()}<Button variant="primary" sm onclick={() => openSearch()}>Search titles</Button>{/snippet}
      </StateMessage>
    {/if}

    <!-- every rail: a new tile grows in, a removed one shrinks away, the rest
         glide (flip); a rail that empties folds its height, one that comes
         back unfolds (local transitions: nothing runs at first paint) -->
    {#if rail.length}
      <div class="home__rail" transition:slide={{ duration: rmOut(DUR.base), easing: easeSheet }}>
        <Rail title="Continue Watching">
          {#each rail as it (it.Id)}
            {@const img = thumbOf(it)}
            <div class="home__cell" data-cell="cw-{it.Id}" animate:flip={{ duration: rm(DUR.push), easing: easeSheet }} in:grow out:shrink>
              <Tile
                item={it}
                variant="landscape"
                {img}
                tint={tintOf(it, img)}
                sub={cwTileSub(it)}
                inline
                progress={pct(it)}
                watched={false}
                label="Play {titleOf(it)}"
                class={waiting === it.Id ? 'is-pressed' : ''}
                onclick={() => playTile(it)}
                disabled={offTile(it)}
                onlongpress={(d) => openMenu('cw', it, d)}
              />
            </div>
          {/each}
        </Rail>
      </div>
    {/if}

    {#if nextUp.length}
      <div class="home__rail" transition:slide={{ duration: rmOut(DUR.base), easing: easeSheet }}>
        <Rail title="Next Up">
          {#each nextUp as it (it.Id)}
            {@const img = thumbOf(it)}
            <div class="home__cell" data-cell="nextup-{it.Id}" animate:flip={{ duration: rm(DUR.push), easing: easeSheet }} in:grow out:shrink>
              <Tile
                item={it}
                variant="landscape"
                {img}
                tint={tintOf(it, img)}
                sub={nuTileSub(it)}
                inline
                progress={0}
                label="Play {titleOf(it)}"
                class={waiting === it.Id ? 'is-pressed' : ''}
                onclick={() => playTile(it)}
                disabled={offTile(it)}
                onlongpress={(d) => openMenu('nextup', it, d)}
              />
            </div>
          {/each}
        </Rail>
      </div>
    {/if}

    {#if movies.length || pendMovies.length}
      <div class="home__rail" transition:slide={{ duration: rmOut(DUR.base), easing: easeSheet }}>{@render latest('Movies', movies, pendMovies)}</div>
    {/if}
    {#if shows.length || pendShows.length}
      <div class="home__rail" transition:slide={{ duration: rmOut(DUR.base), easing: easeSheet }}>{@render latest('Shows', shows, pendShows)}</div>
    {/if}

    {#if trendShows.length}
      <div class="home__rail" transition:slide={{ duration: rmOut(DUR.base), easing: easeSheet }}>{@render trending('Shows', trendShows)}</div>
    {/if}
    {#if trendMovies.length}
      <div class="home__rail" transition:slide={{ duration: rmOut(DUR.base), easing: easeSheet }}>{@render trending('Movies', trendMovies)}</div>
    {/if}
  {/if}
</main>

<TopBar overlay {solid} />

<ContextMenu
  open={!!ctx}
  rect={ctx?.rect}
  items={ctx?.items || []}
  source={ctx?.source}
  fit={ctx && (ctx.kind === 'cw' || ctx.kind === 'nextup') ? 'card' : 'rect'}
  label={ctx ? (ctx.pend ? ctx.pend.title : titleOf(ctx.item)) : ''}
  onclose={() => (ctx = null)}
>
  {#snippet preview()}
    {#if ctx?.pend}
      {@const g = ctx.pend}
      <Tile title={g.title} sub={g.year ? String(g.year) : ''} img={posterThumb(g.poster)} download={dlOf(g)} fluid eager />
    {:else if ctx}
      {@const it = ctx.item}
      {#if ctx.kind === 'cw' || ctx.kind === 'nextup'}
        <Tile
          item={it}
          variant="landscape"
          fluid
          eager
          img={thumbOf(it)}
          progress={ctx.kind === 'cw' ? pct(it) : 0}
          watched={false}
          sub={isEp(it) ? join(se(it), it.Name, ctx.kind === 'cw' ? leftOf(it) : '') : cwSub(it)}
        />
      {:else}
        <Tile item={it} fluid eager />
      {/if}
    {/if}
  {/snippet}
</ContextMenu>

{#snippet latest(/** @type {string} */ kind, /** @type {Jf.BaseItemDto[]} */ items, /** @type {VR.ActivityGroup[]} */ pend)}
  <Rail title="Recently Added" sub={kind}>
    {#each pend as g (g.key)}
      <div class="home__cell" animate:flip={{ duration: rm(DUR.push), easing: easeSheet }} in:grow out:shrink>
        <Tile
          title={g.title}
          sub={g.year ? String(g.year) : ''}
          img={posterThumb(g.poster)}
          download={dlOf(g)}
          label={pendName(g)}
          class={g.items.every(isCancelling) ? 'is-cancelling' : ''}
          onclick={() => openPending(g.key)}
          onlongpress={(d) => (ctx = { kind: 'pend', pend: g, rect: d.rect, items: pendingMenu(g) })}
        />
      </div>
    {/each}
    {#each items as it (it.Id)}
      {@const g = libDownload(it)}
      <div class="home__cell" animate:flip={{ duration: rm(DUR.push), easing: easeSheet }} in:grow out:shrink>
        <Tile
          item={it}
          tint={tintOf(it, posterOf(it))}
          count={g && it.Type === 'Series' ? g.items.length : 0}
          badge={g && it.Type !== 'Series' ? { text: tileStatus(g), kind: 'gold' } : null}
          onclick={() => openItem(it.Id, it.Type)}
          onlongpress={(d) => openMenu('latest', it, d)}
        />
      </div>
    {/each}
  </Rail>
{/snippet}

{#snippet trending(/** @type {string} */ kind, /** @type {Reel.TrendingItem[]} */ items)}
  <Rail title="Trending" sub={kind}>
    {#each items as it, i (it.type + it.id)}
      {@const own = inLibrary(it)}
      {@const st = addState(it)}
      {@const g = lookupGroup(it)}
      <!-- the year, never library status: the "+" alone marks what can be
           added, and answers a tap with a spinner, then a gold ✓ (LIB-02) -->
      <div class="home__cell" animate:flip={{ duration: rm(DUR.push), easing: easeSheet }} in:grow out:shrink>
        {#if !__WEB__ && i < 10}<span class="home__num" aria-hidden="true">{i + 1}</span>{/if}
        <Tile
          title={it.title}
          sub={it.year ? String(it.year) : ''}
          img={posterThumb(it.poster) || null}
          download={dlOf(g)}
          addState={g ? null : st}
          onadd={!own && !g && (st === 'idle' || st === 'error') ? () => addToLibrary(it) : null}
          class={opening === it.type + it.id ? 'is-pressed' : ''}
          onclick={() => openTrending(it)}
        />
      </div>
    {/each}
  </Rail>
{/snippet}

<script module>
  import { rm as rmMs, rmOut as rmOutMs, DUR as D, easeIn, easeOut } from '../lib/safe.js';

  /* UICollectionView's vocabulary for a rail change (HOME-04). A removed tile
   * fades and shrinks in place (Svelte takes an outroing animated cell out of
   * the flow — position: absolute — so width can't fold; flip glides the rest
   * into its gap). Reduce Motion: gone at once (rmOut: never 0 in an outro,
   * see App.svelte). */
  /** @type {VR.TransitionFn} */
  function shrink() {
    return { duration: rmOutMs(D.fast), easing: easeIn, css: (t) => `opacity:${t}; transform: scale(${0.86 + 0.14 * t})` };
  }
  /* a new tile fades and grows in, a beat after its neighbours start making
   * room (local: never at first paint) */
  /** @type {VR.TransitionFn} */
  function grow() {
    return { duration: rmMs(D.base), delay: rmMs(D.press), easing: easeOut, css: (t) => `opacity:${t}; transform: scale(${0.9 + 0.1 * t})` };
  }
</script>
