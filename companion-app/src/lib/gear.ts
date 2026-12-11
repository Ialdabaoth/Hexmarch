// Armor and weapons are inventory items. Each carries what a player would write on the
// sheet (type, size, encumbrance, reach or range, bonus); what they do in play (defense,
// damage, which hands they take) is worked out here from the ruleset's equipment chapter.
// An item from an equipment file has a `ref` ("mm:longsword"); in memory it carries the
// file's numbers too, but a saved sheet keeps only the ref and what's unique to it.

import type { ArmorType, DamageRow, Grip, Ruleset, WeaponSize } from '../rules/rules';
import { attackPatterns } from './attacks';
import { fixedRarity, magicLevel, magicLevels, resolveItem, resolveMagic, type DamageType, type EquipmentItem, type Rarity } from '../equipment/equipment';

// A dweomer worked into an item, which makes it a magic item. `ref` points at the
// dweomer in the equipment file; without one, `name` is whatever was written in.
export interface Enchantment {
  ref?: string;
  name: string;
  // Only when the dweomer can be made at several rarities.
  rarity?: Rarity;
  charges?: number;
  // Arcane items wear from good to fair to poor without upkeep (Compendium p. 64).
  quality?: 'good' | 'fair' | 'poor';
  cursed?: boolean;
  // Elemental items: the element chosen when it was made ("fire").
  element?: DamageType;
}

export interface ArmorItem {
  id: string;
  // Where its numbers come from; left out for custom armor.
  ref?: string;
  name: string;
  type: ArmorType;
  encumbrance: number;
  // Masterwork or magic: added to the armor's defense.
  bonus: number;
  enchantment?: Enchantment;
}

export interface WeaponItem {
  id: string;
  // Where its numbers come from; left out for a custom weapon.
  ref?: string;
  name: string;
  // The kind from the equipment list ("Longsword", "Shield"); custom names are fine.
  type: string;
  size: WeaponSize;
  encumbrance: number;
  // How far a melee weapon reaches, in paces (2E p. 31: polearm 2, reach 3; 0 = adjacent).
  reach: number;
  // Short range in paces for a ranged or thrown weapon (0 for none).
  range: number;
  ranged: boolean;
  shield: boolean;
  // Masterwork: added to damage. There are no attack bonuses.
  bonus: number;
  enchantment?: Enchantment;
  properties: string[];
  // A damage type id that replaces the weapon's own (a granted Magic Missile's fire).
  damage?: string;
}

// Everything else carried: gear from the equipment file, or anything written in.
export interface CarriedItem {
  id: string;
  ref?: string;
  name: string;
  qty: number;
  // Rings, amulets, potions and other magic items carry their dweomer here.
  enchantment?: Enchantment;
  // What is written in it, for an item that holds a list (equipment "holds": a spellbook's spells).
  entries?: { ref?: string; magic: string; circle: number }[];
}

// Ids of the weapons in the main and off hands ("" for empty). A medium weapon held in
// both hands has its id in both.
export type Hands = [main: string, off: string];

export function itemId(): string {
  return Math.random().toString(36).slice(2, 10);
}

export function armorStats(e: EquipmentItem): Pick<ArmorItem, 'type' | 'encumbrance'> {
  return { type: e.armorType ?? '', encumbrance: e.encumbrance ?? 0 };
}

export function weaponStats(e: EquipmentItem): Omit<WeaponItem, 'id' | 'ref' | 'name' | 'bonus' | 'enchantment'> {
  return {
    type: e.name,
    size: e.size ?? '',
    encumbrance: e.encumbrance ?? 0,
    reach: e.reach ?? 0,
    range: e.range ?? e.thrown ?? 0,
    ranged: e.ranged ?? false,
    shield: e.shield ?? false,
    properties: [...(e.properties ?? [])]
  };
}

export function newArmor(rules: Ruleset, type: ArmorType, name?: string): ArmorItem {
  const kind = rules.armorKind(type);
  const entry = rules.equipment.armorOfType(kind.type);
  return {
    id: itemId(),
    ...(entry ? { ref: entry.ref } : {}),
    name: name ?? `${type[0].toUpperCase()}${type.slice(1)} armor`,
    type: kind.type,
    encumbrance: kind.encumbrance,
    bonus: 0
  };
}

