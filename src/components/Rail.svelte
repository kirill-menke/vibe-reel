<script>
  import Tile from './Tile.svelte';

  /** @type {{ title: string, items: Jf.BaseItemDto[], kind?: VR.TileKind, onplay?: ((item: Jf.BaseItemDto) => void) | null, onhold?: VR.TileHold | null }} */
  let { title, items, kind = 'added', onplay = null, onhold = null } = $props();
</script>

<div class="rail">
  <!-- what the remote does here, only while the rail has the focus (tiles.css): OK
       plays on some rails and opens on others, and a held OK is invisible otherwise -->
  <div class="railhead">
    <h2>{title}</h2>
    {#if onhold}<span class="rhint" aria-hidden="true"><b>OK</b> {onplay ? 'plays' : 'opens'} · <b>Hold OK</b> for options</span>{/if}
  </div>
  <div class="strip">
    {#each items as item (item.Id)}
      <Tile {item} {kind} {onplay} {onhold} />
    {/each}
  </div>
</div>
