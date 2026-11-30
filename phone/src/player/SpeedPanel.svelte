<script>
  /* Playback speed (P.panel === 'speed'): the five speeds of src/lib/speed.js
   * as radio rows, the one playing ticked; a bottom sheet in portrait, the
   * narrow right panel in landscape (ChapterPanel's shell). A tap applies the
   * speed through `onpick` and closes. The speed itself is Player.svelte's
   * `rate`. */
  import Icon from '$p/components/Icon.svelte';
  import Sheet from '$p/components/Sheet.svelte';
  import { pickerIn, pickerOut, panelIn, panelOut } from './pickers.js';
  import { SPEEDS, speedName } from '$lib/speed.js';

  /** @type {{ portrait?: boolean, rate: number, onpick: (rate: number) => void, onclose?: (() => void) | null }} */
  let { portrait = false, rate, onpick, onclose } = $props();
</script>

{#snippet list()}
  <div role="radiogroup" aria-label="Playback speed">
    {#each SPEEDS as s (s)}
      <button class="option {s === rate ? 'option--selected' : ''}" type="button" role="radio" aria-checked={s === rate} onclick={() => onpick(s)} data-component="SpeedOption">
        <Icon name="check" class="option__check {s === rate ? '' : 'option__check--off'}" />
        <span class="option__main"><span class="option__title">{speedName(s)}</span></span>
      </button>
    {/each}
  </div>
{/snippet}

{#if portrait}
  <!-- a real sheet (PLY-07), see pickers.js -->
  <div class="vr-picker" data-component="SpeedPicker" in:pickerIn|global out:pickerOut|global>
    <!-- svelte-ignore a11y_click_events_have_key_events, a11y_no_static_element_interactions -->
    <div class="scrim vr-sheetscrim" onclick={onclose}></div>
    <div class="vr-sheethost">
      <Sheet class="vr-sheet" title="Playback speed" {onclose}>{@render list()}</Sheet>
    </div>
  </div>
{:else}
  <div class="panel panel--narrow" role="dialog" aria-label="Playback speed" data-component="SpeedPicker" in:panelIn|global out:panelOut|global>
    <div class="panel__head">
      <h2 class="panel__title">Playback speed</h2>
      <button class="closebtn" type="button" aria-label="Close" onclick={onclose}><Icon name="x" /></button>
    </div>
    <div class="panel__body">{@render list()}</div>
  </div>
{/if}
