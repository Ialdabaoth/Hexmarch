<script lang="ts">
  import { app } from '../lib/app.svelte';
  import { heldWeapons, type Character } from '../lib/character';
  import { isGranted } from '../lib/grants';
  import { defense, eitherGrip, fitsMainHand, fitsOffHand, twoHandsOnly, type WeaponItem } from '../lib/gear';

  // Choose what to wear, or what goes in each hand, from what the character carries.
  // With a medium weapon in the main hand, leaving the off hand empty means holding the
  // weapon two-handed, so the off hand offers that instead of "Empty hand".
  let { character: c, slot, onclose, inline = false }: { character: Character; slot: 'armor' | 'main' | 'off'; onclose: () => void; inline?: boolean } = $props();

  type Choice = { id: string; name: string; detail: string; ok: boolean; on: boolean };

  let inv = $derived(c.data.inventory);
  // Carried weapons, then those prepared magic or magic items grant (Magic Missile).
  let weapons = $derived(heldWeapons(c));
  let main = $derived(weapons.find((w) => w.id === inv.wielded[0]));
  // A main weapon that can be held one- or two-handed: an empty off hand means both hands on it.
  let mediumMain = $derived(!!main && !main.shield && eitherGrip(c.rules, main));
  // The rules' hand slots (rules.json "slots": E9's main hand, then off hand) name themselves and their choices.
  let def = $derived(slot === 'armor' ? undefined : c.rules.handSlots[slot === 'main' ? 0 : 1]);
  let title = $derived(slot === 'armor' ? 'Wear armor' : def?.label ?? slot);
  let current = $derived(slot === 'armor' ? inv.worn : slot === 'main' ? inv.wielded[0] : inv.wielded[1]);
  let noneLabel = $derived(slot === 'armor' ? 'No armor' : slot === 'off' && mediumMain && def?.together ? def.together : def?.empty ?? '—');
  let noneOn = $derived(!current || (slot === 'off' && mediumMain && current === main?.id));

  let choices = $derived.by((): Choice[] => {
    if (slot === 'armor') {
      return inv.armor.map((a) => ({ id: a.id, name: a.name, detail: `${a.type}, defense ${defense(c.rules, a)}`, ok: true, on: a.id === inv.worn }));
    }
    // The main-hand weapon isn't offered for the off hand.
    return weapons.filter((w) => slot === 'main' || w.id !== main?.id).map((w) => ({
      id: w.id,
      name: w.name,
      detail: describe(w),
      ok: slot === 'main' ? fitsMainHand(c.rules, w) : fitsOffHand(c.rules, main, [inv.wielded[0], ''], w),
      on: w.id === current
    }));
  });

  function describe(w: WeaponItem) {
    if (w.shield) return 'shield';
    const parts: string[] = [w.size, w.ranged ? 'ranged' : 'melee'];
    if (isGranted(w.id)) parts.push('from magic');
    if (twoHandsOnly(c.rules, w)) parts.push('two hands');
    if (w.bonus) parts.push(`+${w.bonus}`);
    return parts.join(', ');
  }

  function choose(id = '') {
    if (slot === 'armor') {
      inv.worn = id;
    } else if (slot === 'main') {
      const next = weapons.find((w) => w.id === id);
      // Keep the off-hand item if it still fits; otherwise a weapon that can go two-handed does.
      const off = weapons.find((w) => w.id === inv.wielded[1] && w.id !== inv.wielded[0]);
      const keepOff = off && off.id !== id && fitsOffHand(c.rules, next, [id, ''], off);
      inv.wielded = [id, keepOff ? off.id : next && !next.shield && eitherGrip(c.rules, next) ? id : ''];
    } else {
      // "Empty" with a main weapon that can go two-handed means both hands on it.
      inv.wielded = [inv.wielded[0], id || (mediumMain ? inv.wielded[0] : '')];
    }
    app.persist();
    onclose();
  }

  function editGear() {
    onclose();
    app.view = { name: 'sheet', id: c.id };
  }
</script>

<!-- inline: inside a module's quick popup (layout/quick-*.html), which brings its own frame. -->
<div class="scrim no-print" class:inline role="presentation" onclick={() => !inline && onclose()}>
  <div class="box" class:card={!inline} class:inline role={inline ? undefined : 'dialog'} aria-modal={inline ? undefined : true} aria-label={title} tabindex="-1" onclick={(e) => e.stopPropagation()} onkeydown={(e) => e.key === 'Escape' && onclose()}>
    <div class="small muted">{c.name} · {title.toLowerCase()}</div>
    <div class="list">
      {#each choices as g}
        <button class="choice" class:on={g.on} disabled={!g.ok} onclick={() => choose(g.id)}>
          <span>{g.name}</span><small>{g.ok ? g.detail : def?.refuse ?? ''}</small>
        </button>
      {/each}
      <button class="choice" class:on={noneOn} onclick={() => choose()}>
        <span>{noneLabel}</span>
      </button>
    </div>
    {#if !choices.length}<p class="small muted">Nothing to {slot === 'armor' ? 'wear' : 'wield'} yet.</p>{/if}
    <div class="row">
      <button class="ghost grow" onclick={editGear}>Add or edit gear</button>
      <button class="primary grow" onclick={onclose}>Done</button>
    </div>
  </div>
</div>

<style>
  .scrim { position: fixed; inset: 0; z-index: 40; background: rgb(0 0 0 / 0.35); display: grid; place-items: center; padding: 16px; }
  .box { width: min(360px, 100%); max-height: 85vh; overflow: auto; display: flex; flex-direction: column; gap: 0.75rem; }
  .scrim.inline { position: static; inset: auto; background: none; padding: 0; display: block; z-index: auto; }
  .box.inline { width: auto; max-height: none; }
  .list { display: flex; flex-direction: column; gap: 0.4rem; }
  .choice { display: flex; justify-content: space-between; align-items: baseline; gap: 0.5rem; text-align: left; min-height: 48px; }
  .choice small { color: var(--muted); }
  .choice.on { border-color: var(--ink); box-shadow: inset 0 0 0 1px var(--ink); font-weight: 600; }
  .choice:disabled { opacity: 0.45; }
</style>