export function middleSize(rules: Ruleset): string {
  const sizes = rules.hands.sizes ?? [];
  return sizes[Math.floor((sizes.length - 1) / 2)] ?? '';
}

export function newWeapon(rules: Ruleset, type: string, name?: string): WeaponItem {
  const entry = rules.equipment.findItem(type, ['weapon']);
  if (entry) return { id: itemId(), ref: entry.ref, name: name ?? entry.name, ...weaponStats(entry), bonus: 0 };
  return {
    id: itemId(),
    name: name ?? type,
    type,
    // A written-in weapon starts at the middle size the rules give (E9 medium).
    size: middleSize(rules),
    encumbrance: 0,
    reach: 0,
    range: 0,
    ranged: false,
    shield: false,
    bonus: 0,
    properties: []
  };
}

export function newItem(rules: Ruleset, name: string, qty = 1): CarriedItem {
  const entry = rules.equipment.findItem(name, ['gear', 'mount', 'service']);
  const written = name.trim();
  const entries = entry ? bookEntries(rules, entry.ref) : undefined;
  return {
    id: itemId(),
    ...(entry ? { ref: entry.ref } : {}),
    name: entry?.name ?? written[0].toUpperCase() + written.slice(1),
    qty,
    ...(entries ? { entries } : {})
  };
}

// What a book is written with when it is bought: its equipment entry's "entries", magic ids of the same module
// (an Ars spellbook's spells). Undefined for an item that holds no list; empty for a blank book.
export function bookEntries(rules: Ruleset, ref: string | undefined): CarriedItem['entries'] {
  const item = resolveItem(ref);
  if (!item?.holds) return undefined;
  const module = ref!.split(':')[0];
  return (item.entries ?? []).flatMap((id) => {
    const m = resolveMagic(`${module}:${id}`);
    if (!m) return [];
    const levels = magicLevels(m, rules.magicSystem(m.system));
    return levels.length ? [{ ref: `${module}:${id}`, magic: m.name, circle: magicLevel(m, rules.magicSystem(m.system)) ?? levels[0] }] : [];
  });
}

// A referenced weapon that no longer matches its file (edited by hand, or an old sheet
// with its own numbers) becomes custom, so nothing the player wrote is lost.
export function matchesRef(w: WeaponItem): boolean {
  const e = resolveItem(w.ref);
  if (e?.kind !== 'weapon') return false;
  const s = weaponStats(e);
  return (Object.keys(s) as (keyof typeof s)[]).every((k) => JSON.stringify(s[k]) === JSON.stringify(w[k]));
}

// What a saved sheet keeps of each item: with a reference that resolves, only the ref
// and what's unique to this one; otherwise everything.
export function compactEnchantment(e: Enchantment | undefined): object | undefined {
  if (!e) return undefined;
  const entry = resolveMagic(e.ref);
  const fixed = entry && fixedRarity(entry);
  const out: Record<string, unknown> = {};
  for (const [k, v] of Object.entries(e)) if (v != null && v !== '' && v !== false && !(k === 'rarity' && fixed)) out[k] = v;
  return out;
}

const withEnchantment = (e: Enchantment | undefined) => (e ? { enchantment: compactEnchantment(e) } : {});

export function compactArmor(a: ArmorItem): object {
  if (resolveItem(a.ref)?.kind !== 'armor') return { ...a, ...withEnchantment(a.enchantment) };
  return { id: a.id, ref: a.ref, name: a.name, ...(a.bonus ? { bonus: a.bonus } : {}), ...withEnchantment(a.enchantment) };
}

export function compactWeapon(w: WeaponItem): object {
  if (resolveItem(w.ref)?.kind !== 'weapon') return { ...w, ...withEnchantment(w.enchantment) };
  return { id: w.id, ref: w.ref, name: w.name, ...(w.bonus ? { bonus: w.bonus } : {}), ...withEnchantment(w.enchantment) };
}

