<script lang="ts">
  import { ABILITIES, type AbilityId, type Ruleset } from '../rules/rules';
  import PageRef from './PageRef.svelte';

  // The chosen rules' origins: abilities, classes, features, and their kinds (beastfolk, troll elements).
  let { rules }: { rules: Ruleset } = $props();
  let open = $state<string | null>(null);
  const short = (ids: AbilityId[] = []) => ids.map((a) => ABILITIES.find((x) => x.id === a)?.short ?? a).join(', ');
</script>

<details class="section">
  <summary><h2>Origins</h2></summary>
  {#each rules.origins as o (o.id)}
    <div class="card org">
      <div class="row top">
        <button class="head grow" onclick={() => (open = open === o.id ? null : o.id)} aria-expanded={open === o.id}>
          <strong class="grow">{o.name}</strong>
          <span class="small muted">{o.classes.map((c) => rules.getClass(c).name).join(', ')}</span>
        </button>
        <span class="small muted"><PageRef page={o.page} /></span>
      </div>
      {#if open === o.id}
        <p class="small">
          {#if o.enhanced.length}<span class="muted">Enhanced:</span> {short(o.enhanced)}. {/if}
          {#if o.deficient.length}<span class="muted">Deficient:</span> {short(o.deficient)}. {/if}
          {#if o.enhancedBy === 'subtype'}<span class="muted">Enhanced by kind.</span> {/if}
          {#if o.height}<span class="muted">Height:</span> {o.height}. {/if}
          {#if o.weight}<span class="muted">Weight:</span> {o.weight}.{/if}
        </p>
        {#if o.features?.length}
          <ul class="list">
            {#each o.features as f}<li><strong>{f.name}</strong><div class="small">{f.summary}</div></li>{/each}
          </ul>
        {/if}
        {#if o.note}<p class="small muted">{o.note}</p>{/if}
        {#if o.subtypes?.length}
          <h3 class="small">Kinds</h3>
          <ul class="list">
            {#each o.subtypes as s (s.id)}
              <li>
                <strong>{s.name}</strong>{#if s.form} <span class="small muted">({s.form})</span>{/if}
                {#if s.enhanced?.length}<span class="small muted">{short(s.enhanced)} enhanced</span>{/if}
                <span class="small muted"><PageRef page={s.page} /></span>
                {#if s.summary}<div class="small">{s.summary}</div>{/if}
              </li>
            {/each}
          </ul>
        {/if}
      {/if}
    </div>
  {/each}
</details>

<style>
  .org { margin-top: 0.5rem; padding: 0.6rem; }
  .top { flex-wrap: nowrap; align-items: center; gap: 0.5rem; }
  .head { width: 100%; display: flex; align-items: center; gap: 0.5rem; border: 0; background: transparent; padding: 0; text-align: left; min-height: 0; }
  .list { list-style: none; padding: 0; margin: 0.5rem 0 0; }
  .list li { margin: 0.4rem 0; }
  h3 { margin: 0.6rem 0 0; }
  p { margin: 0.4rem 0 0; }
</style>
