<script>
  /* A Search result as a library tile: the same .tile.v shell as Tile.svelte /
   * PendingTile.svelte — poster, caption under it — so the results grid reads
   * exactly like the Movies/Shows grids. The badge says where the title stands
   * here (in the library / just added / failed / a grab's progress). OK opens
   * the title's detail screen (see openResult in Search.svelte); adding happens
   * from there. */
  import Icon from './Icon.svelte';
  import { posterThumb } from '../lib/medialib.js';
  import { MON } from '../lib/format.js';
  import { addState, lookupGroup } from '../lib/lookup.svelte.js';
  import { act, tileStatus } from '../lib/activity.svelte.js';
  import { plainTitle } from '../lib/words.js';

  /* `rank`: a chart position (Search's browse categories), in the poster's corner.
   * `hidden`: laid out of the way by Browse's windowing, still mounted.
   * `showYear`: false on Home's Trending rails, where every title is this year's. */
  /** @type {{ item: VR.LookupTileItem, eager?: boolean, rank?: number, hidden?: boolean, showYear?: boolean, onopen: (item: Reel.LookupResult) => void }} */
  let { item, eager = false, rank = 0, hidden = false, showYear = true, onopen } = $props();

  const art = $derived(posterThumb(item.poster));

  /* Not `state`: svelte2tsx would read every `$state(...)` here as a store subscription to it. */
  const addSt = $derived(addState(item));
  const pend = $derived(lookupGroup(item));
  /* A grab in flight says so in the badge slot, live, instead of "In library":
   * "43%" while downloading, the status word otherwise. */
  const dl = $derived(
    !pend ? '' : act.stale ? '' : pend.status === 'downloading' ? Math.round((pend.progress || 0) * 100) + '%' : pend.status === 'warning' ? 'Problem' : tileStatus(pend)
  );
  /* Library grids are one kind per tab; search mixes both, so the caption names
   * it. A trending or chart result sits on a one-kind rail/section, so it shows
   * its IMDb rating and vote count instead, after the year (so an ellipsis only
   * ever eats the votes) — and, for a movie still in cinemas, when it
   * comes out digitally (a line of its own: with the votes it no longer fits
   * beside them). Until then there is nothing to download. */
  const STAR = '*';   // the rating's place in the line, drawn with an icon
  const star = $derived(item.rating ? STAR : '');
  const votes = $derived(item.rating_votes ? ' (' + fmtVotes(item.rating_votes) + ')' : '');
  const sub = $derived(
    (item.rating_votes ? [showYear && item.year, star] : [item.year, item.type === 'movie' ? 'Movie' : 'Show', star]).filter(Boolean)
  );
  const digital = $derived.by(() => {
    const d = item.rating && item.digital_release && new Date(item.digital_release + 'T00:00');
    return d && d > new Date() ? 'Digital ' + d.getDate() + ' ' + MON[d.getMonth()] : '';
  });

  /* 42742 → 42k, 1090000 → 1.1M */
  /** @param {number} n */
  function fmtVotes(n) {
    if (n >= 999500) return (n / 1e6).toFixed(1).replace(/\.0$/, '') + 'M';
    if (n >= 1e3) return Math.round(n / 1e3) + 'k';
    return String(n);
  }

  /* a poster that failed to load (404, server gone) shows the placeholder,
   * not an empty box; keyed by URL so a new one gets its own chance */
  let broken = $state('');
</script>

<button class="tile focus v" data-focus="lk-{item.type}-{item.id}" {hidden} onclick={() => onopen(item)}>
  <div class="poster">
    {#if art && broken !== art}
      <!-- posterThumb(): the lookup hands out the CDN's full-size artwork (TMDB
           /original is ~900 KB at 2000×3000); decoding that into a 236px box is
           the stall the D-pad hits. -->
      <img loading={eager ? 'eager' : 'lazy'} decoding="async" src={art} alt="" onerror={() => (broken = art)} />
    {:else}<div class="ph">{item.title}</div>{/if}

    {#if dl}
      <div class="techbadge lk dl"><Icon name="download" inline /> {dl}</div>
    {:else if addSt === 'added'}
      <!-- just the tick: a list where half the titles read "In library" is a wall
           of badges; the page behind OK says it in words -->
      <div class="techbadge lk have"><Icon name="check" inline /><span class="sr">In library</span></div>
    {:else if addSt === 'done'}
      <div class="techbadge lk ok"><Icon name="check" inline /> Added</div>
    {:else if addSt === 'error'}
      <div class="techbadge lk err">Add failed</div>
    {/if}
    {#if rank}<div class="runbadge rank">#{rank}</div>{/if}
    {#if addSt === 'adding'}
      <div class="mlover"><span class="mlbars"><i></i><i></i><i></i></span>Adding…</div>
    {/if}
  </div>

  <div class="cap">
    <div class="t"><span class="ti">{plainTitle(item.title, item.year)}</span></div>
    <div class="s">{#each sub as p, i (i)}{#if i}{' · '}{/if}{#if p === STAR}<Icon name="star" inline />{' '}{item.rating?.toFixed(1)}{votes}{:else}{p}{/if}{/each}</div>
    {#if digital}<div class="s">{digital}</div>{/if}
  </div>
</button>
