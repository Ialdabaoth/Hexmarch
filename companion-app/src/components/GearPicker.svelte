<script lang="ts">
  import { app } from '../lib/app.svelte';
  import { heldWeapons, type Character } from '../lib/character';
  import { isGranted } from '../lib/grants';
  import { armorWornOf, defense, eitherGrip, fitsMainHand, fitsOffHand, handsOf, setArmorWorn, setHands, twoHandsOnly, type WeaponItem } from '../lib/gear';
  import { fillName } from '../rules/names';

  // Fill one of the rules' slots (rules.json "slots") that holds a weapon (a hand) or armor, from what the character
  // carries (and, for a hand, what its magic grants). The slot names itself, its empty choice and why an item can't
  // go in it. With a weapon in the first hand that can be held one- or two-handed, the second hand offers holding it
  // in both (the slot's "together") instead of being empty.
  // onedit: "Add or edit gear" when already on the full editor (it scrolls to the gear panel); left out, it opens there.
  let { character: c, slot, onclose, onedit, inline = false }: { character: Character; slot: string; onclose: () => void; onedit?: () => void; inline?: boolean } = $props();

  type Choice = { id: string; name: string; detail: string; ok: boolean; on: boolean };

  let inv = $derived(c.data.inventory);
  let def = $derived(c.rules.slot(slot));
  let isArmor = $derived(def?.holds === 'armor');
  let hand = $derived(c.rules.handSlots.findIndex((s) => s.id === slot));
  let hands = $derived(handsOf(c.rules, inv.equipped));
  // Carried weapons, then those prepared magic or magic items grant (Magic Missile).
  let weapons = $derived(heldWeapons(c));
  let main = $derived(weapons.find((w) => w.id === hands[0]));
  // A main weapon that can be held one- or two-handed: an empty off hand means both hands on it.
  let mediumMain = $derived(!!main && !main.shield && eitherGrip(c.rules, main));
  let title = $derived(def?.label ?? slot);
  let current = $derived(isArmor ? armorWornOf(c.rules, inv.equipped) : hands[hand] ?? '');
  let noneLabel = $derived(hand === 1 && mediumMain && def?.together ? def.together : def?.empty ?? '—');
  let noneOn = $derived(!current || (hand === 1 && mediumMain && current === main?.id));
  let words = $derived(c.rules.hands.words ?? {});

  let choices = $derived.by((): Choice[] => {
    if (isArmor) {
      return inv.armor.map((a) => ({ id: a.id, name: a.name, detail: fillName(def?.detail ?? '{type}', { type: a.type, defense: defense(c.rules, a) }), ok: true, on: a.id === current }));
    }
    // The main-hand weapon isn't offered for the off hand.
    return weapons.filter((w) => hand === 0 || w.id !== main?.id).map((w) => ({
      id: w.id,
      name: w.name,
      detail: describe(w),
      ok: hand === 0 ? fitsMainHand(c.rules, w) : fitsOffHand(c.rules, main, [hands[0], ''], w),
      on: w.id === current
    }));
  });

  // The slot's "detail" format: {shield}, {size}, {attack}, {grip}, {bonus} and {granted}, in the rules' words.
  function describe(w: WeaponItem) {
    return fillName(def?.detail ?? '{size}', {
      shield: w.shield ? words.shield : '',
      size: w.shield ? '' : w.size,
      attack: w.shield ? '' : w.ranged ? words.ranged : words.melee,
      grip: twoHandsOnly(c.rules, w) ? words.two : '',
      bonus: w.bonus ? `+${w.bonus}` : '',
      granted: isGranted(w.id) ? words.granted : ''
    });
  }

  function choose(id = '') {
    const e = inv.equipped;
    if (isArmor) {
      setArmorWorn(c.rules, e, id);
    } else if (hand === 0) {
      const next = weapons.find((w) => w.id === id);
      // Keep the off-hand item if it still fits; otherwise a weapon that can go two-handed does.
      const off = weapons.find((w) => w.id === hands[1] && w.id !== hands[0]);
      const keepOff = off && off.id !== id && fitsOffHand(c.rules, next, [id, ''], off);
      setHands(c.rules, e, [id, keepOff ? off.id : next && !next.shield && eitherGrip(c.rules, next) ? id : '']);
    } else {
      // "Empty" with a main weapon that can go two-handed means both hands on it.
      setHands(c.rules, e, [hands[0], id || (mediumMain ? hands[0] : '')]);
    }
    app.persist();
    onclose();
  }

  function editGear() {
    onclose();
    if (onedit) return onedit();
    // The full editor's gear panel (the Panels view: the paper sheet has no gear editor).
    app.view = { name: 'sheet', id: c.id, section: 'inventory' };
  }
</script>

<!-- inline: inside a module's quick popup (layout/quick-*.html), which brings its own frame. -->
<div class="scrim no-print" class:inline role="presentation" onclick={() => !inline && onclose()}>
  <div class="box" class:card={!inline} class:inline role={inline ? undefined : 'dialog'} aria-modal={inline ? undefined : true} aria-label={title} tabindex="-1" onclick={(e) => e.stopPropagation()} onkeydown={(e) => e.key === 'Escape' && onclose()}>
    <div class="small muted">{c.name} · {title}</div>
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
    {#if !choices.length && def?.none}<p class="small muted">{def.none}</p>{/if}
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
