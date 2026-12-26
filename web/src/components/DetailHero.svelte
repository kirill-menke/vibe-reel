<script>
  /* Web variant of phone/src/components/detail/DetailHero.svelte (swapped in by
   * web/vite.config.js; same props). It draws nothing: it keeps the first
   * screen's height (styles/pages.css stands the text at its foot) and
   * publishes the page's picture, which Backdrop.svelte draws behind the
   * whole window.
   *   src       backdrop URL (null: none)
   *   skeleton  the item is loading · pending  the URL isn't known yet: both
   *             keep the full height instead of closing up as for "no artwork"
   *   height    bindable: what detail.js's solidPoint() turns into the scroll
   *             offset at which the page's title joins the navigation's trail */
  import { artOwner, dropArt, routeKey, setArt } from '../lib/backdrop.svelte.js';
  import { solidPoint } from '$p/components/detail/detail.js';

  /** @type {{ src?: string | null, skeleton?: boolean, pending?: boolean, late?: boolean, height?: number }} */
  let { src = null, skeleton = false, pending = false, height = $bindable(0) } = $props();

  const owner = artOwner();
  let el = $state(/** @type {HTMLElement | null} */ (null));
  const key = $derived(routeKey(el));

  $effect(() => {
    if (key) setArt(key, { src: skeleton ? null : src, owner });
  });
  $effect(() => {
    const k = key;
    if (k) return () => dropArt(k, owner);
  });

  /* the title joins the trail once the heading has gone under the navigation:
   * solidPoint() takes a hero's height and gives back an offset a fixed number
   * of pixels less, so hand it the heading's foot plus that number */
  $effect(() => {
    const body = /** @type {HTMLElement | null | undefined} */ (el?.nextElementSibling);
    const h1 = /** @type {HTMLElement | null | undefined} */ (body?.querySelector('h1'));
    const sc = el?.closest('.screen');
    if (!el || !body || !h1 || !sc) return;
    const BIG = 10000;
    const measure = () => {
      if (!h1.offsetParent) return; // a hidden route has no boxes
      const foot = h1.getBoundingClientRect().bottom - sc.getBoundingClientRect().top + sc.scrollTop;
      const nav = parseFloat(getComputedStyle(sc).getPropertyValue('--wnav-h')) || 64;
      height = Math.round(foot - nav + (BIG - solidPoint(BIG)));
    };
    const ro = new ResizeObserver(measure);
    ro.observe(body);
    ro.observe(el);
    return () => ro.disconnect();
  });
</script>

<header class="detail__hero {!src && !skeleton && !pending ? 'detail__hero--empty' : ''}" bind:this={el}></header>
