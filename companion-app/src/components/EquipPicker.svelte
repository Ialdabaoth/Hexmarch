<script lang="ts">
  import { app } from '../lib/app.svelte';
  import type { Character } from '../lib/character';
  import { WORN_SLOTS, magicFormOf, slotsFor, type WornSlot } from '../lib/gear';

  // Choose which carried magic item is worn in a slot. Only items of the matching form
  // are offered; an item worn in another slot moves here.
  let { character: c, slot, onclose, inline = false }: { character: Character; slot: WornSlot; onclose: () => void; inline?: boolean } = $props();

  let inv = $derived(c.data.inventory);
  let info = $derived(WORN_SLOTS.find((s) => s.id === slot)!);
  let current = $derived(inv.equipped?.[slot]);
  let candidates = $derived(inv.items.filter((i) => slotsFor(magicFormOf(i)).includes(slot)));

  function wornElsewhere(id: string): string | undefined {
    const other = WORN_SLOTS.find((s) => s.id !== slot && inv.equipped?.[s.id] === id);
    return other?.label;
  }

  function choose(id = '') {
    const next = { ...(inv.equipped ?? {}) };
    // One item sits in one slot, so an item moving here leaves its old slot.
    if (id) for (const s of WORN_SLOTS) if (next[s.id] === id) delete next[s.id];
    if (id) next[slot] = id;
    else delete next[slot];
    inv.equipped = next;
    app.persist();
    onclose();
  }
</script>

<!-- inline: inside a module's quick popup (layout/quick-*.html), which brings its own frame. -->
<div class="scrim no-print" class:inline role="presentation" onclick={() => !inline && onclose()}>
  <div class="box" class:card={!inline} class:inline role={inline ? undefined : 'dialog'} aria-modal={inline ? undefined : true} aria-label={info.label} tabindex="-1" onclick={(e) => e.stopPropagation()} onkeydown={(e) => e.key === 'Escape' && onclose()}>
    <div class="small muted">{c.name} · {info.label.toLowerCase()}</div>
    <div class="list">
      {#each candidates as item (item.id)}
        {@const elsewhere = wornElsewhere(item.id)}
        <button class="choice" class:on={item.id === current} onclick={() => choose(item.id)}>
          <span>{item.name}</span><small>{elsewhere ? `worn as ${elsewhere}` : item.enchantment?.name ?? ''}</small>
        </button>
      {/each}
      <button class="choice" class:on={!current} onclick={() => choose()}>
        <span>Nothing</span>
      </button>
    </div>
    {#if !candidates.length}<p class="small muted">No {info.form === 'ring' ? 'rings' : info.form + 's'} in the inventory yet.</p>{/if}
    <div class="row">
      <button class="ghost" onclick={onclose}>Close</button>
    </div>
  </div>
</div>

<style>
  .scrim { position: fixed; inset: 0; z-index: 40; background: rgb(0 0 0 / 0.35); display: grid; place-items: center; padding: 16px; }
  .box { width: min(420px, 100%); max-height: 80vh; overflow: auto; }
  .scrim.inline { position: static; inset: auto; background: none; padding: 0; display: block; z-index: auto; }
  .box.inline { width: auto; max-height: none; }
  .list { display: grid; gap: 0.4rem; margin: 0.5rem 0; }
  .choice { display: flex; justify-content: space-between; align-items: baseline; gap: 0.5rem; text-align: left; min-height: 48px; }
  .choice.on { border-color: var(--accent); }
</style>
