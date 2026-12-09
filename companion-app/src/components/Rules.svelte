<script lang="ts">
  import { app } from '../lib/app.svelte';
  import { settingsRules } from '../rules/rules';
  import { optionsOn } from '../rules/rule-options';
  import Classes from './Classes.svelte';
  import Origins from './Origins.svelte';
  import Bestiary from './Bestiary.svelte';
  import Panoply from './Panoply.svelte';
  import Lore from './Lore.svelte';

  // What the game is made of: classes, origins, monsters, gear and magic, and the procedures
  // the Campaign tab runs, for the rules chosen in Settings. The ruleset's "compendium" list picks the foldouts and their order.
  // Read again when the campaign changes, since its optional rules rebuild the ruleset.
  let rules = $derived((app.campaignModuleIds, settingsRules(app.settings.rules)));
  let options = $derived((app.campaignModuleIds, optionsOn(rules.id)));
</script>

<h1>Rules</h1>

<p class="small muted" style="margin-top:-0.5rem">
  {rules.name} ·
  {#if options.length}
    <span title="Optional rules this campaign turns on in Scribe">With {options.map((o) => o.title).join(', ')}</span> ·
  {/if}
  <button class="link" onclick={() => (app.view = { name: 'settings' })}>Change rules</button>
</p>

{#each rules.compendium as section (section)}
  {#if section === 'classes'}<Classes {rules} />
  {:else if section === 'origins'}<Origins {rules} />
  {:else if section === 'bestiary'}<Bestiary {rules} />
  {:else if section === 'panoply'}<Panoply {rules} />
  {:else if section === 'procedures'}
    <details class="section">
      <summary><h2>Procedures</h2></summary>
      <p class="small muted">
        Procedures are the referee's step-by-step routines: who rolls, what they roll, and what happens next, with d6 and d20
        tables that can call one another. Defined here, run from the Campaign tab. None defined yet.
      </p>
    </details>
  {:else if section === 'lore'}<Lore {rules} />
  {/if}
{/each}

<style>
  .link { background: none; border: 0; padding: 0; min-height: 0; color: var(--accent); text-decoration: underline; font: inherit; }
</style>
