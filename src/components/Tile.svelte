<script>
  import { onDestroy } from 'svelte';
  import { imgUrl, prefetch, seasonsPath, itemPath } from '../lib/api.js';
  import { fmtRuntime, timeLeft, yearOf } from '../lib/format.js';
  import { openItem } from '../lib/nav.svelte.js';
  import { tileStatus, ringClass } from '../lib/activity.svelte.js';
  import Icon from './Icon.svelte';

  /* kind: 'cw' (continue watching) | 'nextup' — 16:9 cards — | 'added' (posters: grids too)
   * eager: this tile is above the fold, so don't defer its poster. Chrome 120
   *   on this TV applies an effectively ZERO lazy-load margin (measured: in a
   *   1920-wide .strip exactly the 8 tiles intersecting the viewport load, the
   *   9th does not), so `loading="lazy"` never over-fetches here — it only
   *   risks starting the visible posters one observer tick late. */
  /* pend: the activity group for this title when new episodes (or a better
   *   file) are still downloading — a thin white bar on the poster and the
   *   state in the caption. Only the library grids pass it. */
  /* onplay: Home's Continue Watching and Next Up — OK plays the item instead of
   *   opening its page. Everywhere else OK opens the detail page.
   * onhold: hold OK (data-hold → okhold) opens the tile's menu — Home's Jellyfin
   *   rails and the library grids (tilemenu.svelte.js). */
  /** @type {{ item: Jf.BaseItemDto, kind?: VR.TileKind, eager?: boolean, pend?: VR.ActivityGroup | null, onplay?: ((item: Jf.BaseItemDto) => void) | null, onhold?: VR.TileHold | null }} */
  let { item, kind = 'added', eager = false, pend = null, onplay = null, onhold = null } = $props();

  /* Opening a tile costs a fresh /Items/{id}?userId= (measured ~85 ms) plus
   * a 1920-wide backdrop (~275 KB, ~110 ms cold) before the detail page paints.
   * Both are derivable from the tile itself, so warm them once the D-pad has
   * settled here — the dwell timer is what stops remote auto-repeat from firing
   * a request per tile as the user sweeps along a row. Not for a tile whose OK
   * plays (onplay): the player takes the item as it is, and Home's hero already
   * loads that backdrop. */
  const DWELL = 350;
  /** @type {ReturnType<typeof setTimeout> | null} */
  let dwell = null;

  function warm() {
    prefetch(itemPath(item.Id));
    if (item.Type === 'Series') prefetch(seasonsPath(item.Id)); // SeriesDetail's next hop
    const bg = imgUrl(item, 'Backdrop', { w: 1920 }) || imgUrl(item, 'Primary', { h: 1080 });
    if (bg) new Image().src = bg; // straight into the HTTP cache (max-age=1y)
  }

  function onFocus() {
    clearTimeout(dwell);
    dwell = setTimeout(warm, DWELL);
  }

  function onBlur() {
    clearTimeout(dwell);
    dwell = null;
  }

  /* Pressing OK destroys this screen; a dwell that fires afterwards would just
   * duplicate the fetch Detail is already making. */
  onDestroy(() => clearTimeout(dwell));

  const isEp = $derived(item.Type === 'Episode');
  const ud = $derived(item.UserData || {});
  const pct = $derived(ud.PlayedPercentage ? Math.min(100, ud.PlayedPercentage) : 0);
  /* The rails you play from are wide cards. Continue Watching wears the title's
   * 16:9 art with its name on it (Thumb; an episode has its series'), Next Up the
   * episode's own still, which says where in the story it is. */
  // svelte-ignore state_referenced_locally — every call site passes `kind` as a literal (Home's Rails 'cw' / 'nextup', grids 'added'), so it never changes on a mounted Tile
  const landscape = kind === 'cw' || kind === 'nextup';
  const img = $derived.by(() => {
    if (!landscape) return imgUrl(item, 'Primary', { h: 420 }) || imgUrl(item, 'Backdrop', { h: 420 });
    const still = isEp ? imgUrl(item, 'Primary', { w: 440 }) : null;
    return (kind === 'nextup' && still) || imgUrl(item, 'Thumb', { w: 440 }) || imgUrl(item, 'Backdrop', { w: 440 }) || still || imgUrl(item, 'Primary', { h: 420 });
  });
  /* Library tiles: a resume bar on a half-watched movie, the unwatched-episode
   * count on a series, a tick on anything fully watched. */
  const unplayed = $derived(item.Type === 'Series' ? ud.UnplayedItemCount || 0 : 0);
  const watched = $derived(!!ud.Played && !unplayed);
  /* "S2:E5" — only when the item actually carries the numbers, so a stray
   * episode without them doesn't caption itself "S0:E0". */
  const epNum = $derived(
    isEp && (item.ParentIndexNumber != null || item.IndexNumber != null)
      ? 'S' + (item.ParentIndexNumber ?? 0) + ':E' + (item.IndexNumber ?? 0)
      : ''
  );

  /** @param {Jf.BaseItemDto} it "2019 · 2h 16m", "2022 · 2 seasons" */
  function facts(it) {
    const n = it.ChildCount || it.SeasonCount;
    return [yearOf(it), it.Type === 'Series' ? (n ? n + (n === 1 ? ' season' : ' seasons') : '') : fmtRuntime(it.RunTimeTicks)];
  }

  /* a poster that failed to load (404, server gone) shows the placeholder,
   * not an empty box; keyed by URL so a new one gets its own chance */
  let broken = $state('');
