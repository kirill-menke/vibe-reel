<script module>
  /* The lists of the episode that is playing, by season, kept while it plays:
   * opening the panel again shows its season at once. Another episode asks
   * again — leaving one can mark it watched. The show's seasons are kept for
   * as long as episodes of that show play. */
  let keptFor = '';
  /** @type {Map<string, Jf.BaseItemDto[]>} */
  let kept = new Map();
  let seasonsFor = '';
  /** @type {Jf.BaseItemDto[] | null} */
  let keptSeasons = null;
</script>

<script>
  /* Episodes (P.panel === 'episodes', web only): the playing episode's season
   * as a popover over the right end of the bar, in ChapterPanel's shell. One
   * row per episode that has a file (IsMissing=false, so every row plays):
   * number, title and runtime, "Now playing" on the current one, "Watched" on
   * those seen. Text only — stills and synopses of episodes not yet watched
   * spoil. A click hands the row's item to `onpick`.
   *
   * A show with more than one season has its heading as a button: it swaps
   * the rows for the seasons (the listed one ticked), and a season picked
   * there is listed in the same panel. */
  import Icon from '$p/components/Icon.svelte';
  import { panelIn, panelOut } from '$p/player/pickers.js';
  import { api, qs } from '$lib/api.js';
  import { cfg } from '$lib/config.js';
  import { fmtRuntime } from '$lib/format.js';
  import { P } from '$lib/player.svelte.js';

  /** @type {{ onclose: () => void, onpick: (ep: Jf.BaseItemDto) => void }} */
  let { onclose, onpick } = $props();

  // the panel closes whenever another episode starts: what plays at mount is its subject
  const it = P.item;
  const season = it?.ParentIndexNumber;
  /** the season that plays: asked by its id, else by its number; titled from its number until the seasons say its name
   * @type {{ key: string, id?: string, title: string }} */
  const own = { key: it?.SeasonId || 'own', id: it?.SeasonId || undefined, title: season == null ? 'Episodes' : season === 0 ? 'Specials' : 'Season ' + season };
  let ownTitle = $state(own.title);
  const isOwn = (/** @type {Jf.BaseItemDto} */ s) => (it?.SeasonId ? s.Id === it.SeasonId : s.IndexNumber === season);

  if (it?.Id && keptFor !== it.Id) {
    keptFor = it.Id;
    kept = new Map();
  }
  if (it?.SeriesId && seasonsFor !== it.SeriesId) {
    seasonsFor = it.SeriesId;
    keptSeasons = null;
  }

  let shown = $state.raw(own);
  let eps = $state.raw(/** @type {Jf.BaseItemDto[] | null} */ (null));
  /** why there is no list: '' while it loads */
  let note = $state('');
  /** the seasons to switch between: null for a show with one, and until they are known */
  let seasons = $state.raw(/** @type {Jf.BaseItemDto[] | null} */ (null));
  const offer = (/** @type {Jf.BaseItemDto[]} */ got) => {
    ownTitle = got.find(isOwn)?.Name || own.title;
    seasons = got.length > 1 && got.some(isOwn) ? got : null;
  };
  const title = $derived(shown === own ? ownTitle : shown.title);
  let picking = $state(false);

  /** @param {typeof own} s */
  function list(s) {
    shown = s;
    note = '';
    eps = kept.get(s.key) || null;
    if (eps || !it?.SeriesId) return;
    const lists = kept;
    /** @type {Promise<Jf.QueryResult>} */ (api(
      '/Shows/' + it.SeriesId + '/Episodes' +
        qs({ UserId: cfg.userId, SeasonId: s.id, Season: s.id ? undefined : season, IsMissing: false, EnableImageTypes: 'Primary,Thumb' })
    )).then(
      (r) => {
        const got = (r && r.Items) || [];
        if (got.length) lists.set(s.key, got);
        if (shown !== s) return;
        if (got.length) eps = got;
        else note = s === own ? 'Couldn’t load the episodes' : 'No episodes yet';
      },
      () => {
        if (shown === s) note = 'Couldn’t load the episodes';
      }
    );
  }
  list(own);

  if (keptSeasons) offer(keptSeasons);
  else if (it?.SeriesId) {
    const sid = it.SeriesId;
    /** @type {Promise<Jf.QueryResult>} */ (api('/Shows/' + sid + '/Seasons' + qs({ UserId: cfg.userId, IsMissing: false })))
      .then((r) => {
        const got = (r && r.Items) || [];
        if (seasonsFor === sid) keptSeasons = got;
        offer(got);
      })
      .catch(() => {});   // without them the panel is the playing season's list
  }

  let seasonBtn = $state(/** @type {HTMLButtonElement | null} */ (null));
  // the rows are about to go: focus waits on the heading for the list that takes their place
  function toggleSeasons() {
    seasonBtn?.focus({ preventScroll: true });
    picking = !picking;
  }
  /** @param {Jf.BaseItemDto} s */
  function pickSeason(s) {
    seasonBtn?.focus({ preventScroll: true });
    picking = false;
    const to = isOwn(s) ? own : { key: /** @type {string} */ (s.Id), id: s.Id, title: s.Name || 'Season ' + s.IndexNumber };
    if (to.key !== shown.key) list(to);
  }

  let bodyEl = $state(/** @type {HTMLDivElement | null} */ (null));
  $effect(() => {
    if (!bodyEl || !(picking || eps)) return;
    const sel = /** @type {HTMLElement | null} */ (bodyEl.querySelector('[aria-current], [aria-checked="true"]'));
    if (sel) sel.scrollIntoView({ block: 'center' });
    else bodyEl.scrollTop = 0;
    // the list came after focus was put on the panel's head (Close or the season, all there
    // was): on to the row that is playing or ticked, else to the first
    const a = document.activeElement;
    const head = a && a.closest('.panel__head');
    if (head && head.parentElement === bodyEl.parentElement) /** @type {HTMLElement | null} */ (sel || bodyEl.querySelector('.option'))?.focus({ preventScroll: true });
  });
