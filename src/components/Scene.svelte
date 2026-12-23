<script>
  /* The picture behind a screen that has nothing else to show (a server that
   * doesn't answer, an empty library, sign-in), dimmed under the text (.scene in
   * base.css). Decoded before it is painted, like every
   * full-screen image (decoded.js). */
  import { decoded } from '../lib/decoded.js';

  /* 'cinema' (rows of seats before a dark screen) or 'reel' (a film reel: sign-in) */
  /** @type {{ art?: 'cinema' | 'reel' }} */
  let { art = 'cinema' } = $props();
</script>

<!-- svelte-ignore state_referenced_locally — a screen has one picture for as long as it is mounted -->
<div class="scene"><img use:decoded={'./bg-' + art + '.webp'} alt="" /></div>
