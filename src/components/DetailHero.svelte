<script>
  /* The top of every title page (a film, an episode, a show, a search result, a
   * download): its artwork across the whole screen, its logo or name, the facts
   * line, the synopsis, and what you can do with it (`children`). The page's
   * sections follow over the artwork's lower edge (.hero.detail in detail.css). */
  import { decoded } from '../lib/decoded.js';
  import { focusEl } from '../lib/focus.js';
  import TitleArt from './TitleArt.svelte';

  /** @type {{ kind: 'movie' | 'series', bg: string | null, title: string, item?: Jf.BaseItemDto | null, tagline?: string,
   *   epline?: string, overview?: string | null, meta: import('svelte').Snippet, children: import('svelte').Snippet }} */
  let { kind, bg, title, item = null, tagline = '', epline = '', overview = '', meta, children } = $props();

  /* ▼ from the buttons goes to the season on screen; which pill happens to stand
   * below them means nothing. Without seasons the move is geometry's. */
  /** @param {KeyboardEvent} e */
  function onKey(e) {
    if (e.keyCode !== 40) return;
    const pill = /** @type {Element} */ (e.currentTarget).closest('.page')?.querySelector('.seasonrow .pill.active');
    if (!pill) return;
    e.preventDefault();
    e.stopPropagation();
    focusEl(pill);
  }
</script>

<!-- svelte-ignore a11y_no_static_element_interactions -->
<div class="hero detail {kind}" onkeydown={onKey}>
  <div class="backdrop">{#if bg}<img use:decoded={bg} alt="" />{/if}</div>
  <div class="scrim"></div>
  <div class="info">
    <TitleArt {item} text={title} />
    {#if tagline}<div class="tagline">{tagline}</div>{/if}
    {@render meta()}
    {#if epline}<div class="epline">{epline}</div>{/if}
    {#if overview}<div class="overview">{overview}</div>{/if}
    {@render children()}
  </div>
</div>
