<script lang="ts">
  import type { Character } from '../lib/character';
  import type { SheetView } from '../lib/render';
  import type { Layout } from '../lib/layout/layouts';
  import { sheetScope } from '../lib/layout/sheet-scope';
  import LayoutNodes from './layout/LayoutNodes.svelte';
  import GearPicker from './GearPicker.svelte';
  import EquipPicker from './EquipPicker.svelte';
  import PrepPicker from './PrepPicker.svelte';
  import { characterEdits } from '../lib/layout/edits';
  import { app } from '../lib/app.svelte';
  import XpEditor from './XpEditor.svelte';

  // A quick popup over the card (Heph 2026-12-09): the module's layout/quick-<name>.html, holding the Companion's own
  // pickers as widgets, with a link on to the full editor at the deep link's panel or spot.
  let {
    character: c,
    view: v,
    lay,
    quick,
    value,
    onfull,
    onclose
  }: { character: Character; view: SheetView; lay: Layout; quick: string; value: unknown; onfull: () => void; onclose: () => void } = $props();

  let scope = $derived(sheetScope(v, { live: true, edit: true }));
  // The values the module's popup may change (its own HP controls, Heph 2026-12-12).
  let edit = $derived(characterEdits(c, () => app.persist(), (e) => void app.record(e)));
</script>

{#snippet xpEditor()}<XpEditor character={c} inline {onclose} />{/snippet}
<!-- A rules slot (hexmarch-slot): a worn item's picker, or the one for hands and armor. -->
{#snippet slotPicker(id: string)}
  {#if c.rules.slot(id)?.holds === 'item'}<EquipPicker character={c} slot={id} inline {onclose} />{:else}<GearPicker character={c} slot={id} inline {onclose} />{/if}
{/snippet}
{#snippet prepPicker(circle: unknown)}<PrepPicker character={c} circle={Number(circle)} inline {onclose} />{/snippet}

<div class="scrim no-print" role="presentation" onclick={onclose}>
  <div class="box card {lay.scope}" role="dialog" aria-modal="true" tabindex="-1" onclick={(e) => e.stopPropagation()} onkeydown={(e) => e.key === 'Escape' && onclose()}>
    <LayoutNodes
      nodes={lay.surfaces[`quick-${quick}`] ?? []}
      {scope}
      frame={{ actions: {}, value, edit, close: onclose, slot: slotPicker, widgets: { 'xp-editor': xpEditor, 'prep-picker': prepPicker } }}
    />
    <button class="ghost full" onclick={onfull}>Full editor ›</button>
  </div>
</div>

<style>
  .scrim { position: fixed; inset: 0; z-index: 40; background: rgb(0 0 0 / 0.35); display: grid; place-items: center; padding: 16px; }
  .box { width: min(380px, 100%); max-height: 85vh; overflow: auto; display: flex; flex-direction: column; gap: 0.75rem; }
  .full { align-self: flex-end; }
</style>