</script>

<button
  class="tile focus {landscape ? 'w' : 'v'}"
  data-focus="tile-{item.Id}"
  onfocus={onplay ? undefined : onFocus}
  onblur={onplay ? undefined : onBlur}
  onclick={() => (onplay ? onplay(item) : openItem(item.Id, item.Type))}
  data-hold={onhold ? '' : undefined}
  onokhold={onhold ? (/** @type {Event} */ e) => onhold(item, /** @type {Element} */ (e.currentTarget)) : undefined}
>
  <div class="poster">
    {#if img && broken !== img}
      <img loading={eager ? 'eager' : 'lazy'} decoding="async" src={img} alt="" onerror={() => (broken = img)} />
    {:else}<div class="ph">{isEp ? item.SeriesName || item.Name : item.Name}</div>{/if}

    {#if landscape}
      {#if onplay}<span class="playmark"><Icon name="play" /></span>{/if}
      {#if pct}<div class="progress"><i style="width:{pct}%"></i></div>
      {:else if kind === 'nextup' && fmtRuntime(item.RunTimeTicks)}<div class="runbadge">{fmtRuntime(item.RunTimeTicks)}</div>{/if}
    {:else}
      {#if unplayed}
        <div class="cntbadge">{unplayed > 99 ? '99+' : unplayed}</div>
      {:else if watched}
        <div class="watched-dot"><Icon name="check" inline /></div>
      {/if}
      {#if pend}<i class="dlmark bare {ringClass(pend)}"><b><i style="width:{Math.round((pend.progress || 0) * 100)}%"></i></b></i>
      {:else if pct && !watched}<div class="progress"><i style="width:{pct}%"></i></div>{/if}
    {/if}
  </div>

  <!-- The caption sits under the artwork on every tile: painted on the poster
       it fought the poster's own title art. -->
  <div class="cap">
    {#if kind === 'cw'}
      <div class="t"><span class="ti">{isEp ? item.SeriesName || item.Name : item.Name}</span></div>
      <div class="s">{(isEp ? [epNum, item.Name] : [timeLeft(item)]).filter(Boolean).join(' · ')}</div>
    {:else if kind === 'nextup'}
      <div class="t"><span class="ti">{item.SeriesName || item.Name}</span></div>
      <div class="s">{[epNum, item.Name].filter(Boolean).join(' · ')}</div>
    {:else}
      <div class="t"><span class="ti">{item.Name}</span></div>
      <!-- with a download in flight the status word leads the line: the bar on the
           poster alone doesn't say which state it is -->
      <div class="s {pend ? 'dlstat ' + ringClass(pend) : ''}">{(pend ? [tileStatus(pend), facts(item)[1]] : facts(item)).filter(Boolean).join(' · ')}</div>
    {/if}
  </div>
</button>
