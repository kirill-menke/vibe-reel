<script>
  /* The Cast rail of a movie, episode or show page. OK opens the actor's titles
   * in this library (Person.svelte); Back returns here, on that actor. */
  import { personImg } from '../lib/api.js';
  import { openPerson } from '../lib/nav.svelte.js';
  import { initials } from '../lib/words.js';

  /** @type {{ people: Jf.BaseItemPerson[] | null | undefined }} */
  let { people } = $props();

  const cast = $derived((people || []).filter((p) => p.Type === 'Actor').slice(0, 12));
</script>

{#if cast.length}
  <div class="rail">
    <div class="railhead"><h2>Cast</h2></div>
    <div class="strip">
      <!-- an actor can be listed twice (two roles), so the key needs the position -->
      {#each cast as p, i (p.Id + '-' + i)}
        <button class="cast focus" data-focus="cast-{p.Id}-{i}" onclick={() => openPerson(p.Id, p.Name)}>
          <div class="head">
            {#if personImg(p)}<img loading="lazy" decoding="async" src={personImg(p)} alt="" />{:else}{initials(p.Name)}{/if}
          </div>
          <div class="n">{p.Name}</div>
          <div class="r">{p.Role || ''}</div>
        </button>
      {/each}
    </div>
  </div>
{/if}
