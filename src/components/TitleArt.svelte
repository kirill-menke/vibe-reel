<script>
  /* A hero's title: the title's own logo where Jellyfin has one, else its name.
   * The name stays in the DOM under a logo (screen readers, tests). Until a logo
   * that isn't loaded yet answers, the line stays empty for WAIT ms, so a page
   * doesn't open on the text and swap it for the logo a moment later. */
  import { untrack } from 'svelte';
  import { logoUrl, logoNow, loadLogo } from '../lib/logo.js';

  /** @type {{ item?: VR.LogoSource | null, text: string }} */
  let { item = null, text } = $props();

  const WAIT = 600;
  const url = $derived(logoUrl(item));
  let logo = $state.raw(/** @type {VR.TitleLogo | null} */ (null));
  let waiting = $state(false);

  $effect.pre(() => {
    const u = url;
    return untrack(() => {
      const now = u ? logoNow(u) : null;
      logo = now || null;
      waiting = !!u && now === undefined;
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
</script>

<!-- no white space inside: .title's text is the name -->
<div class="title" class:logo={!!logo} class:waiting class:long={text.length > 26}
  >{#if logo}<img
      src={logo.src}
      crossorigin="anonymous"
      alt=""
      style:--w="{logo.w}px"
      style:--h="{logo.h}px"
      style:object-view-box={logo.view}
      style:filter={logo.lift > 1 ? `brightness(${logo.lift})` : null}
    />{/if}<span class="tt">{text}</span></div
>
