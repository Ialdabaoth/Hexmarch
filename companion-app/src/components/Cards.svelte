<script lang="ts">
  import { app } from '../lib/app.svelte';
  import { atRarity, resolve, type MagicEntry } from '../equipment/equipment';
  import { settingsRules } from '../rules/rules';
  import EntryCards from './EntryCards.svelte';
  import { layoutFor, pageRule, sizeLabel } from '../lib/layout/layouts';

  // Magic cards picked in the Rules tab's Panoply: one card each, on the chosen rules' card layout (its size too).
  let { refs }: { refs: string[] } = $props();
  let rules = $derived(settingsRules(app.settings.rules));
  let lay = $derived(layoutFor(rules.id));
  let front = $derived(lay?.cards.magic?.front ?? '');
  // A ref may end "@<rarity>": the card at that rarity (the Panoply list it was printed from).
  let entries = $derived(refs.flatMap((r) => {
    const [ref, rarity] = r.split('@');
    const e = resolve(ref);
    return e && 'system' in e ? [atRarity(e, rarity)] : [];
  }));

  function savePdf() {
    const before = document.title;
    document.title = entries.length === 1 ? `${entries[0].name} - card` : `${rules.name} - magic cards`;
    window.print();
    document.title = before;
  }
</script>

<svelte:head>{@html `<style>${pageRule(lay, front)}</style>`}</svelte:head>

<div class="no-print toolbar">
  <div class="row">
    <button class="ghost" onclick={() => (app.view = { name: 'rules' })}>‹ Rules</button>
    <div class="grow"></div>
    <button class="primary" onclick={savePdf} disabled={!entries.length}>Save as PDF</button>
  </div>
  <p class="small muted">
    {entries.length} {entries.length === 1 ? 'card' : 'cards'}, one {sizeLabel(lay, front)} card per page.
    In the print dialog, choose "Save as PDF" (on iPhone, pinch out on the preview, then Share).
  </p>
</div>
{#if entries.length}
  <EntryCards {rules} {entries} />
{:else}
  <p>Nothing to print.</p>
{/if}

<style>
  .toolbar { margin-bottom: 1rem; }
</style>
