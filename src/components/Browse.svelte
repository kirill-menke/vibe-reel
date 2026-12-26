<script module>
  /* Session caches: Browse unmounts while a query is typed (Search shows the
   * results in its place) and must come back without a refetch. The category
   * lists are published rankings — they don't move within a session. */
  /** @type {Reel.ChartCategory[] | null} */
  let catsCache = null;
  /** @type {Map<string, Reel.Chart>} */
  const chartCache = new Map();

  /* A category's (or chart's) row on this page and who publishes it, the
   * card's kicker. A reel-api from before the critics' lists sends neither —
   * it had IMDb's Top 250s and the genres only — so both are filled in from
   * the key, here and nowhere else (the TV may be deployed before the NAS). */
  /** @param {{ key: string, group?: Reel.ChartGroup, source?: string }} c @returns {Pick<Reel.ChartCategory, 'group' | 'source'>} */
  function chartMeta(c) {
    return { group: c.group || (c.key.startsWith('genre-') ? 'genre' : 'top'), source: c.source || 'IMDb' };
  }
</script>

<script>
  /* What the Search overlay shows under its bar before anything is typed:
   * category cards in reel-api's rows (/api/charts, `group`): a lead row of
   * Top 250s (IMDb's, Letterboxd's, Metacritic's), then the 100 best-rated movies and shows
   * of each genre, then Critics & awards (Sight and Sound's poll, AFI's 100,
   * the Best Picture winners). Every card is a picture of its own; a list also
   * says who publishes it. OK on a card opens that category in place
   * (S.searchChart) as an ordinary grid of LookupTiles, so a title opens and
   * adds exactly like a search result — and Back from its detail screen lands
   * here again, on the same tile. A genre and a Top 250 hold two lists, shown
   * one at a time under a Movies / Shows switch. Back from an open category
   * returns to the cards (Keys.svelte → closeSearchChart). */
  import { onDestroy, tick, untrack } from 'svelte';
  import Loading from './Loading.svelte';
  import LookupTile from './LookupTile.svelte';
  import { S } from '../lib/nav.svelte.js';
  import { mlCharts, mlChart, posterThumb } from '../lib/medialib.js';
  import { seedAdds } from '../lib/lookup.svelte.js';
  import { focusEl, jumpScroll } from '../lib/focus.js';
  import { toast } from '../lib/toast.svelte.js';

  /** @type {{ onopen: (item: Reel.LookupResult) => void }} */
  let { onopen } = $props();

  let cats = $state(catsCache);
  let catsError = $state('');
  let loadingCats = false;

  /* The cards are built ahead of the first ▲, a few per idle period while the
   * overlay is still hidden: building all 21 at once (2026-09-28, three posters
   * on each) was the whole cost of opening Search the first time (~120 ms of
   * script, measured on the TV). Most of it was the images — assigning the src
   * of one that is already in the memory cache runs its load synchronously,
   * ~1 ms per poster, 63 of them then; a card is one picture now.
   * `nCards` counts the cards mounted so far (the index's order is the rows'
   * order, so they fill in top to bottom); raising Search mounts the rest at
   * once. */
  let nCards = $state(catsCache ? catsCache.length : 0);
  let prewarm = $state(false);
  const CARDS_PER_IDLE = 3;
  const PREWARM_AFTER = 3000;   // after the splash is gone, once Home has settled
  const shownCats = $derived((cats || []).slice(0, S.search ? Infinity : nCards));
  /* The rows, each in the index's order; a row this build doesn't know is
   * left out. The lead row has no heading, the others one each. */
  const rows = $derived.by(() => {
    /** @type {Record<Reel.ChartGroup, Reel.ChartCategory[]>} */
    const r = { top: [], canon: [], genre: [] };
    for (const c of shownCats) r[c.group]?.push(c);
    return r;
  });
  /** @type {{ group: Reel.ChartGroup, head: string }[]} */
  const HEADED = [
    { group: 'genre', head: 'Best by genre' },
    { group: 'canon', head: 'Critics & awards' }
  ];
  /* The lists with a picture (public/charts/<key>.webp, made for this app); one
   * the server adds later gets its leading posters until it has its own. */
  const PICTURED = new Set([
    'imdb-top', 'letterboxd-top', 'metacritic-top', 'sight-and-sound', 'afi-100', 'oscars-best-picture',
    ...'Action Adventure Animation Comedy Crime Documentary Drama Family Fantasy History Horror Music Mystery Romance Sci-Fi Sport Thriller War Western'
      .split(' ').map((g) => 'genre-' + g)
  ]);

  let idleId = 0;
  let prewarmTimer = 0;
  $effect(() => {
    if (S.splashActive || prewarm || prewarmTimer) return;
    prewarmTimer = setTimeout(() => {
      idleId = requestIdleCallback(() => {
        idleId = 0;
        prewarm = true;
      }, { timeout: 4000 });
    }, PREWARM_AFTER);
  });
  // One chunk per idle period: the mount itself happens in Svelte's flush right
  // after this callback, so a timeRemaining() loop here would release them all.
  /* Pre-built pictures are loaded but not decoded — the overlay is hidden — so
   * the first raise made the compositor decode all of them inside one commit
   * (an 85–90 ms task). Decoding them while building moved that off the ▲:
   * A/B on the TV, longest task of the first open 93 → 46 ms. */
  function decodeNew() {
    for (const im of /** @type {NodeListOf<HTMLImageElement>} */ (document.querySelectorAll('#search .catcard img:not([data-dec]), #search .strend img:not([data-dec])'))) {
      if (!im.closest('.catcard') && !(im.complete && im.naturalWidth)) continue;   // lazy, not loaded
      im.dataset.dec = '1';
      im.decode().catch(() => {});
    }
  }
  function mountStep() {
    idleId = 0;
    if (!cats) return;
    nCards = Math.min(cats.length, nCards + CARDS_PER_IDLE);
    tick().then(decodeNew);
    if (nCards < cats.length) idleId = requestIdleCallback(mountStep);
  }
  $effect(() => {
    if (!cats || S.search) return;
    untrack(() => {
      if (nCards < /** @type {Reel.ChartCategory[]} */ (cats).length && !idleId) idleId = requestIdleCallback(mountStep);
    });
  });
  $effect(() => {
    if (S.search && cats) untrack(() => (nCards = /** @type {Reel.ChartCategory[]} */ (cats).length));
  });
  onDestroy(() => {
    clearTimeout(prewarmTimer);
    if (idleId) cancelIdleCallback(idleId);
  });

  /* Fetched once Search is first up, or ahead of that shortly after boot
   * (`prewarm`), and again on the next raise if that failed. Every category
   * leaves here with its row and source (chartMeta). */
  $effect(() => {
    if (!(S.search || prewarm) || cats || loadingCats) return;
    loadingCats = true;
    catsError = '';
    mlCharts()
      .then((r) => (cats = catsCache = (r.categories || []).map((c) => ({ ...c, ...chartMeta(c) }))))
      .catch((e) => {
        catsError = e.retriable ? 'Charts temporarily unavailable.' : 'Charts failed: ' + e.message;
      })
      .finally(() => (loadingCats = false));
  });

  const chart = $derived(S.searchChart ? chartCache.get(S.searchChart) || null : null);
  /* The open chart's lists (movies and shows of a genre or a Top 250; the
   * critics' charts have one), and the one on screen. One at a time: the shows
   * would start 15 rows down, and a window over two grids re-laid the page out
   * inside glide frames (tried on the TV 2026-12-23 with 50 + 50 titles). */
  const lists = $derived((chart?.sections || []).filter((s) => s.results.length));
  let kind = $state(0);
  const list = $derived(lists[kind] || null);

  /* A list mounts its rows bit by bit and is windowed. With every
   * tile laid out, each D-pad move cost a ~60 ms task on the TV — the geometric
   * scan, style, pre-paint and paint all walk every tile box (measured
   * 2026-09-28: 250 tiles → 55–70 ms a move, 84 → none over 50 ms). So:
   *   · tiles mount a row at a time in idle time between presses (`shown`),
   *     not on the press: mounting a row on the key path cost ~50 ms a move
   *     on the first pass down, and 42 at once a 150 ms hitch (100 at once:
   *     230–410 ms, a row at a time 70–145 — 2026-12-23);
   *   · at most WIN rows are laid out: rows scrolled well
   *     above the focus are `hidden` (display:none, still mounted — no refetch,
   *     no remount) and the grid's padding-top stands in for them, so nothing on
   *     screen moves. The window follows the focus a row per idle period
   *     (`want`), not on the press: re-anchoring 4–5 rows on the key path was a
   *     53–67 ms task every 4–5 rows; a one-row step is a ~10 ms longer frame,
   *     off the key path. The press re-anchors only if idle time fell behind
   *     (a held ▼);
   *   · the next posters are fetched and decoded in idle time too
   *     (`ahead`): starting 7 fetches on the press was ~10 ms of it, and a
   *     row decoded ahead is only a cache hit when the glide brings it in. */
  const COLS = 7;
  const FIRST = 4; // rows mounted when a list opens
  const WIN = 12; // rows laid out
  const LEAD = 5; // rows kept above the focus row
  let shown = $state(FIRST); // rows mounted
  let win = $state(0); // first laid-out row
  let ahead = FIRST; // preload posters up to this row
  let preloaded = 0; // … done up to here
  let pad = $state(0); // px standing in for the hidden rows
  let want = 0; // first row the focus asks for (idle steps win toward it)
  let pitch = 0; // row pitch px (tile height + row gap), measured once per list
  let focusRow = 0; // the row the focus is (or last was) on
  const rowCount = $derived(Math.ceil((list?.results.length || 0) / COLS));

  /** The first rows of a list, from its top. @param {number} k index into `lists` */
  function showList(k) {
    shown = FIRST;
    ahead = FIRST;
    win = 0;
    want = 0;
    pad = 0;
    focusRow = 0;
    kind = k;
  }

  /* The switch sits at the left, above a grid as wide as the screen: from most
   * of the first row, geometry would send ▲ past it to the search bar, and ▼
   * from it into the second column. */
  /** @param {KeyboardEvent} e */
  function chartKey(e) {
    if (lists.length < 2) return;
    const a = document.activeElement;
    const to =
      e.keyCode === 38 && focusRow === 0 && a?.closest('.grid') ? '.chkinds .active'
      : e.keyCode === 40 && a?.closest('.chkinds') ? '.grid > .focus'
      : null;
    const el = to && document.querySelector('#search .chart ' + to);
    if (!el) return;
    e.preventDefault();
    e.stopPropagation();
    focusEl(el);
  }

  // From two laid-out rows. Reading offsetTop can force a layout, so only once.
  function rowPitch() {
    if (!pitch) {
      const tiles = /** @type {NodeListOf<HTMLElement>} */ (document.querySelectorAll('#search .chart .grid > .tile:not([hidden])'));
      pitch = tiles.length > COLS ? tiles[COLS].offsetTop - tiles[0].offsetTop : 0;
    }
    return pitch;
  }

  $effect(() => {
    const k = S.focusKey;
    if (!list || !k?.startsWith('lk-')) return;
    untrack(() => {
      const i = /** @type {Reel.ChartSection} */ (list).results.findIndex((it) => 'lk-' + it.type + '-' + it.id === k);
      if (i < 0) return;
      const row = (focusRow = Math.floor(i / COLS));
      ahead = row + 4;
      // Faster than idle time could keep up (a held ▼): mount on the press after all.
      if (row + 2 > shown && shown < rowCount) shown = Math.min(rowCount, row + 3);
      want = Math.max(0, row - LEAD);
      // Idle time moves the window; re-anchor here only when the focus nears
      // either edge of it because idle couldn't keep up.
      if ((row < win + 2 || row > win + WIN - 4) && want !== win && rowPitch() > 0) {
        win = want;
        pad = win * pitch;
      }
      kick();
    });
  });

  /* Idle work for a chart, a row per idle period: step the window a row
   * toward the focus, else mount the next row, else fetch + decode the posters
   * of the next row below the focus. */
  /* The loop stops once it has caught up (window at the focus, every row
   * mounted, the posters ahead decoded) and while Search is hidden — it used to
   * re-post itself forever, ~22 idle callbacks a second for as long as a chart
   * stayed open behind a detail page or the video (measured). A focus move or
   * raising Search again restarts it (kick). */
  let kick = () => {};
  $effect(() => {
    if (!list) return;
    const { results } = list;
    const n = rowCount;
    preloaded = 0;
    pitch = 0;
    let id = 0;
    const due = () => preloaded < Math.min(ahead, n);
    const pending = () => (want !== untrack(() => win) && rowPitch() > 0) || untrack(() => shown) < n || due();
    /** @param {IdleDeadline} deadline */
    const step = (deadline) => {
      id = 0;
      if (!S.search) return;
      if (deadline.timeRemaining() > 8) {
        const w = untrack(() => win);
        if (want !== w && rowPitch() > 0) {
          win = w + Math.sign(want - w);
          pad = win * pitch;
        } else if (untrack(() => shown) < n) shown = untrack(() => shown) + 1;
        else if (due()) {
          for (const it of results.slice(preloaded * COLS, (preloaded + 1) * COLS)) {
            const src = posterThumb(it.poster);
            if (!src) continue;
            const im = new Image();
            im.src = src;
            im.decode().catch(() => {});
          }
          preloaded++;
        }
      }
      if (pending()) id = requestIdleCallback(step);
    };
    kick = () => {
      if (!id) id = requestIdleCallback(step);
    };
    kick();
    return () => {
      cancelIdleCallback(id);
      id = 0;
      kick = () => {};
    };
  });
  $effect(() => {
    if (S.search) untrack(() => kick());
  });

  /* The cards stay up (dimmed, the card keeps focus) until the category's list
   * lands; only then does the view switch, onto its first tile. A 250-title
   * chart the server hasn't resolved yet takes a few seconds. */
  let opening = $state(/** @type {string | null} */ (null));
  let gen = 0;

  /** @param {Reel.ChartCategory} cat */
  async function openChart(cat) {
    const mine = ++gen;
    let c = chartCache.get(cat.key);
    if (!c) {
      opening = cat.key;
      try {
        c = await mlChart(cat.key);
      } catch (e) {
        if (mine === gen) toast(/** @type {VR.ApiError} */ (e).retriable ? 'Charts busy — try again in a moment' : 'Couldn’t load “' + cat.title + '”');
        return;
      } finally {
        if (mine === gen) opening = null;
      }
      c = { ...c, ...chartMeta(c) };
      chartCache.set(cat.key, c);
    }
    // Back, a keystroke or closing Search while it loaded: stay where we are.
    if (mine !== gen || !S.search || S.searchChart) return;
    for (const s of c.sections) seedAdds(s.results);
    const page = document.querySelector('#search .page');
    jumpScroll(page, 0);
    showList(0);
    S.searchChart = cat.key;
    await tick();
    focusEl(document.querySelector('#search .chart .grid > .focus'));
  }

  // Leaving Search (or typing, which unmounts this) abandons an open in flight.
  $effect(() => {
    if (!S.search) gen++;
  });
  onDestroy(() => gen++);

  const EAGER = 2 * COLS;
