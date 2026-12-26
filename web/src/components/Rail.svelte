<script>
  /* Web variant of phone/src/components/Rail.svelte (swapped in by
   * web/vite.config.js; same props). A mouse can't swipe: a paddle at each
   * edge of the track pages it by most of its width (smoothly), dimmed until
   * the pointer is over the track; none at the end it has reached. The track
   * still scrolls by trackpad / Shift+wheel, and ← / → step between its tiles
   * from the keyboard. The heading of a rail that shows the newest of a whole
   * section (Recently Added) is a link to that section. */
  import Icon from '$p/components/Icon.svelte';
  import { switchTab } from '$p/lib/router.svelte.js';

  /** @type {{ title?: string, sub?: string, head?: VR.Snip, label?: string, class?: string, track?: HTMLElement | null, children?: VR.Snip }} */
  let { title = '', sub = '', head, label = '', class: cls = '', track = $bindable(null), children } = $props();

  let atStart = $state(true);
  let atEnd = $state(true);
  /* until then a track resting at its start counts as there, whatever it reads */
  let heldUntil = 0;
  const HOLD_MS = 400;

  function measure() {
    const t = track;
    if (!t) return;
    atStart = t.scrollLeft <= 2 || performance.now() < heldUntil;
    atEnd = t.scrollLeft + t.clientWidth >= t.scrollWidth - 2;
  }

  /* re-measure on scroll, on resize, and when tiles come and go. A track
   * resting at its start stays there when a tile arrives before the first one
   * (Home: a title on its way leads Recently Added): scroll snapping would
   * follow the old first tile and push the new one out of view. The snap
   * moves the track for a few frames before it is back at 0 (163 px, then 7
   * to 0 over 200 ms, measured): the start is held meanwhile, or the left
   * paddle would show for that moment. */
  $effect(() => {
    const t = track;
    if (!t) return;
    measure();
    const ro = new ResizeObserver(measure);
    ro.observe(t);
    /** @type {ReturnType<typeof setTimeout> | undefined} */
    let held;
    const mo = new MutationObserver(() => {
      const rest = atStart;
      if (rest) {
        heldUntil = performance.now() + HOLD_MS;
        clearTimeout(held);
        held = setTimeout(measure, HOLD_MS);
      }
      requestAnimationFrame(() => {
        if (rest && t.scrollLeft) t.scrollLeft = 0;
        measure();
      });
    });
    mo.observe(t, { childList: true });
    t.addEventListener('scroll', measure, { passive: true });
    return () => {
      ro.disconnect();
      clearTimeout(held);
      mo.disconnect();
      t.removeEventListener('scroll', measure);
    };
  });

  const smooth = () => (matchMedia('(prefers-reduced-motion: reduce)').matches ? 'instant' : 'smooth');

  /** @param {-1 | 1} dir */
  function page(dir) {
    const t = track;
    if (!t) return;
    heldUntil = 0; // the user moves it: the paddles follow at once
    const step = Math.max(200, t.clientWidth * 0.85);
    t.scrollBy({ left: dir * step, behavior: smooth() });
  }

  /* Glide the track so `tile` sits inside the gutter (the track's
   * scroll-padding). Measured here, because Firefox's scrollIntoView({ inline:
   * 'nearest' }) left a tile that stuck out past the padding where it was —
   * and the browsers don't scroll a focused tile that is already partly
   * visible at all (Tab onto a half-cut tile left 67–90 px of it hidden). */
  /** @param {HTMLElement} tile */
  function reveal(tile) {
    const t = track;
    if (!t) return;
    const tr = t.getBoundingClientRect();
    const r = tile.getBoundingClientRect();
    const pad = parseFloat(getComputedStyle(t).scrollPaddingInlineStart) || 0;
    const dx = r.left < tr.left + pad ? r.left - tr.left - pad : r.right > tr.right - pad ? r.right - tr.right + pad : 0;
    if (Math.abs(dx) >= 1) t.scrollBy({ left: dx, behavior: smooth() });
  }

  /* A cell's own stop: the track's child itself when it takes focus (a cast
   * member's button), else the first focusable inside it (Home and Search wrap
   * a tile in a .home__cell). A nested control — the quick-add "+", the ⋯ —
   * comes after its tile in the cell and is never the cell's stop. */
  const STOP = 'a[href], button:not(:disabled), [tabindex]:not([tabindex="-1"])';
  /** @param {Element | undefined} cell @returns {HTMLElement | null} */
  const stopOf = (cell) =>
    /** @type {HTMLElement | null} */ (!cell ? null : cell.matches(STOP) ? cell : cell.querySelector(STOP));
  /** the target's cell when the target is that cell's stop @param {EventTarget | null} t */
  function cellOf(t) {
    const tr = track;
    if (!tr || !(t instanceof HTMLElement)) return -1;
    const cells = tr.children;
    for (let i = 0; i < cells.length; i++) if (cells[i].contains(t)) return stopOf(cells[i]) === t ? i : -1;
    return -1;
  }

  /* Keyboard: with a tile (or a cast member) focused, ← / → step to the
   * neighbouring cell (Tab still walks everything; ↑ / ↓ keep scrolling the
   * page). The track glides to it — a bare focus() would jump, and land it
   * flush against the edge instead of inside the gutter. */
  let stepping = false;
  /** @param {KeyboardEvent} e */
  function onKey(e) {
    if (e.key !== 'ArrowLeft' && e.key !== 'ArrowRight') return;
    if (e.defaultPrevented || e.altKey || e.ctrlKey || e.metaKey || e.shiftKey) return;
    const t = track;
    const i = cellOf(e.target);
    if (!t || i < 0) return;
    const to = stopOf(t.children[i + (e.key === 'ArrowLeft' ? -1 : 1)]);
    e.preventDefault();
    if (!to) return;
    stepping = true;
    to.focus({ preventScroll: true, focusVisible: true }); // a key moved it: the ring shows
    stepping = false;
    reveal(to);
  }

  /* Tab (or Shift+Tab) onto a cell: the same glide as ← / →. Keyboard focus
   * only — a click focuses the tile too, and the track mustn't move under the
   * pointer (a right-click opens the context menu on it). */
  /** @param {FocusEvent} e */
  function onFocusIn(e) {
    const tile = e.target instanceof HTMLElement ? e.target : null;
    if (stepping || !tile || cellOf(tile) < 0 || !tile.matches(':focus-visible')) return;
    // after the browser's own focus scroll (which only acts on a tile that
    // is wholly out of view)
    requestAnimationFrame(() => document.activeElement === tile && reveal(tile));
  }

  const name = $derived(label || (title && sub ? title + ' ' + sub : title));

  /** @type {Record<string, { tab: VR.TabName, href: string } | undefined>} */
  const MORE = { 'Recently Added Movies': { tab: 'movies', href: '/movies' }, 'Recently Added Shows': { tab: 'shows', href: '/shows' } };
  const more = $derived(MORE[name]);
  /** @param {MouseEvent} e a plain click stays in the page, as on the navigation's links */
  function openMore(e) {
    if (!more || e.button !== 0 || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return;
    e.preventDefault();
    switchTab(more.tab);
  }
  const leftName = $derived(name ? 'Scroll ' + name + ' left' : 'Scroll left');
  const rightName = $derived(name ? 'Scroll ' + name + ' right' : 'Scroll right');
</script>

<section class="rail wrail {cls}" aria-label={name || undefined}>
  {#if head || title}
    <div class="rail__head">
      {#if head}{@render head()}{:else}
        {#snippet text()}{title}{#if sub}<span class="rail__title-sub">{sub}</span>{/if}{/snippet}
        <h2 class="rail__title">
          {#if more}<a class="wrail__more" href={more.href} onclick={openMore}>{@render text()}<Icon name="chevron-right" size="sm" /></a>{:else}{@render text()}{/if}
        </h2>
      {/if}
    </div>
  {/if}
  <div class="wrail__wrap">
    <!-- tabindex -1: Firefox makes a scrolling track a Tab stop of its own (an
         empty one before the first tile); the tiles are the stops -->
    <div class="rail__track" bind:this={track} onkeydown={onKey} onfocusin={onFocusIn} role="presentation" tabindex="-1">{@render children?.()}</div>
    <!-- edge paddles, the mouse's way to page the track: out of the Tab order
         (← / → and Tab reach every tile), named after the rail for a screen
         reader and, through tiletips.js, in a tooltip -->
    <button type="button" class="wrail__edge wrail__edge--l" tabindex="-1" aria-label={leftName} hidden={atStart} onclick={() => page(-1)}><Icon name="chevron-left" /></button>
    <button type="button" class="wrail__edge wrail__edge--r" tabindex="-1" aria-label={rightName} hidden={atEnd} onclick={() => page(1)}><Icon name="chevron-right" /></button>
  </div>
</section>