export function compactItem(i: CarriedItem): object {
  return { id: i.id, ...(i.ref ? { ref: i.ref } : {}), name: i.name, ...(i.qty !== 1 ? { qty: i.qty } : {}), ...withEnchantment(i.enchantment) };
}

export function itemLabel(i: CarriedItem): string {
  return i.qty > 1 ? `${i.name} ×${i.qty}` : i.name;
}

// Every weapon or armor dweomer needs a masterwork base (Compendium p. 55), so an
// enchanted item is at least +1 even when the sheet doesn't say so.
export function itemBonus(i: { bonus: number; enchantment?: Enchantment }): number {
  return resolveMagic(i.enchantment?.ref) ? Math.max(1, i.bonus) : i.bonus;
}

// Masterwork weapons deal +1 damage. A dweomer needs a masterwork base, and replaces
// that +1 with its own damage (dice or a constant) when it has some (Heph, 2026-10-28).
export function weaponBonus(w: WeaponItem): number {
  const entry = resolveMagic(w.enchantment?.ref);
  if (!entry) return w.bonus;
  const ownDamage = entry.effects?.some((e) => 'damage' in e || ('bonus' in e && e.bonus === 'damage'));
  return ownDamage ? 0 : Math.max(1, w.bonus);
}

export function defense(rules: Ruleset, armor: ArmorItem | undefined): number {
  return armor ? rules.armorKind(armor.type).defense + itemBonus(armor) : 0;
}

// How a weapon can be held, from the rules ("hands".grips): a shield always takes one hand, and a size the rules
// don't list takes one.
export function grips(rules: Ruleset, w: WeaponItem): Grip[] {
  if (w.shield) return ['one'];
  return rules.hands.grips?.[w.size] ?? ['one'];
}

// Only two-handed: nothing can go in the off hand.
export function twoHandsOnly(rules: Ruleset, w: WeaponItem | undefined): boolean {
  const g = w ? grips(rules, w) : [];
  return g.length === 1 && g[0] === 'two';
}

// Held in one hand or two, the player's choice (E9: a medium weapon).
export function eitherGrip(rules: Ruleset, w: WeaponItem): boolean {
  const g = grips(rules, w);
  return g.includes('one') && g.includes('two');
}

export function usesBothHands(rules: Ruleset, main: WeaponItem | undefined, hands: Hands): boolean {
  return !!main && (twoHandsOnly(rules, main) || (hands[1] === main.id && !main.shield));
}

// What a slot's formula reads of a weapon (rules.json "slots" accepts: item.size and so on).
export const slotItem = (w: WeaponItem) => ({ size: w.size, ranged: w.ranged, shield: w.shield, type: w.type, properties: w.properties, range: w.range, reach: w.reach });

// The rules' second hand slot (E9's off hand) takes what its "accepts" allows (a shield, or a light melee weapon),
// when the main hand leaves it free.
export function fitsOffHand(rules: Ruleset, main: WeaponItem | undefined, hands: Hands, w: WeaponItem): boolean {
  if (usesBothHands(rules, main, hands) || w.id === main?.id) return false;
  return rules.accepts(rules.handSlots[1], slotItem(w));
}

// The rules' first hand slot (E9's main hand) takes what its "accepts" allows (anything but a shield).
export function fitsMainHand(rules: Ruleset, w: WeaponItem): boolean {
  return rules.accepts(rules.handSlots[0], slotItem(w));
}

const plus = (n: number) => (n > 0 ? `+${n}` : n < 0 ? String(n) : '');

// The rules' damage row for a weapon held this way (rules.json "hands".damage: the first that matches).
export function damageRow(rules: Ruleset, w: WeaponItem | undefined, grip: Grip): DamageRow | undefined {
  const h = rules.hands;
  if (!w) return h.unarmed;
  return (h.damage ?? []).find((r) => (!r.sizes || r.sizes.includes(w.size)) && (!r.grip || r.grip === grip) && (r.ranged === undefined || r.ranged === !!w.ranged));
}

