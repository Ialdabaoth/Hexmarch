<script lang="ts">
  import type { Ruleset } from '../rules/rules';
  import { loreFor } from '../rules/lore';
  import PageRef from './PageRef.svelte';

  // The ruleset's lore as headings and book pages, nested foldouts: chapters, sections, topics.
  let { rules }: { rules: Ruleset } = $props();
  let lore = $derived(loreFor(rules.id));
</script>

{#if lore}
  <details class="section">
    <summary><h2>Lore</h2></summary>
    {#if lore.source}<p class="small muted">{lore.source}</p>{/if}
    {#each lore.chapters ?? [] as c}
      <details class="card chap">
        <summary><strong>{c.name}</strong> <span class="small muted"><PageRef page={c.page} /></span></summary>
        {#each c.sections ?? [] as s}
          {#if s.topics?.length}
            <details class="sec">
              <summary>{s.name} <span class="small muted"><PageRef page={s.page} /></span></summary>
              <ul class="list">
                {#each s.topics as t}<li class="small">{t.name} <span class="muted"><PageRef page={t.page} /></span></li>{/each}
              </ul>
            </details>
          {:else}
            <div class="sec small">{s.name} <span class="muted"><PageRef page={s.page} /></span></div>
          {/if}
        {/each}
      </details>
    {/each}
  </details>
{/if}

<style>
  .chap { margin-top: 0.5rem; padding: 0.6rem; }
  .sec { margin: 0.4rem 0 0 0.8rem; }
  .list { list-style: none; padding: 0; margin: 0.3rem 0 0 0.8rem; }
  .list li { margin: 0.2rem 0; }
  p { margin: 0.4rem 0 0; }
</style>
