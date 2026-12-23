<script>
  /* How far in a title is, as a bar and in words: "1h 16m left · ends 22:41"
   * (endsLine in clock.svelte.js). Above the buttons on Home and the title pages. */
  /** @type {{ pct?: number, text: string }} */
  let { pct = 0, text } = $props();
</script>

<div class="progline">
  {#if pct}<div class="progbar"><i style="width:{pct}%"></i></div>{/if}
  <div class="endsline">{text}</div>
</div>
