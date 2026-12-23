<script>
  /* A title as its page's heading: the title's own logo where Jellyfin has one,
   * else its name in the serif (the TV's TitleArt.svelte, as an <h1> that CSS
   * sizes: "Title logos" in components.css). The name stays in the heading
   * under a logo: VoiceOver, the back label and the web's ⋯ read it there.
   *
   * Until a logo that isn't loaded yet answers, the heading keeps its place
   * and stays empty for WAIT ms, so a page doesn't open on the name and swap
   * it for the logo a moment later; that logo then fades in. */
  import { untrack } from 'svelte';
  import { logoUrl, logoNow, loadLogo } from '$lib/logo.js';

  /** @type {{ item?: VR.LogoSource | null, text: string, class?: string }} item null: the name, always */
  let { item = null, text, class: cls = '' } = $props();

  const WAIT = 600;
  const url = $derived(logoUrl(item));
  let logo = $state.raw(/** @type {VR.TitleLogo | null} */ (null));
  let waiting = $state(false);
  let late = $state(false);

  $effect.pre(() => {
    const u = url;
    return untrack(() => {
      const now = u ? logoNow(u) : null;
      logo = now || null;
      waiting = late = !!u && now === undefined;
      if (!waiting) return;
      let live = true;
      const t = setTimeout(() => (waiting = false), WAIT);
      loadLogo(u).then((l) => {
        if (!live) return;
        logo = l;
        waiting = false;
      });
      return () => {
        live = false;
        clearTimeout(t);
      };
    });
  });

  const ratio = $derived(logo ? logo.w / logo.h : 1);
  /* logo.js's "inset(t% r% b% l%)" trims a transparent margin. Neither Safari
   * nor Firefox has object-view-box, so the picture is laid out that much
   * larger than its box, which cuts the margin off. */
  const place = $derived.by(() => {
    const [t, r, b, l] = (logo?.view?.match(/[\d.]+/g) || [0, 0, 0, 0]).map((n) => Number(n) / 100);
    const w = 1 - l - r, h = 1 - t - b;
    const pct = (/** @type {number} */ n) => +(n * 100).toFixed(2) + '%';
    return { left: pct(-l / w), top: pct(-t / h), width: pct(1 / w), height: pct(1 / h) };
  });
</script>

<!-- no white space inside: the heading's text is the name -->
<h1 class="titleart {cls}" class:titleart--art={!!url} class:titleart--logo={!!logo} class:titleart--wait={waiting} style:--r={ratio} style:--k={Math.sqrt(ratio)}
  >{#if logo}<span class="titleart__box" class:titleart__box--late={late}><img
      src={logo.src}
      crossorigin="anonymous"
      alt=""
      style:left={place.left}
      style:top={place.top}
      style:width={place.width}
      style:height={place.height}
      style:filter={logo.lift > 1 ? `brightness(${logo.lift})` : null}
    /></span>{/if}<span class="titleart__text">{text}</span></h1
>
