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

  /* The next page's picture crosses straight over from this one's. It isn't
   * known at once, though: the page has to mount, a title to load, the picture
   * to decode — a few frames from the cache. The old one stays for those, and
   * leaves if they become more: another title's picture under this one's name
   * reads as a mistake. The same picture (Home's hero → its title page) just
   * stays. */
  const HOLD = 200;
  const CROSS = 420;
  /** this page is scrolled past its picture: it must not come back into sight
   * when the next page, at its top, turns the layer up again */
  let past = false;
  $effect(() => {
    const want = src;
    if (untrack(() => shown)?.src === want) return;
    let live = true;
    const late = setTimeout(() => {
      shown = null;
    }, past ? 0 : HOLD);
    if (want) {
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
    }
    return () => {
      live = false;
      clearTimeout(late);
    };
  });
  const comes = () => ({ duration: rm(CROSS) });
  /* under the one that comes in, and gone when that one covers it: two halves
   * of a cross-fade over black would dip */
  const goes = () => (shown ? { delay: rm(CROSS), duration: 0 } : { duration: rm(260) });
  const picGoes = () => (past ? { duration: 0 } : goes());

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
    if (!sc || !el) return;
    let last = -1;
    const write = () => {
      const o = Math.max(0, 1 - sc.scrollTop / (innerHeight * GONE));
      past = !o;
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
  {#each shown ? [shown] : [] as s (s)}
    <div class="wback__glow" in:fade={comes()} out:fade={goes()}><canvas {@attach (cv) => drawGlow(cv, s.img)}></canvas></div>
  {/each}
  <div class="wback__pics" bind:this={pics}>
    {#each shown ? [shown] : [] as s (s)}
      <div class="wback__pic" in:fade={comes()} out:fade={picGoes()}><img src={s.src} alt="" {@attach sharpen} /></div>
    {/each}
    <div class="wback__scrim" class:wback__scrim--on={!!shown}></div>
  </div>
  <div class="wback__grain" class:wback__grain--on={!!shown} style:background-image={grain}></div>
</div>