// One weapon's own damage, from the rules' damage rows (undefined = a bare hand: "hands".unarmed). `add` is what
// the row's "add" formula came to (E9 damagebonus = Str); the weapon's own bonus is always added. Attacks put these
// together ({main}+d6).
export function weaponDamage(rules: Ruleset, w: WeaponItem | undefined, grip: Grip, add: (formula: string) => number): string {
  const row = damageRow(rules, w, grip);
  const n = (row?.add ? add(row.add) : 0) + (w ? weaponBonus(w) : 0);
  return `${row?.dice ?? '1'}${plus(n)}`;
}

// Everything worn or carried at the ready (Compendium p. 51): armor counts whether
// worn or packed, and so do heavy weapons, shields and polearms.
export function gearLoad(armor: ArmorItem[], weapons: WeaponItem[]): number {
  return [...armor, ...weapons].reduce((sum, g) => sum + g.encumbrance, 0);
}

// Turns a class's starting kit ("Longsword, heavy armor, shield, two daggers") into
// items. Anything that isn't armor or a weapon is carried gear, from the equipment file
// when it's there.
export function parseKit(rules: Ruleset, kit: string) {
  const armor: ArmorItem[] = [];
  const weapons: WeaponItem[] = [];
  const items: CarriedItem[] = [];
  const counts: Record<string, number> = { two: 2, three: 3, four: 4 };
  for (const raw of kit.split(/,\s*/).map((g) => g.trim()).filter(Boolean)) {
    const m = raw.match(/^(two|three|four)\s+(.+?)s$/i);
    const count = m ? counts[m[1].toLowerCase()] : 1;
    const name = m ? m[2] : raw;
    // "<type> armor" for any armor type the equipment chapter has ("heavy armor").
    const armorType = rules.gear.armor.map((a) => a.type).find((t) => name.toLowerCase().replace(/\s+armou?r$/, '') === t.toLowerCase() && /armou?r$/i.test(name)) as ArmorType | undefined;
    // Armor can also be named as the equipment file names it ("Leather", "Plate armor").
    const armorEntry = armorType ? undefined : (rules.equipment.findItem(name, ['armor']) ?? rules.equipment.findItem(name.replace(/\s+armou?r$/i, ''), ['armor']));
    if (armorType) {
      armor.push(newArmor(rules, armorType));
    } else if (armorEntry?.armorType && !armorEntry.barding) {
      armor.push(newArmor(rules, armorEntry.armorType, armorEntry.name));
    } else if (rules.weaponKind(name)) {
      for (let i = 0; i < count; i++) weapons.push(newWeapon(rules, name));
    } else {
      items.push(newItem(rules, raw));
    }
  }
  return { armor, weapons, items };
}

// Starting choices: wear the first armor, wield the first melee weapon, and fill the off
// hand with a shield or a second weapon the off hand takes when there's one to spare. A
// weapon that can be held in one hand or two, with nothing for the off hand, is held two-handed.
export function defaultLoadout(rules: Ruleset, armor: ArmorItem[], weapons: WeaponItem[]): Equipped {
  const main = weapons.find((w) => fitsMainHand(rules, w) && !w.ranged) ?? weapons.find((w) => fitsMainHand(rules, w));
  const hands: Hands = [main?.id ?? '', ''];
  // A second weapon that attacks together with the main one first (a dagger beside a sword, not a crossbow): one
  // the rules' attacks use both hands for.
  const fits = weapons.filter((w) => !w.shield && fitsOffHand(rules, main, hands, w));
  const together = (w: WeaponItem) => {
    const e: Equipped = {};
    setHands(rules, e, [main?.id ?? '', w.id]);
    const slots = slotContents(rules, { armor, weapons, items: [], equipped: e });
    return attackPatterns(rules, rules.me(undefined, {}, 1, { slots }), slots).some((x) => x.uses.length > 1);
  };
  const off =
    weapons.find((w) => w.shield && fitsOffHand(rules, main, hands, w)) ??
    fits.find(together) ??
    fits[0];
  const out: Equipped = {};
  setHands(rules, out, [hands[0], off?.id ?? (main && eitherGrip(rules, main) ? main.id : '')]);
  setArmorWorn(rules, out, armor[0]?.id ?? '');
  return out;
}

