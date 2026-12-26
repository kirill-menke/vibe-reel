<script module>
  /* Helpers shared with Search.svelte: what the library already has (for the
   * in-library tick and a direct open), a lookup result's tile props, and the
   * "open the richest detail" step. */
  import { api, itemsPath } from '$lib/api.js';
  import { act, providerId, STATUS_LABEL } from '$lib/activity.svelte.js';
  import { posterThumb } from '$lib/medialib.js';
  import { inLibrary, addState, addToLibrary, lookupGroup, lookupOpener } from '$lib/lookup.svelte.js';
  import { S, openItem } from '$lib/nav.svelte.js';
  import { untrack } from 'svelte';
  import { R } from '../lib/router.svelte.js';
  import { downloadOf } from './Library.svelte';

  /* ---- library index: provider id → Jellyfin item, one list per kind ----
   * Search and the charts ask "is this lookup result a Jellyfin title, and is it
   * watched?" for up to 250 titles at once; one light list query per kind
   * answers all of them (no images/MediaSources; ~1 KB per title). Kept 2 min,
   * and only for the play session it was read in: a player close (R.playerClosed
   * — not a trailer's) makes the next call re-read it. `fresh` re-reads it now
   * (My library: a watched toggle on the page it pushed must show on the way back).
   *
   * An index is { byId: Map(pid → item), sig, names() }. A re-read that comes
   * back with nothing a tile shows changed resolves to the SAME object as
   * before, so a screen can skip the assignment — a chart re-ran all 250
   * resultTile()s on every activation for an identical answer. */
  const IDX_TTL = 120000;
  /** @type {Record<string, { at: number, closed: number, p: Promise<VR.LibIndex> }>} */
  const idx = {}; // type -> { at, closed, p }
  /** @type {Record<string, VR.LibIndex>} */
  const lastIdx = {}; // type -> the last index built

  /** @param {string} type 'tv' | 'movie' @param {boolean} [fresh] @returns {Promise<VR.LibIndex>} */
  export function libIndex(type, fresh = false) {
    const closed = untrack(() => R.playerClosed);
    const e = idx[type];
    if (!fresh && e && e.closed === closed && Date.now() - e.at < IDX_TTL) return e.p;
    const tv = type === 'tv';
    const p = /** @type {Promise<Jf.QueryResult>} */ (api(
      itemsPath({
        IncludeItemTypes: tv ? 'Series' : 'Movie',
        Recursive: true,
        Fields: 'ProviderIds,ProductionYear',
        EnableImageTypes: 'Primary',
        ImageTypeLimit: 1
      })
    )).then((r) => {
      const next = makeIndex(r.Items || [], tv);
      const prev = lastIdx[type];
      if (prev && prev.sig === next.sig) return prev;
      lastIdx[type] = next;
      return next;
    });
    idx[type] = { at: Date.now(), closed, p };
    p.catch(() => idx[type]?.p === p && delete idx[type]);
    return p;
  }

  /** @param {Jf.BaseItemDto[]} items @param {boolean} tv @returns {VR.LibIndex} */
  function makeIndex(items, tv) {
    const byId = new Map();
    let sig = '';
    for (const it of items) {
      const pid = providerId(it, tv ? 'tvdb' : 'tmdb');
      if (!pid) continue;
      byId.set(pid, it);
      // what a tile made from it shows (resultTile → Tile item): poster, title, year, tick, bar
      const ud = it.UserData || {};
      sig += pid + '=' + it.Id + ':' + (it.ImageTags?.Primary || '') + ':' + it.Name + ':' + (it.ProductionYear || '') + ':' +
        !!ud.Played + ':' + (ud.UnplayedItemCount ?? '') + ':' + Math.round(ud.PlayedPercentage || 0) + '|';
    }
    /** @type {VR.LibName[] | null} */
    let names = null;
    return {
      byId,
      sig,
      /* every title's name folded for Search's instant matches — once per
       * index, on the first keystroke that needs it, not per keystroke */
      names: () =>
        names ||
        (names = [...byId.values()].map((jf) => {
          const n = fold(jf.Name);
          return { jf, n, bare: n.replace(ARTICLE, ''), words: n.split(' '), flat: n.replaceAll(' ', '') };
        }))
    };
  }

  /* Forgiving title matching (Search's instant library matches): accents,
   * apostrophes, punctuation and a leading article don't count. */
  /** @param {string | null | undefined} s @returns {string} */
  export function fold(s) {
    return (s || '')
      .normalize('NFKD')
      .replace(/[\u0300-\u036f]/g, '')
      .toLowerCase()
      .replace(/['’]/g, '')
      .replace(/&/g, ' and ')
      .replace(/[^a-z0-9]+/g, ' ')
      .trim();
  }
  export const ARTICLE = /^(the|a|an) /;

  /* Tile props for a Sonarr/Radarr lookup (or chart) result. `jf` = its
   * Jellyfin item when the library has it: then the tile is that item
   * (Jellyfin poster, progress, watched tick). Library membership is never
   * spelled out — no "In library" caption, no "Not in library" / "Added"
   * badge (round 3: the user found them noise; the detail page says where a
   * title stands). The quick-add "+" is the one mark, on titles that can be
   * added. `ranked`: the rank badge holds the top-left corner, so a download
   * badge goes bottom-left. Reactive (activity feed, add state). */
  /** @param {Reel.LookupResult} item @param {Jf.BaseItemDto | null} jf @param {string} sub @param {boolean} [ranked] @returns {VR.ResultTile} */
  export function resultTile(item, jf, sub, ranked = false) {
    const g = lookupGroup(item);
    if (jf) {
      const lib = { item: jf, sub };
      // a library title with grabs in flight (new episodes, an upgrade) keeps
      // its real tile and gets the library grid's badge, not the pending ring
      if (!g || act.stale) return lib;
      if (g.type === 'tv') return { ...lib, count: g.items.length };
      const t = g.status === 'downloading' ? Math.round((g.progress || 0) * 100) + '%' : STATUS_LABEL[g.status] || g.status;
      return { ...lib, badge: { text: t, kind: 'gold', icon: 'download', bottom: ranked } };
    }
    const st = addState(item);
    return {
      title: item.title,
      sub,
      img: posterThumb(item.poster),
      watched: false,
      progress: 0,
      download: g ? downloadOf(g) : null,
      // the "+" stays and answers: spinner while adding, then a gold ✓ (LIB-02)
      addState: g ? null : st,
      onadd: !g && (st === 'idle' || st === 'error') ? () => addToLibrary(item) : null
    };
  }

  /** @param {Pick<Reel.LookupResult, 'type'>} item */
  export function kindWord(item) {
    return item.type === 'tv' ? 'Show' : 'Movie';
  }

  /* Open the richest screen for a result: its Jellyfin detail, PendingDetail
   * while the first download is in flight, else LookupDetail. The lookup
   * step can take a moment — navigating away meanwhile (S.epoch) cancels it. */
  let opening = false;
  /** @param {Reel.LookupResult} item @param {Jf.BaseItemDto | null} [jf] */
  export async function openResult(item, jf) {
    if (jf) return openItem(jf.Id, jf.Type);
    if (opening) return;
    opening = true;
    const ep = S.epoch;
    try {
      const go = await lookupOpener(item);
      if (S.epoch === ep) go();
    } finally {
      opening = false;
    }
  }

  /* chart key → { inLib }, filled when a chart page has loaded; the Search
   * tab's category cards show it */
  /** @type {Record<string, { inLib: number }>} */
  export const chartStats = $state({});
  /** @type {Map<string, Reel.Chart>} */
  const chartCache = new Map(); // key -> chart (published rankings don't move within a session)

  /* A category's (or chart's) browse row and who publishes the list. A
   * reel-api from before the critics' lists sends neither — it had IMDb's Top
   * 250s and the genres only — so both are filled in from the key, here and
   * nowhere else. */
  /** @param {{ key: string, group?: Reel.ChartGroup, source?: string }} c @returns {Pick<Reel.ChartCategory, 'group' | 'source'>} */
  export function chartMeta(c) {
    return { group: c.group || (c.key.startsWith('genre-') ? 'genre' : 'top'), source: c.source || 'IMDb' };
  }

  /* What a list is called on its Search card and its page: a Top 250 by who
   * ranks it ("IMDb Top 250", "Letterboxd Top 250"), every other list by its
   * own title. */
  /** @param {{ group: Reel.ChartGroup, source: string, title: string }} c @returns {string} */
  export function chartTitle(c) {
    return c.group === 'top' ? c.source + ' ' + c.title : c.title;
  }

  /* the kinds a list holds, as its card says them */
  /** @param {Iterable<Reel.MediaType>} types @returns {string} */
  export function kindsWord(types) {
    const t = new Set(types);
    return t.size > 1 ? 'Movies & shows' : t.has('tv') ? 'Shows' : 'Movies';
  }
</script>

<script>
  import { onDestroy, tick } from 'svelte';
  import NavBar from '../components/NavBar.svelte';
  import Segmented from '../components/Segmented.svelte';
  import Tile from '../components/Tile.svelte';
  import Skeleton from '../components/Skeleton.svelte';
  import StateMessage from '../components/StateMessage.svelte';
  import LoadError from '../components/LoadError.svelte';
  import Icon from '../components/Icon.svelte';
  import ContextMenu from '../components/ContextMenu.svelte';
  import { mlChart } from '$lib/medialib.js';
  import { seedAdds } from '$lib/lookup.svelte.js';
  import { scrollPast } from '../lib/gestures.js';
  import { DUR, rm, fadeInRest } from '../lib/safe.js';
  import { chartArt } from '../lib/chartart.js';
  import { lit, lightOf } from '../lib/artlight.js';
  import { sliceAhead } from '../../../web/src/lib/gridkeys-slices.js';

  let { params = {}, active = false } = $props();

  const key = untrack(() => params.key || '');

  /** @type {Reel.Chart | null} */
  let chart = $state.raw(chartCache.get(key) || null);
  const skelSeen = !chartCache.get(key); // the skeleton shows first: the chart dissolves in over it
  /* Row and publisher: the Search card that pushed this page passes them,
   * resolved; a web link carries only key + title (urlsync), so there they
   * come with the chart — until it loads, no eyebrow and the link's title. */
  const meta = $derived(params.group ? chartMeta({ key, group: params.group, source: params.source }) : chart && chartMeta(chart));
  const title = $derived(meta ? chartTitle({ ...meta, title: params.title || chart?.title || '' }) : params.title || '');
  const eyebrow = $derived(!meta ? '' : meta.group === 'top' ? 'Chart' : meta.group === 'genre' ? 'Best rated' : meta.source);
  let error = $state(null);
  /** @type {{ tv: VR.LibIndex | null, movie: VR.LibIndex | null }} */
  let maps = $state.raw({ tv: null, movie: null });
  let kind = $state(''); // the list the switch picked; '' = the first
  let filter = $state('all'); // all | out | in
  let solid = $state(false);
  let el = $state(/** @type {HTMLElement | null} */ (null)); // the .screen scroller
  let barEl = $state(/** @type {HTMLDivElement | null} */ (null)); // the switch and the filter
  let dead = false;

  async function load() {
    const c = chartCache.get(key) || (await mlChart(key));
    if (dead) return;
    for (const s of c.sections || []) seedAdds(s.results || []);
    chartCache.set(key, c);
    chart = c;
    error = null;
  }
  function loadIndex() {
    for (const t of /** @type {Reel.MediaType[]} */ (['tv', 'movie'])) {
      libIndex(t)
        .then((m) => !dead && maps[t] !== m && (maps = { ...maps, [t]: m }))
        .catch(() => {});
    }
  }
  const retry = () =>
    load().catch((e) => {
      if (!dead) error = e;
      throw e;
    });

  retry().catch(() => {});
  loadIndex();

  /* Showing again — back from an Add (LookupDetail), a while away, or after the
   * player closed (play state moved; libIndex re-reads after a close): refresh
   * the index cheaply. While hidden, a close costs nothing. */
  $effect(() => {
    R.playerClosed;
    if (active) untrack(loadIndex);
  });

  onDestroy(() => (dead = true));

  const jfOf = (/** @type {Reel.LookupResult} */ item) => maps[item.type]?.byId.get(String(item.id)) || null;
  const inLib = (/** @type {Reel.LookupResult} */ item) => !!jfOf(item) || inLibrary(item);

  /* The chart's lists — a genre's movies and its shows, IMDb's two Top 250s —
   * one on screen at a time: stacked, the shows started a hundred movies down. */
  const lists = $derived((chart?.sections || []).filter((s) => s.results.length));
  const list = $derived(lists.find((s) => s.type === kind) || lists[0] || null);

  /* Mounting all 250 tiles in the push was an ~90 ms task (measured): a
   * list's first tiles go in at once, the rest 48 per frame after that. */
  const FIRST = 24;
  let limit = $state(FIRST);
  $effect(() => {
    if (!list) return;
    const n = list.results.length;
    if (__PHONE__ && __WEB__) {
      // the web: more only as the viewport nears the end (gridkeys-slices.js)
      untrack(() => el && limit < n && sliceAhead(el, '.chart__grid', (k) => {
        if (dead) return false;
        limit += k;
        return limit < n;
      }));
      return;
    }
    let raf = 0;
    const step = () => {
      limit += 48;
      if (limit < n) raf = requestAnimationFrame(step);
    };
    untrack(() => limit < n && (raf = requestAnimationFrame(step)));
    return () => cancelAnimationFrame(raf);
  });

  const all = $derived(!list ? [] : filter === 'all' ? list.results : list.results.filter((r) => (filter === 'in') === inLib(r)));
  const indexed = $derived(!!(maps.tv && maps.movie));
  const subHead = $derived(
    (list?.title || 'Movies') + (!list ? '' : indexed ? ' · ' + list.results.filter(inLib).length + ' in your library' : ' · ' + list.results.length + ' titles')
  );

  $effect(() => {
    if (chart && indexed) chartStats[key] = { inLib: lists.reduce((n, s) => n + s.results.filter(inLib).length, 0) };
  });

  /* One of three views of one list → a segmented control, not chips (LIB-04). */
  const FILTERS = [
    { value: 'all', label: 'All' },
    { value: 'out', label: 'Not in library' },
    { value: 'in', label: 'In library' }
  ];
  /* phone: a chip beside the kinds, its menu under it (a second control over the
   * full width pushed the first row of posters down by its own height) */
  let filterRect = $state(/** @type {DOMRect | null} */ (null));
  /** @type {VR.CtxItem[]} */
  const filterItems = $derived(FILTERS.map((f) => ({ label: f.value === 'all' ? 'All titles' : f.label, checked: f.value === filter, action: () => ((filter = f.value), settle()) })));

  /* phone: the list's picture from its card on Search heads its page and lights it */
  const art = __WEB__ ? null : chartArt(key);
  let light = $state(/** @type {string | null} */ (null));
  if (!__WEB__) lightOf(art).then((c) => (light = c));

  /** @param {string} v */
  function setKind(v) {
    if (v === list?.type) return;
    kind = v;
    limit = FIRST;
    settle();
  }
  /* Another list, or another view of it: from deep in the old one the page
   * would clamp to wherever the shorter grid ends; instead the controls come
   * to rest under the nav bar, and the new grid fades in rather than swapping
   * in one frame. */
  async function settle() {
    await tick();
    if (dead || !el || !barEl) return;
    const bar = /** @type {HTMLElement | null} */ (el.querySelector(':scope > .spacer-navbar'))?.offsetHeight || 0;
    const top = barEl.offsetTop - bar;
    if (el.scrollTop > top) el.scrollTop = top;
    const d = rm(DUR.fast);
    if (d) for (const n of el.querySelectorAll('.chart__grid, :scope > .state')) n.animate([{ opacity: 0 }, { opacity: 1 }], { duration: d, easing: 'linear' });
  }

  const subLine = (/** @type {Reel.ChartResult} */ it) => [it.year, it.rating ? '★ ' + it.rating.toFixed(1) : ''].filter(Boolean).join(' · ');
  const EAGER = 9;
</script>

<NavBar {title} {solid} />
<main class="screen chart {art ? 'chart--art' : ''}" bind:this={el} use:scrollPast={{ y: __WEB__ || !art ? 64 : 150, onchange: (v) => (solid = v) }}>
  {#if !__WEB__ && art}
    <div class="detail__light detail__light--card" aria-hidden="true" use:lit={light}></div>
    <div class="chart__art" aria-hidden="true"><img src={art} alt="" /></div>
  {/if}
  <div class="spacer-navbar"></div>
  <header class="pagehead">
    <p class="pagehead__eyebrow">{eyebrow}</p>
    <h1 class="pagehead__title">{title}</h1>
    <p class="pagehead__sub">{subHead}</p>
  </header>

  {#if error && !chart}
    <LoadError title="Couldn’t load this chart" {error} {retry} />
  {:else if !chart}
    <div class="chart__bar" aria-hidden="true">
      {#if params.kinds > 1}<div class="pills">{#each { length: params.kinds } as _, i (i)}<Skeleton kind="pill" w="84px" h="var(--btn-h-sm)" />{/each}</div>{/if}
      <div class="chart__seg"><Skeleton kind="pill" w="100%" h="var(--seg-h)" /></div>
    </div>
    <div class="grid">
      {#each Array(9) as _, i (i)}<Tile skeleton />{/each}
    </div>
  {:else}
    <div class="chart__bar" bind:this={barEl} use:fadeInRest={skelSeen}>
      {#if lists.length > 1}
        <div class="pills" role="tablist" aria-label="Kind">
          {#each lists as l (l.type)}
            <button type="button" class="pill {l === list ? 'pill--active' : ''}" role="tab" aria-selected={l === list} onclick={() => setKind(l.type)}>{l.title}</button>
          {/each}
        </div>
      {/if}
      {#if __WEB__}
        <div class="chart__seg"><Segmented options={FILTERS} value={filter} label="Filter" onchange={(/** @type {string} */ v) => ((filter = v), settle())} /></div>
      {:else}
        <button type="button" class="chip chart__filter {filter === 'all' ? '' : 'chip--on'}" aria-haspopup="menu" onclick={(e) => (filterRect = e.currentTarget.getBoundingClientRect())}>
          {filterItems.find((f) => f.checked)?.label}<Icon name="chevron-down" />
        </button>
      {/if}
    </div>
    {#if all.length}
      <div class="grid chart__grid">
        {#each all.slice(0, limit) as item, i (item.type + ':' + item.id)}
          {@const jf = jfOf(item)}
          <Tile {...resultTile(item, jf, subLine(item), item.rank != null)} rank={item.rank} eager={i < EAGER} onclick={() => openResult(item, jf)} />
        {/each}
      </div>
    {:else}
      <StateMessage
        icon="search"
        title={filter === 'in' ? 'None of these in your library yet' : 'You have every title here'}
        text={filter === 'in' ? 'Add one from the list — it shows up here once it’s in.' : 'Everything on this chart is already in your library.'}
        card
      />
    {/if}
  {/if}
</main>

{#if !__WEB__}
  <ContextMenu open={!!filterRect} rect={filterRect} under label="Show" onclose={() => (filterRect = null)} items={filterItems} />
{/if}
