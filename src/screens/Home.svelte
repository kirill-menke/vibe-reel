<script module>
  /* The hero's last rail pick, kept across remounts: a Back from a detail page
   * restores it before the first paint (see `restored` below). */
  /** @type {VR.HomeLastPick | null} */
  let lastPick = null;
</script>

<script>
  import { decoded } from '../lib/decoded.js';
  import { onMount, onDestroy, tick, untrack } from 'svelte';
  import { fade } from 'svelte/transition';
  import TopNav from '../components/TopNav.svelte';
  import Loading from '../components/Loading.svelte';
  import LoadError from '../components/LoadError.svelte';
  import Rail from '../components/Rail.svelte';
  import LookupTile from '../components/LookupTile.svelte';
  import Icon from '../components/Icon.svelte';
  import TitleArt from '../components/TitleArt.svelte';
  import MetaRow from '../components/MetaRow.svelte';
  import ProgLine from '../components/ProgLine.svelte';
  import Scene from '../components/Scene.svelte';
  import { cfg } from '../lib/config.js';
  import { qs, empty, imgUrl, cached, revalidate, errText, ITEM_FIELDS } from '../lib/api.js';
  import { logoUrl, loadLogo } from '../lib/logo.js';
  import { fmtRuntime, fmtTime, ticksToSec, yearOf } from '../lib/format.js';
  import { plainTitle } from '../lib/words.js';
  import { heroBadges } from '../lib/tracks.js';
  import { S, openItem, takeHomeFocus, peekHomeFocus, openLogin, openLibrary, openSearch } from '../lib/nav.svelte.js';
  import { loginOpts } from './Login.svelte';
  import { lookupOpener, trending as trend, refreshTrending, lookupBackdrop, inLibrary } from '../lib/lookup.svelte.js';
  import { playItem, playFromHome } from '../lib/player.svelte.js';
  import { hiddenFilter, hideFromHome } from '../lib/homehide.js';
  import { openTileMenu } from '../lib/tilemenu.svelte.js';
  import { endsLine, watchClock } from '../lib/clock.svelte.js';
  import { toast } from '../lib/toast.svelte.js';
  import { focusKey, focusKeyInstant, focusEl, scrollElTo } from '../lib/focus.js';
  import { onReconnect } from '../lib/reconnect.js';
  import { HM } from '../lib/header.svelte.js';

  let loading = $state(true);
  /* ---- Jellyfin unreachable ----
   * `failed` is set when BOTH core rails failed with nothing cached — that is
   * "can't reach the server", not "nothing to watch", and used to render as a
   * blank black screen. retryCore re-runs just the fetches (set in onMount). */
  let failed = $state(/** @type {{ title: string, reason: string } | null} */ (null));   // { title, reason } | null
  let retrying = $state(false);
  /** @type {(() => Promise<void>) | null} */
  let retryCore = null;
  /* Re-asks for the rails under a page that stays as it is (set in onMount).
   * `next`: where focus goes when its tile left with the new answer, first
   * live key wins, before the Home tab. */
  /** @type {((next?: () => (string | undefined)[]) => Promise<boolean>) | null} */
  let refreshRails = null;

  async function retry() {
    if (retrying || !retryCore) return;
    retrying = true;
    try {
      await retryCore();
    } finally {
      retrying = false;
    }
  }

  /* Recover without a button press: the "Can't reach Jellyfin" card retries
   * itself when the network returns / the app is resumed / every 30 s, and a
   * Home that was parked for over 10 min refreshes its rails on resume (the
   * TV keeps the webview for days — Continue Watching would still show last
   * week's positions). core() keeps focus and the last good copy on failure. */
  const PARKED_MS = 10 * 60 * 1000;
  onDestroy(
    onReconnect(
      (why, away) => {
        if (!retryCore || retrying) return;
        if (failed) {
          // a failed core() re-focuses Retry: don't pull the D-pad off the tab row on the timer
          const f = /** @type {HTMLElement | null} */ (document.activeElement)?.dataset?.focus;
          if (why !== 'tick' || !f || f === 'home-retry') return retry();
          return;
        }
        if (why === 'visible' && /** @type {number} */ (away) > PARKED_MS && !loading) return retryCore();
      },
      { every: 30000 }
    )
  );

  function changeServer() {
    loginOpts.server = true;   // Login opens with its server field showing
    openLogin(true);           // add-account mode: Back returns here, a failed change is rolled back
  }
  let resume = $state(/** @type {Jf.BaseItemDto[]} */ ([]));
  let nextUp = $state(/** @type {Jf.BaseItemDto[]} */ ([]));
  let recent = $state(/** @type {Jf.BaseItemDto[]} */ ([]));   // Recently Added: movies and shows, newest first
  /* Trending rails, kept for the session in lookup.svelte.js: Home remounts on
   * every visit (S.epoch), and without the cache the rails would pop in late
   * below an already painted screen — and the tile a Back returns to
   * (takeHomeFocus) would not exist yet. */
  const trendShows = $derived(trend.tv || []);
  const trendMovies = $derived(trend.movie || []);

  /* ---- the billboard follows the focused tile ----
   * `sel` is the rail tile the D-pad last settled on: { jf } a Jellyfin item
   * (`browse`: from Recently Added, whose OK opens the page — such a hero has
   * no buttons, like a Trending one), or { lk, meta } a Trending result
   * (Sonarr/Radarr metadata). With nothing picked yet it is the first thing to
   * continue, else the newest title in the library.
   *
   * `railIdx`: the rail the focus is in, -1 = none. While that is the first one
   * and it holds cards (Continue Watching / Next Up: `stage`), the page stays as
   * it opened — artwork, info, buttons and that rail all fit on one screen. From
   * the next rail on the billboard is `compact` (home.css): a sticky strip the
   * focused rail snaps in under. `scrolled` keeps it compact while the page
   * glides back up, so the rails slide out from under it, not over its text. */
  /* Back onto the rail tile the hero was showing: start from that pick, in the
   * state it was left in, instead of painting the default hero and crossfading to
   * the tile's own backdrop ~250 ms + a 1920 decode later. A Jellyfin pick is
   * re-matched by Id when the rails paint (paint() below). */
  const restored = lastPick && lastPick.key === peekHomeFocus() ? lastPick : null;
  let sel = $state(restored ? restored.sel : null);
  let selBg = $state(restored ? restored.selBg : null);
  let railIdx = $state(restored ? restored.rail : -1);
  let scrolled = $state(!!restored && restored.rail > 0);
  const stage = $derived(resume.length > 0 || nextUp.length > 0);
  const compact = $derived(railIdx > 0 || (railIdx === 0 && (scrolled || !stage)));
  const upFirst = $derived(resume[0] || nextUp[0] || null);   // what the billboard offers to play
  const hero = $derived(sel ? sel.jf || null : upFirst || recent[0] || null);
  const heroLk = $derived(sel?.lk || null);
  const browsing = $derived(!!(sel?.lk || sel?.browse));   // a pick whose OK opens its page
  const playable = $derived(!!hero && !browsing && !!(sel || upFirst));
  const lkMeta = $derived(sel?.meta || null);
  const heroBg = $derived(heroLk ? selBg : hero ? jfBg(hero) : null);
  /* The backdrop crossfade is two permanent <img> layers and a CSS opacity
   * transition (.hero.home .backdrop img.on in home.css): a new backdrop goes
   * into the hidden layer, which then becomes the top, visible one. It used to
   * be {#key heroBg}<img transition:fade>, whose JS transition (getComputedStyle,
   * a 25-keyframe animate() per img, an element remount) cost ~6 ms of main
   * thread per swap on the TV, competing with the next D-pad press. A change
   * from or to no backdrop cuts instead of fading, exactly like the old {#if}.
   * The new one is uploaded and rastered while it is still transparent, and only
   * then fades: doing both at once dropped the fade's first frames. */
  const RASTER_MS = 50;
  let bgFlip = 0;
  let bgL = $state(/** @type {(string | null)[]} */ ([null, null]));
  let bgOn = $state(0);
  $effect.pre(() => {
    const u = heroBg;
    untrack(() => {
      const cur = bgL[bgOn];
      clearTimeout(bgFlip);
      if (u === cur) return;
      if (!u || !cur) {
        bgL[bgOn] = u;
        bgL[bgOn ^ 1] = null;
        return;
      }
      bgL[bgOn ^ 1] = u;
      bgFlip = setTimeout(() => (bgOn ^= 1), RASTER_MS);
    });
  });
  onDestroy(() => clearTimeout(bgFlip));
  const heroKey = $derived(heroLk ? 'lk-' + heroLk.type + '-' + heroLk.id : hero?.Id || '');
  const heroUd = $derived(hero ? hero.UserData || {} : {});
  const heroResumeSec = $derived(ticksToSec(heroUd.PlaybackPositionTicks));
  const heroCanResume = $derived(heroResumeSec > 30);
  const heroPct = $derived(heroUd.PlayedPercentage ? Math.min(100, heroUd.PlayedPercentage) : 0);
  const heroIsEp = $derived(hero?.Type === 'Episode');
  const heroTitle = $derived(hero ? (heroIsEp ? hero.SeriesName || hero.Name : hero.Name) || '' : '');
  const heroEp = $derived(
    hero && heroIsEp ? ['S' + (hero.ParentIndexNumber ?? 0) + ':E' + (hero.IndexNumber ?? 0), hero.SeriesName ? hero.Name : ''].filter(Boolean).join(' · ') : ''
  );
  /* "1h 54m left · ends 22:41" — a show has no one runtime to end */
  const heroEnds = $derived(hero && hero.Type !== 'Series' ? endsLine(hero) : '');
  /* … with the bar over the buttons while there are some, else in the facts line */
  const heroBar = $derived(playable && heroCanResume && !compact);
  onMount(watchClock);

  let opening = false;
  /** @param {Reel.LookupResult} item */
  async function openTrending(item) {
    if (opening) return;
    opening = true;
    try {
      (await lookupOpener(item))();
    } finally {
      opening = false;
    }
  }

  /** @param {Jf.BaseItemDto} it @returns {string | null} */
  function jfBg(it) {
    return imgUrl(it, 'Backdrop', { w: 1920 }) || imgUrl(it, 'Primary', { h: 1080 });
  }

  /* Height of the compact hero (.hero.home.compact in home.css): the slot a
   * focused rail's top edge is scrolled to. */
  const COMPACT_H = 500;
  const TREND_MAX_AGE = 10 * 60 * 1000;   // see refreshTrending()
  const PICK_DELAY = 250;   // D-pad auto-repeat must not fetch a backdrop per tile
  let pickTimer = 0;
  let pickGen = 0;

  /** @param {string} id @returns {VR.HomePick | null} the Jellyfin rail tile's item */
  function jfPick(id) {
    const jf = resume.find((i) => i.Id === id) || nextUp.find((i) => i.Id === id);
    if (jf) return { jf };
    const added = recent.find((i) => i.Id === id);
    return added ? { jf: added, browse: true } : null;
  }

  /** @param {string | null | undefined} key a rail tile's data-focus @returns {VR.HomePick | null} */
  function entryFor(key) {
    if (!key) return null;
    if (key.startsWith('tile-')) {
      return jfPick(key.slice(5));
    }
    if (key.startsWith('lk-')) {
      const lk = [...trendShows, ...trendMovies].find((i) => key === 'lk-' + i.type + '-' + i.id);
      return lk ? { lk } : null;
    }
    return null;
  }

  /* Swap only once the new backdrop is decoded (or after a short cap), so the
   * crossfade never fades in a half-loaded image. decode(), not onload: a
   * loaded-but-undecoded 1920 backdrop entering under the fade made the
   * compositor decode it (50–110 ms on the TV's workers) while the main thread
   * sat in WaitForCommitCompletion — measured a 56–107 ms long task on every
   * hero swap, i.e. D-pad presses stalled mid-rail. Decoded up front (off the
   * main thread, same cache entry the <img> then uses): no long task, worst
   * frame 33 ms. A failed decode (404, bad data) resolves just the same.
   *
   * It resolves from a task of its own (setTimeout 0), not from decode()'s
   * settlement: Chromium settles decode() inside a frame's animate step, so the
   * swap's Svelte flush (the {#key} info block, ~6–10 ms) ran *inside* that
   * BeginMainFrame and pushed it to 15–22 ms — one dropped frame per swap.
   * On its own task the flush and the frame each fit (TV at stock 60 Hz, 16 swaps
   * per run, 3 runs each, as a runtime decode() patch on the previous build:
   * 3.2–3.7% → 0.4–0.7% dropped frames). */
  /** @param {string | null} url @param {number} [cap] ms @returns {Promise<void>} */
  function preload(url, cap = 800) {
    if (!url) return Promise.resolve();
    return new Promise((res) => {
      const im = new Image();
      const t = setTimeout(res, cap);
      const done = () => {
        clearTimeout(t);
        setTimeout(res, 0);
      };
      im.src = url;
      im.decode().then(done, done);
    });
  }

  /** @param {string | null | undefined} key */
  function pick(key) {
    const entry = entryFor(key);
    if (!entry) return;
    const mine = ++pickGen;
    clearTimeout(pickTimer);
    pickTimer = setTimeout(async () => {
      let bg = null;
      if (entry.jf) {
        if (hero && hero.Id === entry.jf.Id && !heroLk) {
          lastPick = /** @type {VR.HomeLastPick} */ ({ key, sel: entry, selBg: null, rail: railIdx });
          return;
        }
        bg = jfBg(entry.jf);
      } else {
        if (heroLk && heroLk === entry.lk) {
          lastPick = /** @type {VR.HomeLastPick} */ ({ key, sel, selBg, rail: railIdx });
          return;
        }
        const r = await lookupBackdrop(entry.lk);
        if (mine !== pickGen) return;
        bg = r.bg;
        entry.meta = r.meta;
      }
      // the logo too: measured before the swap, it fades in with the artwork
      await Promise.all([preload(bg), entry.jf ? Promise.race([loadLogo(logoUrl(entry.jf)), new Promise((r) => setTimeout(r, 800))]) : null]);
      if (mine !== pickGen) return;
      selBg = bg;
      sel = entry;
      lastPick = /** @type {VR.HomeLastPick} */ ({ key, sel: entry, selBg: bg, rail: railIdx });
    }, PICK_DELAY);
  }

  /* Focus moving within the page. Into a rail: pick the tile, and put the page
   * where that rail belongs — the first one on the stage at the top, any other
   * snapped under the compact billboard. Anywhere else (the tab row, a menu, the
   * billboard's buttons) is the top of the page; a Recently Added or Trending
   * pick has nothing to play, so it gives way to the default title there.
   * Deferred to a microtask on purpose: focusin is dispatched *inside* focusEl()'s
   * el.focus(), i.e. before its own ensureVisible() and before the window-level
   * one in Keys.svelte, and whichever retargets the glide last wins. Plus a tick,
   * so the measurement sees the billboard in its new state. */
  /** @param {FocusEvent} e */
  function pageFocus(e) {
    const t = /** @type {HTMLElement | null} */ (e.target);
    const page = t?.closest?.('.page');
    if (!t || !page) return;
    const rail = t.closest('.rails .rail');
    if (!rail) {
      railIdx = -1;
      pickGen++;
      clearTimeout(pickTimer);
      // (with nothing to continue there is no default to fall back to)
      if (browsing && upFirst) sel = null;
      queueMicrotask(() => scrollElTo(page, 0));
      return;
    }
    railIdx = [.../** @type {Element} */ (rail.parentElement).children].indexOf(rail);
    pick(t.dataset?.focus);
    queueMicrotask(async () => {
      await tick();
      if (!rail.isConnected || document.activeElement !== t) return;
      if (stage && railIdx === 0) return scrollElTo(page, 0);
      const pr = page.getBoundingClientRect();
      const rr = rail.getBoundingClientRect();
      scrollElTo(page, page.scrollTop + rr.top - pr.top - COMPACT_H);
    });
  }

  /** @param {Event} e */
  function onScroll(e) {
    const now = /** @type {Element} */ (e.currentTarget).scrollTop > 40;
    if (now !== scrolled) scrolled = now;
  }

  const heroButton = () => document.querySelector('.hero.home .info:not([inert]) .hero-cta .focus');   // not the old .info still fading out (F-006)

  /* Between the billboard's buttons and the first rail the way is fixed: ▲ from any
   * of its tiles lands on the main button — which acts on the title the billboard
   * shows, i.e. the tile you came from — and ▼ from any button on that tile again.
   * Geometry would pick whichever button or card happens to sit nearest. */
  /** @param {KeyboardEvent} e */
  async function pageKey(e) {
    const a = /** @type {HTMLElement | null} */ (document.activeElement);
    if (e.keyCode === 40) {
      /* ▼ from the tab row onto the empty card: it stands at the left, so geometry
       * would jump past it to a rail from the right half of the row. */
      const to = a?.closest('.top')
        ? !HM.open && (document.querySelector('.emptycard .focus') || heroButton())
        : a?.closest('.hero-cta')
          ? (hero && document.querySelector('.rails .rail:first-child [data-focus="tile-' + hero.Id + '"]')) || document.querySelector('.rails .strip .focus')
          : null;
      if (!to) return;
      e.preventDefault();
      e.stopPropagation();
      focusEl(to);
      return;
    }
    if (e.keyCode !== 38) return;
    const rail = a?.closest?.('.rails .rail');
    if (!rail || rail.previousElementSibling) return;
    if (browsing && upFirst) sel = null;
    if (!hero || heroLk || (sel?.browse && !upFirst)) return; // no buttons: the tab row is the right target
    e.preventDefault();
    e.stopPropagation();
    pickGen++;
    clearTimeout(pickTimer);
    railIdx = -1;
    await tick();
    focusEl(heroButton());
  }

  onDestroy(() => clearTimeout(pickTimer));

  /* The last server answer, unfiltered: a removal (or its undo) repaints from
   * it without a refetch. */
  /** @type {VR.HomeRails | null} */
  let lastRaw = null;

  /** @param {VR.HomeRails} r */
  function paint(r) {
    lastRaw = r;
    const hidden = hiddenFilter();   // hold-OK removals (homehide.js)
    const allResume = r.resume.Items || [];
    resume = allResume.filter((i) => !hidden.cw(i));
    // A series with an episode in Continue Watching doesn't also need a Next Up
    // entry — finishing that episode is its next step. (Counted before the hide
    // filter: removing that episode must not surface its series in Next Up.)
    const watching = new Set(allResume.map((i) => i.SeriesId).filter(Boolean));
    nextUp = (r.nextup.Items || []).filter((i) => !watching.has(i.SeriesId) && !hidden.nu(i));
    // A movie on both lists keeps its Continue Watching tile only (tiles are
    // keyed by item id, and that one resumes).
    recent = r.latest.filter((i) => !resume.some((x) => x.Id === i.Id));
    // A revalidation replaces the items: the hero's pick follows its Id (its
    // Resume position may have moved), or falls back when it is gone.
    if (sel?.jf) sel = jfPick(sel.jf.Id);
  }

  /* ---- Continue Watching / Next Up tiles ----
   * OK plays at once (Continue Watching resumes; Back out of the player lands
   * on this tile again — player.svelte.js playFromHome). Hold OK opens the
   * tile's menu (tilemenu.svelte.js), Recently Added's too. Its Remove takes the
   * tile off its rail: a local, per-account hide (homehide.js — Jellyfin has
   * no non-destructive server flag), undoable with ▶ while the toast is up. */
  /** @param {Jf.BaseItemDto} item */
  const playTile = (item) => playFromHome(item, 'tile-' + item.Id);

  const REMOVE_MS = 200;   // .strip .tile.gone in tiles.css

  /* Where focus goes when `el` leaves: the next tile, else the previous one,
   * else the first tile of the rail below (or above) — the rail itself is
   * about to disappear. */
  /** @param {Element} el @returns {Element | null} */
  function neighbourOf(el) {
    const sib = el.nextElementSibling || el.previousElementSibling;
    if (sib?.classList.contains('focus')) return sib;
    const rail = el.closest('.rail');
    for (const r of [rail?.nextElementSibling, rail?.previousElementSibling]) {
      const t = r?.querySelector('.strip .focus');
      if (t) return t;
    }
    return null;
  }

  async function refocusAfterRemove() {
    await tick();
    const a = document.activeElement;
    if (a && a !== document.body && a.isConnected) return;
    // the last tile of both rails went: the hero's button, or at worst the tab row
    for (const k of ['hero-resume', 'hero-info', 'tab-home']) if (await focusKey(k)) return;
  }

  /** @param {'cw' | 'nextup'} kind @param {Jf.BaseItemDto} item */
  function removeTile(kind, item) {
    const key = 'tile-' + item.Id;
    const el = document.querySelector('.rails [data-focus="' + key + '"]');
    if (!el || el.classList.contains('gone') || !lastRaw) return;
    const undo = hideFromHome(kind, item);
    const next = neighbourOf(el);
    el.classList.add('gone');
    el.classList.remove('focus');   // not a D-pad target while it collapses
    if (next) focusEl(next);
    setTimeout(() => {
      if (lastRaw) paint(lastRaw);
      refocusAfterRemove();
    }, REMOVE_MS);
    toast('Removed from ' + (kind === 'cw' ? 'Continue Watching' : 'Next Up'), () => {
      undo();
      // undone inside REMOVE_MS: the keyed tile is still the same element
      el.classList.remove('gone');
      el.classList.add('focus');
      if (!lastRaw) return;
      paint(lastRaw);
      focusKey(key);
    });
  }

  /* Marked watched from the menu: the title leaves Continue Watching, a show
   * moves on to its next episode in Next Up. Focus stays on the tile, else goes
   * to that next episode, else next door. */
  /** @param {Jf.BaseItemDto} item */
  function afterWatched(item) {
    const el = document.querySelector('.rails [data-focus="tile-' + item.Id + '"]');
    const next = /** @type {HTMLElement | null} */ (el && neighbourOf(el))?.dataset.focus;
    return refreshRails?.(() => {
      const ep = item.SeriesId && nextUp.find((i) => i.SeriesId === item.SeriesId);
      return [ep ? 'tile-' + ep.Id : undefined, next];
    });
  }

  /** @type {VR.TileHold} */
  const holdCw = (item, el) => openTileMenu(item, el, { kind: 'cw', onwatched: () => afterWatched(item), onremove: () => removeTile('cw', item) });
  /** @type {VR.TileHold} */
  const holdNu = (item, el) => openTileMenu(item, el, { kind: 'nextup', onwatched: () => afterWatched(item), onremove: () => removeTile('nextup', item) });
  /** @type {VR.TileHold} */
  const holdNew = (item, el) => openTileMenu(item, el, { onwatched: () => afterWatched(item) });

  onMount(async () => {
    const uid = cfg.userId;
    const U = {
      resume:
        '/UserItems/Resume' +
        qs({ userId: uid, Limit: 16, MediaTypes: 'Video', Fields: ITEM_FIELDS, EnableImageTypes: 'Primary,Backdrop,Thumb,Logo' }),
      /* The episode after the last one watched, per series. Resumable ones are
       * left out — they are already in Continue Watching — and so is anything
       * the user finished and never came back to within the server's
       * "Next Up" cutoff (a server setting, 365 days by default). */
      nextup:
        '/Shows/NextUp' +
        qs({
          UserId: uid, Limit: 16, Fields: ITEM_FIELDS, EnableImageTypes: 'Primary,Backdrop,Thumb,Logo',
          EnableResumable: false, EnableRewatching: false
        }),
      /* The newest movies and shows in one list. Jellyfin leaves watched titles
       * out for a user with "hide watched content from latest media" on. No
       * MediaSources: the compact hero shows no tech badges, OK opens the page. */
      latest:
        '/Items/Latest' +
        qs({ userId: uid, Limit: 16, IncludeItemTypes: 'Movie,Series', Fields: 'Overview,Genres,ProductionYear,PremiereDate', EnableImageTypes: 'Primary,Backdrop,Logo' })
    };

    /* Trending comes from the media-library service, not Jellyfin, and never
     * holds up the screen: its rails sit below the others and fill in when
     * the answer lands. A failure keeps the last list (or no rail at all). */
    for (const type of /** @type {Reel.MediaType[]} */ (['tv', 'movie'])) refreshTrending(type, TREND_MAX_AGE).catch(() => {});

    /* Focus stays on the Home tab — the screen never grabs it for the hero's
     * Resume button; ▼ is the user's own press. The explicit focus is still
     * required: the screen (TopNav included) is remounted on every tab switch
     * (S.epoch), so the button the click focused no longer exists. Coming
     * *back* from a detail screen is different: focus returns to the tile (or
     * hero button) it was opened from. */
    async function settle() {
      loading = false;
      const back = takeHomeFocus();
      if (back && (await focusKeyInstant(back))) return;
      /* Back out of a video started from a tile that has since left its rail
       * (finished → the series moved on to Next Up under another id): the head
       * of the rails, where the most recent thing to continue sits. */
      const head = back?.startsWith('tile-') && /** @type {HTMLElement | null} */ (document.querySelector('.rails .strip .focus'));
      if (head && (await focusKeyInstant(/** @type {string} */ (head.dataset.focus)))) return;
      await focusKey('tab-home');
    }

    /* Stale-while-revalidate, same deal as the library grid: App.svelte
     * remounts this screen on every tab switch (S.epoch, deliberate) and
     * Jellyfin marks nothing cacheable, so Home → Movies → Home used to mean a
     * second cold load behind the spinner.
     *
     * Home differs from the grid in that Continue Watching and Next Up *do*
     * show mutable state — a progress bar, a hero button that resumes at a
     * position read from this data, and which episode comes next. That is why
     * the video stop path and the watched toggle call invalidatePlayState()
     * (player.svelte.js) on these prefixes: after we ourselves change play
     * state, this cache is empty and Home reloads cold. What
     * is left is drift from *other* clients, which the revalidation below
     * repairs a few hundred ms after the paint.
     *
     * Both or none: a partial paint would pop the hero (and its focus
     * target) in late, which is worse than the spinner. */
    /** @type {{ resume: Jf.QueryResult | null, nextup: Jf.QueryResult | null, latest: Jf.BaseItemDto[] }} */
    const hit = { resume: cached(U.resume), nextup: cached(U.nextup), latest: cached(U.latest) || [] };
    const warm = !!(hit.resume && hit.nextup);
    if (warm) {
      paint(/** @type {VR.HomeRails} both set: `warm` */ (hit));
      await settle();
    }

    /* One rail failing takes neither the screen nor the other rails down, and a
     * failed revalidation keeps whatever we already had rather than blanking
     * the rail — cached() still holds the last good copy, revalidate() only
     * stores on success. */
    /* Each grab resolves to { d } (data — fresh, or the last good copy) or
     * { d: empty, e } when it failed with nothing cached, so a failure can be
     * told apart from a genuinely empty rail. Timed out: a wedged request
     * must not leave the spinner up forever. */
    /** @param {keyof typeof U} k @returns {Promise<{ d: any, e?: VR.ApiError }>} */
    const grab = (k) => {
      const ctl = new AbortController();
      const t = setTimeout(() => ctl.abort(), 10000);
      return revalidate(U[k], { signal: ctl.signal })
        .then((d) => ({ d }))
        .catch((e) => {
          const c = cached(U[k]);
          return c ? { d: c } : { d: k === 'latest' ? [] : empty(), e };
        })
        .finally(() => clearTimeout(t));
    };
    let painted = warm;
    /** @param {() => (string | undefined)[]} [next] see refreshRails */
    async function core(next) {
      const [rs, nu, la] = await Promise.all([grab('resume'), grab('nextup'), grab('latest')]);
      if (rs.e && nu.e && !painted) {
        const e = rs.e;
        failed = {
          title: e.status === 401 || e.status === 403 ? 'Jellyfin didn’t accept this sign-in' : 'Can’t reach Jellyfin at ' + cfg.server,
          // the title already names the server; say what to check instead of repeating it
          reason: e.network ? 'Check that Jellyfin is running and that the TV is on the same network.' : errText(e)
        };
        loading = false;
        await focusKey('home-retry');
        return false;
      }
      failed = null;
      if (!(rs.e && nu.e)) {
        /* A revalidation that flips hero ⇄ "Nothing to continue" remounts the
         * TopNav (and can drop the hero buttons or a rail tile) under focus,
         * which then falls to <body> and the D-pad has nothing to move from.
         * Put it back on the same key, else on the Home tab. */
        const ae = /** @type {HTMLElement | null} */ (document.activeElement);
        const had = ae?.closest?.('.screen.home') ? ae.dataset?.focus : null;
        paint({ resume: rs.d, nextup: nu.d, latest: la.d });
        if (had) {
          await tick();
          if (!/** @type {HTMLElement} */ (ae).isConnected && (document.activeElement === document.body || !document.activeElement)) {
            for (const k of [...(next?.() || []), had, 'tab-home']) if (k && (await focusKey(k))) break;
          }
        }
      }
      return true;
    }
    refreshRails = core;
    retryCore = async () => {
      if (await core()) {
        painted = true;
        await settle();
      }
    };
    if ((await core()) && !warm) {
      painted = true;
      await settle();
    }
    S.ready = true;
  });
