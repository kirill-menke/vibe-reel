<script module>
  /* The list of the episode that is playing, kept while it plays: opening the
   * panel again shows it at once. Another episode asks again — leaving one
   * can mark it watched. */
  let keptFor = '';
  /** @type {Jf.BaseItemDto[]} */
  let kept = [];
</script>

<script>
  /* Episodes (P.panel === 'episodes', web only): the playing episode's season
   * as a popover over the right end of the bar, in ChapterPanel's shell. One
   * row per episode that has a file (IsMissing=false, so every row plays):
   * number, title and runtime, "Now playing" on the current one, "Watched" on
   * those seen. Text only — stills and synopses of episodes not yet watched
   * spoil. A click hands the row's item to `onpick`. */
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
  const title = season == null ? 'Episodes' : season === 0 ? 'Specials' : 'Season ' + season;

  const had = it && keptFor === it.Id ? kept : null;
  let eps = $state(/** @type {Jf.BaseItemDto[] | null} */ (had));
  let failed = $state(false);
  if (!had && it?.SeriesId && it.Id) {
    const id = it.Id;
    /** @type {Promise<Jf.QueryResult>} */ (api(
      '/Shows/' + it.SeriesId + '/Episodes' +
        qs({ UserId: cfg.userId, SeasonId: it.SeasonId, Season: it.SeasonId ? undefined : season, IsMissing: false, EnableImageTypes: 'Primary,Thumb' })
    ))
      .then((r) => {
        const list = (r && r.Items) || [];
        if (!list.length) throw new Error('no episodes');
        kept = list;
        keptFor = id;
        eps = list;
      })
      .catch(() => (failed = true));
  }

  let bodyEl = $state(/** @type {HTMLDivElement | null} */ (null));
  $effect(() => {
    if (!eps || !bodyEl) return;
    const cur = /** @type {HTMLElement | null} */ (bodyEl.querySelector('[aria-current]'));
    if (!cur) return;
    cur.scrollIntoView({ block: 'center' });
    // the list came after the panel took focus (on Close, all there was): on to the playing row
    const a = document.activeElement;
    if (a && a.classList.contains('closebtn') && a.closest('.panel') === bodyEl.parentElement) cur.focus({ preventScroll: true });
  });
</script>

<div class="panel panel--narrow" role="dialog" aria-label="Episodes" data-component="EpisodePicker" in:panelIn|global out:panelOut|global>
  <div class="panel__head">
    <h2 class="panel__title">{title}</h2>
    <button class="closebtn" type="button" aria-label="Close" onclick={onclose}><Icon name="x" /></button>
  </div>
  <div class="panel__body" bind:this={bodyEl}>
    {#if eps}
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
    {:else if failed}
      <p class="wepanel__note" role="status">Couldn’t load the episodes</p>
    {:else}
      <p class="wepanel__note" role="status" aria-label="Loading"><span class="spinner"></span></p>
    {/if}
  </div>
</div>