</script>

<div class="panel panel--narrow" role="dialog" aria-label="Episodes" data-component="EpisodePicker" in:panelIn|global out:panelOut|global>
  <div class="panel__head">
    <h2 class="panel__title">
      {#if seasons}
        <button class="wepanel__season" type="button" aria-expanded={picking} bind:this={seasonBtn} onclick={toggleSeasons}>{title}<Icon name="chevron-down" /></button>
      {:else}{title}{/if}
    </h2>
    <button class="closebtn" type="button" aria-label="Close" onclick={onclose}><Icon name="x" /></button>
  </div>
  <div class="panel__body" bind:this={bodyEl}>
    {#if picking && seasons}
      <div role="radiogroup" aria-label="Season">
        {#each seasons as s (s.Id)}
          {@const on = isOwn(s) ? shown === own : s.Id === shown.key}
          <button class="option {on ? 'option--selected' : ''}" type="button" role="radio" aria-checked={on} onclick={() => pickSeason(s)} data-component="SeasonOption">
            <Icon name="check" class="option__check {on ? '' : 'option__check--off'}" />
            <span class="option__main">
              <span class="option__title">{s.Name || 'Season ' + s.IndexNumber}</span>
              {#if isOwn(s)}<span class="option__sub">Now playing</span>{/if}
            </span>
          </button>
        {/each}
      </div>
    {:else if eps}
      {#each eps as ep (ep.Id)}
        {@const cur = ep.Id === P.item?.Id}
        <button class="option {cur ? 'option--selected' : ''}" type="button" aria-current={cur ? 'true' : undefined} onclick={() => onpick(ep)} data-component="EpisodeOption">
          <span class="option__main">
            <span class="option__title">{ep.IndexNumber != null ? ep.IndexNumber + ' · ' : ''}{ep.Name}</span>
            {#if cur}<span class="option__sub">Now playing</span>{:else if ep.UserData?.Played}<span class="option__sub">Watched</span>{/if}
          </span>
          <span class="option__time">{fmtRuntime(ep.RunTimeTicks)}</span>
        </button>
      {/each}
    {:else if note}
      <p class="wepanel__note" role="status">{note}</p>
    {:else}
      <p class="wepanel__note" role="status" aria-label="Loading"><span class="spinner"></span></p>
    {/if}
  </div>
</div>