</script>

{#if chart}
  <!-- svelte-ignore a11y_no_static_element_interactions -->
  <div class="chart" onkeydown={chartKey}>
    <div class="chhead">
      <div class="cht">{chart.title}</div>
      <div class="chk">{chart.group === 'genre' ? 'The best rated on ' : ''}{chart.source}{list ? ' · ' + list.results.length + ' titles' : ''}</div>
      {#if lists.length > 1}
        <div class="chkinds">
          {#each lists as l, k (l.type)}
            <button class="pill focus" class:active={k === kind} data-focus="ck-{l.type}" aria-pressed={k === kind} onclick={() => k !== kind && showList(k)}
              >{l.title}</button
            >
          {/each}
        </div>
      {/if}
    </div>
    <div class="grid" style:padding-top={pad ? pad + 'px' : null}>
      {#each list?.results.slice(0, shown * COLS) || [] as item, i (item.type + ':' + item.id)}
        <LookupTile {item} rank={item.rank ?? 0} eager={i < EAGER} hidden={i < win * COLS || i >= (win + WIN) * COLS} {onopen} />
      {/each}
    </div>
  </div>
{/if}
<!-- The cards stay mounted (just hidden) while a category is open: rebuilding
     them on Back cost ~90 ms of script plus a full re-raster of every card. -->
{#if cats}
  <div class="browse" class:dim={opening} hidden={!!chart}>
    {#if rows.top.length}
      <div class="cats lead" style:--n={rows.top.length}>
        {#each rows.top as c (c.key)}{@render card(c, c.source)}{/each}
      </div>
    {/if}
    {#each HEADED as h (h.group)}
      {#if rows[h.group].length}
        <div class="bhead">{h.head}</div>
        <div class="cats" class:genres={h.group === 'genre'}>
          {#each rows[h.group] as c (c.key)}{@render card(c, h.group === 'genre' ? '' : c.source)}{/each}
        </div>
      {/if}
    {/each}
  </div>
{:else if catsError}
  <div class="shint">{catsError}</div>
{:else}
  <Loading inline delay={300} />
{/if}

<!-- A category card: its name (and who publishes the list) on the left of its
     picture, or beside a stack of its leading posters while it has none. -->
{#snippet card(/** @type {Reel.ChartCategory} */ c, /** @type {string} */ kicker)}
  {@const pic = PICTURED.has(c.key)}
  <button class="catcard focus" class:pic class:busy={opening === c.key} data-focus="cat-{c.key}" onclick={() => openChart(c)}>
    <div class="ccart">
      {#if pic}<img class="whole" src="./charts/{c.key}.webp" alt="" decoding="async" />
      {:else}
        {#each c.posters as p, i (p)}
          <img src={p} alt="" decoding="async" style="--i:{i}" />
        {/each}
      {/if}
    </div>
    <div class="cctxt">
      {#if kicker}<div class="cck">{kicker}</div>{/if}
      <div class="cct" class:long={c.title.length > 18}>{c.title}</div>
    </div>
    {#if opening === c.key}<span class="mlbars"><i></i><i></i><i></i></span>{/if}
  </button>
{/snippet}
