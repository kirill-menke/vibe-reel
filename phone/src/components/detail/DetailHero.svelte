<script module>
  /* pictures shown before in this session: drawn again without the detour over a
   * detached decode, so a page that replaces its skeleton doesn't blink */
  /** @type {Set<string>} */
  const seen = new Set();
</script>

<script>
  /* DetailHero — the top of a title page, one of three:
   *
   *   .detail__hero--tall   the title's key art (lib/keyart.svelte.js), 2:3 across
   *                         the whole width: the shape of the poster that was
   *                         tapped, so the zoom (lib/zoom.js) grows one into the
   *                         other. Until somebody knows which picture that is, the
   *                         same space in the poster's colours
   *   .detail__hero         a wide picture (`src`): an episode's still, a title
   *                         without key art, every title on a phone held sideways
   *   .detail__poster       a title that isn't in the library has no picture of its
   *                         own there: its poster, as a card
   *
   *   src       the wide picture's URL (null → tonal placeholder)
   *   item      whose key art to show (null: an episode has its still)
   *   id        the same before the item is there (DetailSkeleton)
   *   poster    the poster's URL → the card; `title` letters it when it is missing
   *   p         0–1: how much of the title is here. The poster fills up with it,
   *             from the bottom; null: nothing is on its way
   *   skeleton  loading state (static block instead of the image)
   *   late      the page itself replaced a skeleton that was up a while: its
   *             picture dissolves in even when it lands at once
   *   height    bindable: the block's rendered height (NavBar solidify point)
   *
   * All of them light the page under them in the picture's colour (use:lit).
   *
   * Scroll (DET-01): pulling the page down past its top (iOS rubber band)
   * stretches the picture and scrim upward from their bottom edge, so no
   * black band opens above it; scrolling up drifts the picture at 0.3×
   * (parallax — not under Reduce Motion, and not while the tile → page zoom's
   * overlay stands in for the hero). One transform write per scroll event,
   * no layout reads besides scrollTop.
   *
   * Late image (DET-03): a picture that arrives more than 150 ms after the
   * hero went up dissolves in (opacity on the <img>; the transform stays on
   * the .art) — never under `.zoom-hide`, where the zoom swaps its overlay out
   * expecting the real hero fully opaque.
   *
   * The web has its own (web/src/components/DetailHero.svelte). */
  import { untrack } from 'svelte';
  import Art from '../Art.svelte';
  import Skeleton from '../Skeleton.svelte';
  import { DUR } from '../../lib/safe.js';
  import { artId, keyArt, askKeyArt, noKeyArt, heroSize, upright } from '../../lib/keyart.svelte.js';
  import { lit, lightOf, lightOfHash } from '../../lib/artlight.js';
  import { posterThumb } from '$lib/medialib.js';
  /** @type {{ src?: string | null, item?: Jf.BaseItemDto | null, id?: string | null, poster?: string | null, title?: string, p?: number | null, skeleton?: boolean, pending?: boolean, late?: boolean, height?: number }} */
  let { src = null, item = null, id = null, poster = undefined, title = '', p = null, skeleton = false, pending = false, late = false, height = $bindable(0) } = $props();

  const card = $derived(poster !== undefined);
  const whose = $derived(card ? null : id || artId(item));
  untrack(() => whose && askKeyArt(whose));
  /* null: key art isn't what this page shows; undefined: nobody knows yet */
  const key = $derived(whose && upright() ? keyArt(whose) : null);
  /* a title that had none when the page opened keeps the backdrop while it is
   * up, whatever a second question finds */
  const none = untrack(() => key?.url === null);
  const tall = $derived(!none && key !== null && key?.url !== null);
  $effect(() => {
    const w = whose;
    if (w && upright()) untrack(() => askKeyArt(w)); // turned upright, or the item came
  });

  const pic = $derived(tall ? (key?.url ? heroSize(key.url) : null) : src);
  $effect(() => {
    if (pic) return () => void seen.add(pic);
  });

  /* ------------------------------------------------------------ light ---- */
  const hash = $derived(item?.ImageBlurHashes?.Primary?.[item.ImageTags?.Primary || ''] || null);
  let read = $state(/** @type {string | null} */ (null));
  const small = $derived(card ? posterThumb(poster) : null);
  $effect(() => {
    let live = true;
    lightOf(small).then((c) => live && (read = c));
    return () => (live = false);
  });
  const light = $derived(card ? read : key?.tint || lightOfHash(hash));

  /* the poster in full, over the tile's own rendition, which is here already */
  const big = $derived(poster ? poster.replace(/(\/t\/p\/)[^/]+\//, '$1w780/').replace(/_UX\d+_/, '_UX780_') : null);

  /* ----------------------------------------------------------- scroll ---- */
  const PARALLAX = 0.3;

  /** @param {HTMLElement} node @param {boolean} lateOn */
  function heroScroll(node, lateOn) {
    const sc = node.closest('.screen');
    if (!sc) return;
    const route = node.closest('.route');
    const born = performance.now();
    const rmq = matchMedia('(prefers-reduced-motion: reduce)');
    let H = node.offsetHeight || 440;
    /** @type {HTMLElement | null} */
    let art = null;
    /** @type {HTMLElement | null} */
    let scrim = null;
    let resting = true; // transforms cleared
    const parts = () => {
      if (!art || !art.isConnected) art = /** @type {HTMLElement | null} */ (node.querySelector(':scope > .art, :scope > .skel'));
      if (!scrim || !scrim.isConnected) scrim = /** @type {HTMLElement | null} */ (node.querySelector(':scope > .detail__scrim'));
    };
    function write() {
      const y = /** @type {Element} */ (sc).scrollTop;
      if (y >= H) {
        if (resting) return;
        resting = true;
        parts();
        if (art) art.style.transform = '';
        if (scrim) scrim.style.transform = '';
        return;
      }
      parts();
      if (y < 0) {
        const t = `scale(${(H - y) / H})`;
        if (art) art.style.transform = t;
        if (scrim) scrim.style.transform = t;
        resting = false;
      } else {
        const drift = y > 0 && !rmq.matches && !route?.classList.contains('zoom-hide');
        if (art) art.style.transform = drift ? `translate3d(0, ${Math.round(y * PARALLAX * 10) / 10}px, 0)` : '';
        if (scrim) scrim.style.transform = '';
        resting = !drift;
      }
    }
    sc.addEventListener('scroll', write, { passive: true });
    const ro = new ResizeObserver(() => {
      H = node.offsetHeight || H;
    });
    ro.observe(node);

    /* DET-03: fade a picture in that lands late. A MutationObserver runs
     * before the frame that would paint the new src, so the image never
     * flashes at full opacity first. */
    const mo = new MutationObserver((recs) => {
      for (const r of recs) {
        const img = r.target;
        if (!(img instanceof HTMLImageElement) || !img.getAttribute('src')) continue;
        if ((!lateOn && performance.now() - born < 150) || route?.classList.contains('zoom-hide')) continue;
        img.animate([{ opacity: 0 }, { opacity: 1 }], { duration: DUR.img, easing: 'linear' });
      }
    });
    mo.observe(node, { subtree: true, attributes: true, attributeFilter: ['src'] });
    return {
      destroy() {
        sc.removeEventListener('scroll', write);
        ro.disconnect();
        mo.disconnect();
      }
    };
  }
</script>

<div class="detail__light" class:detail__light--card={card} class:detail__light--tall={tall && !card} aria-hidden="true" use:lit={light}></div>
{#if card}
  <!-- + 128: solidPoint() takes off what a picture's text overlaps, and nothing overlaps the card -->
  <header class="detail__stand" bind:clientHeight={null, (h) => (height = (h ?? 0) + 128)}>
    <div class="detail__poster">
      <Art src={small} eager label={title} />
      {#if big && big !== small}<Art src={big} fill />{/if}
      {#if p != null}<span class="detail__fill" style="--p: {p}" aria-hidden="true"></span>{/if}
    </div>
  </header>
{:else}
  <header
    class="detail__hero {tall ? 'detail__hero--tall' : ''} {!src && !tall && !skeleton && !pending ? 'detail__hero--empty' : ''}"
    bind:clientHeight={height}
    onerrorcapture={() => tall && whose && setTimeout(noKeyArt, 0, whose) /* once Art has noted which src failed */}
    use:heroScroll={late}
  >
    {#if skeleton && !pic}<Skeleton kind="hero" />{:else}<Art src={pic} eager decode={!pic || !seen.has(pic)} />{/if}
    <div class="detail__scrim"></div>
  </header>
{/if}