// What fills each of the rules' slots (rules.json "slots"), by slot id: the id of a carried weapon, armor or item
// (or a granted weapon). A slot with nothing in it is left out.
export type Equipped = Record<string, string>;

const put = (e: Equipped, slot: string | undefined, id: string) => {
  if (!slot) return;
  if (id) e[slot] = id;
  else delete e[slot];
};
// The weapons in the rules' first two hand slots (E9's main and off hand); "" for an empty hand. A weapon held in
// both has its id in both.
export function handsOf(rules: Ruleset, e: Equipped | undefined): Hands {
  const [a, b] = rules.handSlots;
  return [(a && e?.[a.id]) || '', (b && e?.[b.id]) || ''];
}
export function setHands(rules: Ruleset, e: Equipped, hands: Hands): void {
  const [a, b] = rules.handSlots;
  put(e, a?.id, hands[0]);
  put(e, b?.id, hands[1]);
}
// The armor worn: the rules' armor slot.
export function armorWornOf(rules: Ruleset, e: Equipped | undefined): string {
  const s = rules.armorSlot;
  return (s && e?.[s.id]) || '';
}
export function setArmorWorn(rules: Ruleset, e: Equipped, id: string): void {
  put(e, rules.armorSlot?.id, id);
}

// A slot for a worn item (rules.json "slots" that hold "item"): its id.
export type WornSlot = string;

// The form of a carried item's dweomer ("ring", "amulet", ...), or undefined when it has none.
export function magicFormOf(item: CarriedItem): string | undefined {
  return resolveMagic(item.enchantment?.ref)?.form;
}

// Which of the rules' worn slots a carried item can go in: those whose "accepts" takes it (item.form, its dweomer's
// form: rings on either hand).
export function slotsFor(rules: Ruleset, form: string | undefined): WornSlot[] {
  return rules.itemSlots.filter((s) => form !== undefined && rules.accepts(s, { form })).map((s) => s.id);
}

// What fills each of the rules' slots, as the rules' formulas read it (me.slots.<id>): the held weapon, armor or item's
// fields (item.* as a slot's "accepts" reads them, plus name and bonus), or false when the slot is empty. A weapon
// held in two slots fills both.
export function slotContents(rules: Ruleset, inv: { armor: ArmorItem[]; weapons: WeaponItem[]; items: CarriedItem[]; equipped: Equipped }, weapons: WeaponItem[] = inv.weapons): Record<string, unknown> {
  const out: Record<string, unknown> = {};
  const seen = new Set<string>();
  for (const s of rules.slots) {
    const id = inv.equipped[s.id];
    // A thing held in more than one slot of a group (a weapon in both hands) is read in the first, which says
    // grip "two"; the others read as empty.
    if (s.group && id && seen.has(`${s.group}:${id}`)) { out[s.id] = false; continue; }
    if (s.group && id) seen.add(`${s.group}:${id}`);
    const span = s.group && id ? rules.slots.filter((x) => x.group === s.group && inv.equipped[x.id] === id).length : 1;
    const w = s.holds === 'weapon' ? weapons.find((x) => x.id === id) : undefined;
    const a = s.holds === 'armor' ? inv.armor.find((x) => x.id === id) : undefined;
    const i = s.holds === 'item' ? inv.items.find((x) => x.id === id) : undefined;
    out[s.id] = w
      ? { ...slotItem(w), id: w.id, name: w.name, bonus: weaponBonus(w), grip: span > 1 ? 'two' : 'one' }
      : a
        ? { type: a.type, name: a.name, defense: defense(rules, a), bonus: itemBonus(a) }
        : i
          ? { form: magicFormOf(i) ?? '', name: i.name }
          : false;
    // The kind's own fields, worked out from the rest (E9 wielded: distance).
    const fields = s.kind ? rules.slotKinds[s.kind]?.fields : undefined;
    if (fields && out[s.id]) {
      const item = out[s.id] as Record<string, unknown>;
      for (const [k, f] of Object.entries(fields)) {
        if (k.startsWith('_')) continue;
        try { item[k] = rules.value(f, {}, { item }); } catch { item[k] = 0; }
      }
    }
  }
  return out;
}
