<script>
  /* The artwork behind the page (lib/backdrop.svelte.js): one layer under every
   * route, as wide as the window, so the picture runs under the scrollbar and
   * one page's artwork dissolves into the next one's.
   *
   *   glow   the picture's colours, a tiny canvas stretched over the window:
   *          the page is lit by them all the way down
   *   pic    the picture, fading into the glow at its foot. It goes as the
   *          page scrolls (opacity only, one write per scroll event), and what
   *          is under the first screen stands on the glow alone
   *   scrim  dark at the left and the foot, where the text stands
   *   grain  keeps the dark gradients from banding
   *
   * scroller: the shown page's scroller (App). */
  import { untrack } from 'svelte';
  import { fade } from 'svelte/transition';
  import { top } from '$p/lib/router.svelte.js';
  import { rm } from '$p/lib/safe.js';
  import { ART, drawGlow, grainImage, sharper } from '../lib/backdrop.svelte.js';

  /** @type {{ scroller?: HTMLElement | null }} */
  let { scroller = null } = $props();

  const src = $derived(ART.byKey[top().key]?.src ?? null);

  /** @typedef {{ src: string, img: HTMLImageElement }} Pic */
  let shown = $state.raw(/** @type {Pic | null} */ (null));
  /* the previous page's picture leaves at once, unless the next one is here
   * within a few frames (a cached one): then they cross */
  const HOLD = 120;
  $effect(() => {
    const want = src;
    if (untrack(() => shown)?.src === want) return;
    if (!want) {
      shown = null;
      return;
    }
    let live = true;
    const late = setTimeout(() => {
      shown = null;
    }, HOLD);
    const img = new Image();
    img.fetchPriority = 'high';
    img.src = want;
    img.decode().then(
      () => {
        if (!live) return;
        clearTimeout(late);
        shown = { src: want, img };
      },
      () => {} // a broken picture: the page stands on black
    );
    return () => {
      live = false;
      clearTimeout(late);
    };
  });

  /* the larger file of a lookup page's picture, once it has decoded */
  /** @param {HTMLImageElement} el */
  function sharpen(el) {
    const big = sharper(el.src);
    if (!big) return;
    const pre = new Image();
    pre.src = big;
    pre.decode().then(() => el.isConnected && (el.src = big), () => {});
  }

  let pics = $state(/** @type {HTMLDivElement | null} */ (null));
  /** over this share of the window's height the picture is gone */
  const GONE = 0.62;
  $effect(() => {
    const sc = scroller, el = pics;
    if (!sc || !el || !src) return;
    let last = -1;
    const write = () => {
      const o = Math.max(0, 1 - sc.scrollTop / (innerHeight * GONE));
      if (o === last) return;
      last = o;
      el.style.opacity = o.toFixed(3);
      el.style.visibility = o ? '' : 'hidden';
    };
    write();
    sc.addEventListener('scroll', write, { passive: true });
    return () => sc.removeEventListener('scroll', write);
  });

  const grain = grainImage();
</script>

<div class="wback" aria-hidden="true">
  {#key shown}
    {#if shown}
      {@const s = shown}
      <canvas class="wback__glow" in:fade={{ duration: rm(500) }} out:fade={{ duration: rm(300) }} {@attach (cv) => drawGlow(cv, s.img)}></canvas>
    {/if}
  {/key}
  <div class="wback__pics" bind:this={pics}>
    {#key shown}
      {#if shown}
        <div class="wback__pic" in:fade={{ duration: rm(500) }} out:fade={{ duration: rm(300) }}>
          <img src={shown.src} alt="" {@attach sharpen} />
        </div>
      {/if}
    {/key}
  </div>
  <div class="wback__scrim" class:wback__scrim--on={!!shown}></div>
  <div class="wback__grain" class:wback__grain--on={!!shown} style:background-image={grain}></div>
</div>