</script>

<!-- svelte-ignore a11y_no_static_element_interactions -->
<div class="screen home" onkeydown={pageKey}>
  <div class="page" onfocusin={pageFocus} onscroll={onScroll}>
    <!-- one tab row for every state of the page, outside the billboard: that clips
         what hangs out of it, and a long menu used to be cut off at its edge -->
    <TopNav active="home" />
    {#if loading}
      <Loading />
    {:else if failed}
      <!-- the nav is the only way off a failed screen — Back from Home is a no-op -->
      <Scene />
      <LoadError title={failed.title} reason={failed.reason} {retry} busy={retrying} retryKey="home-retry"
        fkey="home" under back={false} auto={false}
        ><button class="btn focus" data-focus="home-server" onclick={changeServer}>Change server</button></LoadError
      >
    {:else}
      {#if hero || heroLk}
        <div class="hero home" class:compact>
          <!-- two stacked layers: a new pick crossfades over the old one (bgL/bgOn
               above, .hero.home .backdrop img in home.css) -->
          <div class="backdrop">
            <img use:decoded={bgL[0]} alt="" class:on={bgOn === 0} /><img use:decoded={bgL[1]} alt="" class:on={bgOn === 1} />
          </div>
          <div class="scrim"></div>
          {#key heroKey}
          <div class="info" transition:fade={{ duration: 220 }}>
            {#if heroLk}
              {@render lookupInfo(heroLk, lkMeta)}
            {:else if hero}
              <TitleArt item={hero} text={heroTitle} />
              <MetaRow
                parts={[yearOf(hero), fmtRuntime(hero.RunTimeTicks)]}
                ends={heroBar ? '' : heroEnds}
                rating={hero.CommunityRating}
                cert={hero.OfficialRating}
                genres={hero.Genres?.slice(0, 2)}
                badges={heroBadges(hero)}
              />
              {#if heroEp}<div class="epline">{heroEp}</div>{/if}
              <div class="overview">{hero.Overview || ''}</div>
              {#if !compact}
                <div class="hero-cta">
                  {#if heroBar}<ProgLine pct={heroPct} text={heroEnds} />{/if}
                  <div class="actions">
                    {#if playable}
                      <button
                        class="btn primary focus"
                        data-focus="hero-resume"
                        onclick={() => playItem(hero, heroCanResume ? Math.floor(heroResumeSec) : 0)}
                      ><Icon name="play" inline />{heroCanResume ? 'Resume · ' + fmtTime(heroResumeSec) : 'Play'}</button>
                      {#if heroCanResume}
                        <button class="btn focus" data-focus="hero-restart" onclick={() => playItem(hero, 0)}
                          ><Icon name="restart" inline />Start over</button
                        >
                      {/if}
                    {/if}
                    <button class="btn focus" class:primary={!playable} data-focus="hero-info" onclick={() => openItem(hero.Id, hero.Type)}
                      ><Icon name="info" inline />More info</button
                    >
                  </div>
                </div>
              {/if}
            {/if}
          </div>
          {/key}
        </div>
      {:else}
        <!-- a library with nothing in it yet: say so and offer the way on -->
        <Scene />
        <div class="emptycard">
          <div class="t">Nothing to watch yet</div>
          <div class="s">Your library is empty. Search for a movie or a show and add it; it plays while it is still downloading.</div>
          <div class="actions">
            <button class="btn primary focus" data-focus="home-search" onclick={openSearch}><Icon name="search" inline />Search</button>
            <button class="btn focus" data-focus="home-movies" onclick={() => openLibrary('movies')}>Browse Movies</button>
          </div>
        </div>
      {/if}

      <div class="rails">
        {#if resume.length}<Rail title="Continue Watching" items={resume} kind="cw" onplay={playTile} onhold={holdCw} />{/if}
        {#if nextUp.length}<Rail title="Next Up" items={nextUp} kind="nextup" onplay={playTile} onhold={holdNu} />{/if}
        {#if recent.length}<Rail title="Recently Added" items={recent} onhold={holdNew} />{/if}
        {#if trendShows.length}{@render trending('Trending · Shows', trendShows)}{/if}
        {#if trendMovies.length}{@render trending('Trending · Movies', trendMovies)}{/if}
      </div>
    {/if}
  </div>
</div>

<!-- The billboard for a Trending pick: the same lines as a library item, from the
     lookup result plus its Sonarr/Radarr metadata. No buttons — it only ever shows
     while focus is in the rails. -->
{#snippet lookupInfo(/** @type {Reel.TrendingItem} */ it, /** @type {Reel.Metadata | null | undefined} */ meta)}
  <TitleArt text={plainTitle(it.title, it.year)} />
  <MetaRow
    parts={[it.year, meta?.runtime_min ? fmtRuntime(meta.runtime_min * 600000000) : '']}
    rating={it.rating || meta?.rating}
    cert={meta?.certification}
    genres={meta?.genres?.slice(0, 2)}
    badges={[inLibrary(it) ? 'In your library' : 'Not in your library']}
  />
  <div class="overview">{meta?.overview || it.overview || ''}</div>
{/snippet}

<!-- New titles doing well on IMDb (see mlTrending), as Search-style lookup
     tiles: OK opens the richest detail that exists — the Jellyfin one when the
     title is already in the library, else LookupDetail with Add to library. -->
{#snippet trending(/** @type {string} */ title, /** @type {Reel.TrendingItem[]} */ items)}
  <div class="rail">
    <div class="railhead"><h2>{title}</h2></div>
    <div class="strip">
      {#each items as item (item.type + item.id)}
        <LookupTile {item} showYear={false} onopen={openTrending} />
      {/each}
    </div>
  </div>
{/snippet}
