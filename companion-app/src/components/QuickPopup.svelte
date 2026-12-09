<script lang="ts">
  import type { Character } from '../lib/character';
  import type { SheetView } from '../lib/render';
  import type { WornSlot } from '../lib/gear';
  import type { Layout } from '../lib/layout/layouts';
  import { sheetScope } from '../lib/layout/sheet-scope';
  import LayoutNodes from './layout/LayoutNodes.svelte';
  import GearPicker from './GearPicker.svelte';
  import EquipPicker from './EquipPicker.svelte';
  import PrepPicker from './PrepPicker.svelte';
  import HpEditor from './HpEditor.svelte';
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
</script>

{#snippet hpEditor()}<HpEditor character={c} inline {onclose} />{/snippet}
{#snippet xpEditor()}<XpEditor character={c} inline {onclose} />{/snippet}
{#snippet armorPicker()}<GearPicker character={c} slot="armor" inline {onclose} />{/snippet}
{#snippet mainPicker()}<GearPicker character={c} slot="main" inline {onclose} />{/snippet}
{#snippet offPicker()}<GearPicker character={c} slot="off" inline {onclose} />{/snippet}
{#snippet wornPicker(slot: unknown)}<EquipPicker character={c} {...{ slot: slot as WornSlot }} inline {onclose} />{/snippet}
{#snippet prepPicker(circle: unknown)}<PrepPicker character={c} circle={Number(circle)} inline {onclose} />{/snippet}

<div class="scrim no-print" role="presentation" onclick={onclose}>
  <div class="box card {lay.scope}" role="dialog" aria-modal="true" tabindex="-1" onclick={(e) => e.stopPropagation()} onkeydown={(e) => e.key === 'Escape' && onclose()}>
    <LayoutNodes
      nodes={lay.surfaces[`quick-${quick}`] ?? []}
      {scope}
      frame={{ actions: {}, value, widgets: { 'hp-editor': hpEditor, 'xp-editor': xpEditor, 'armor-picker': armorPicker, 'main-picker': mainPicker, 'off-picker': offPicker, 'worn-picker': wornPicker, 'prep-picker': prepPicker } }}
    />
    <button class="ghost full" onclick={onfull}>Full editor ›</button>
  </div>
</div>

<style>
  .scrim { position: fixed; inset: 0; z-index: 40; background: rgb(0 0 0 / 0.35); display: grid; place-items: center; padding: 16px; }
  .box { width: min(380px, 100%); max-height: 85vh; overflow: auto; display: flex; flex-direction: column; gap: 0.75rem; }
  .full { align-self: flex-end; }
</style>
