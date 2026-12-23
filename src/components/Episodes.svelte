<script>
  /* A show's episodes: the seasons as pills, the chosen season as one row of
   * stills, and under it the synopsis of the episode in focus — in a box that
   * keeps its height, so moving along the row moves nothing else. The show page,
   * a search result and a download each hand in their own cards (VR.EpCard).
   * `children`: what stands in the row's place while there is none (loading, an
   * error, a note). No `seasons`: there is only one and nothing to do to it, so
   * `sum` names it. `hint`: say what OK and a held OK do here. */
  import { untrack } from 'svelte';
  import Icon from './Icon.svelte';
  import { focusEl, jumpScroll } from '../lib/focus.js';

  /* `list`: which season the cards are of — a new one opens on `start` (the
   * episode that is next), the same one refreshed stays where it was scrolled. */
  /** @type {{ seasons: VR.EpSeason[], eps: VR.EpCard[], list?: string, start?: string, sum?: string, hint?: boolean, children?: import('svelte').Snippet }} */
  let { seasons, eps, list = '', start = '', sum = '', hint = false, children } = $props();

  const GUT = 80;   // --gut in base.css: the next episode stands at the margin, the one before it looks in
  let strip = $state(/** @type {HTMLDivElement | null} */ (null));
  let at = $state('');   // the episode last in focus
  const shown = $derived(eps.find((e) => e.key === at) || eps.find((e) => e.key === start) || eps[0] || null);

  /* Stills whose request failed (TVDB artwork is external and does go missing):
   * the placeholder, not an empty box. By URL. */
  /** @type {Record<string, boolean>} */
  let bad = $state({});

  /** @param {string} key @returns {Element | null | undefined} */
  const card = (key) => strip?.querySelector('[data-focus="' + key + '"]');

  $effect(() => {
    void list;
    const el = strip;
    if (!el) return;
    untrack(() => {
      if (el.contains(document.activeElement)) return;   // Back onto one of its cards got here first
      at = '';
      const c = card(start);
      jumpScroll(el, c ? el.scrollLeft + c.getBoundingClientRect().left - el.getBoundingClientRect().left - GUT : 0, 'x');
    });
  });

  /* ▼ from any season goes to the episode the synopsis is about, ▲ from any
   * episode to the season on screen: both rows scroll, so what happens to stand
   * above or below the focus means nothing. */
  /** @param {KeyboardEvent} e */
  function onKey(e) {
    const a = /** @type {Element | null} */ (e.target);
    const to =
      e.keyCode === 40 && a?.closest('.seasonrow') ? shown && card(shown.key)
      : e.keyCode === 38 && a?.closest('.strip') ? /** @type {Element} */ (e.currentTarget).querySelector('.pill.active')
      : null;
    if (!to) return;
    e.preventDefault();
    e.stopPropagation();
    focusEl(to);
  }

  /** @param {VR.EpCard} c "5. The Grim Barbarity" — a name that is only the number says it once */
  const heading = (c) => (c.num == null || /^Episode \d+$/.test(c.name) ? c.name : c.num + '. ' + c.name);
</script>

<!-- svelte-ignore a11y_no_static_element_interactions -->
<div class="episodes snap" onkeydown={onKey}>
  <div class="seasonbar">
    {#if seasons.length}<div class="seasonrow">
      {#each seasons as s (s.key)}
        <button
          class="pill focus"
          class:active={s.active}
          class:done={s.done}
          class:armed={!!s.armed}
          class:pend={s.pend}
          data-focus={s.key}
          data-hold={s.hold ? '' : undefined}
          onclick={s.pick}
          onblur={s.blur}
          onokhold={s.hold}
          >{#if s.armed}{s.armed}{:else}{#if s.done}<Icon name="checkthin" inline />{/if}{s.name}{/if}</button
        >
      {/each}
    </div>{/if}
    {#if sum}<div class="season-sum">{sum}</div>{/if}
  </div>

  {#if eps.length}
    <div class="strip" bind:this={strip}>
      {#each eps as c (c.key)}
        <button
          class="tile w ep focus"
          class:watched={c.watched}
          class:pend={!!c.dl}
          data-focus={c.key}
          data-hold={c.hold ? '' : undefined}
          onfocus={() => {
            at = c.key;
            c.enter?.();
          }}
          onblur={c.leave}
          onclick={c.open}
          onokhold={c.hold}
        >
          <div class="poster">
            {#if c.still && !bad[c.still]}
              <img loading="lazy" decoding="async" src={c.still} alt="" onerror={() => (bad[/** @type {string} */ (c.still)] = true)} />
            {:else}<div class="ph">{c.num == null ? '' : 'Episode ' + c.num}</div>{/if}
            {#if c.dl}
              <i class="dlmark {c.dl.state}"
                >{#if !c.plays}<Icon name={c.dl.state === 'warning' ? 'warn' : 'download'} />{/if}<b><i style="width:{c.dl.fill}%"></i></b></i
              >
            {:else if c.watched}<div class="watched-dot" role="img" aria-label="Watched"><Icon name="check" inline /></div>
            {:else if c.pct}<div class="progress"><i style="width:{c.pct}%"></i></div>{/if}
            {#if c.plays}<span class="playmark"><Icon name="play" /></span>{/if}
          </div>
          <div class="cap">
            <div class="t"><span class="ti">{heading(c)}</span></div>
            <div class="s">{c.sub}</div>
          </div>
        </button>
      {/each}
    </div>
    <div class="epinfo">
      {#if shown}
        <div class="ept">{heading(shown)}</div>
        {#if hint}<div class="rhint" aria-hidden="true"><b>OK</b> plays · <b>Hold OK</b> marks watched</div>{/if}
        <div class="overview">{shown.plot || 'No description yet.'}</div>
      {/if}
    </div>
  {:else}
    <div class="epnone">{@render children?.()}</div>
  {/if}
</div>
