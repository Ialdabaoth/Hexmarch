// Things a preparation or a magic item gives the character while it lasts (equipment "grants", Heph 2026-12-11):
// a prepared spell with the Magic Missile cantrip lets you hold a virtual light ranged weapon called Magic Missile.
// A grant names an item of the same equipment file (usually "virtual": true, never carried) and may set its damage
// type, reading the preparation's choice as {choice.<field>} (Elemental Ray prepared as Scorching Ray deals fire).
import { resolve, resolveItem, type EquipmentItem, type MagicChoice, type MagicEntry } from '../equipment/equipment';
import type { CharacterClass, Ruleset } from '../rules/rules';
import { armorWornOf, weaponStats, type WeaponItem } from './gear';
import { damageTypeName } from './magic-effects';
import { entriesOf, resourcesOf } from './resources';
import type { Preparation, SheetData } from './sheet';

// A granted weapon's id: "grant:" then where it comes from, so a hand holding it empties when the source goes.
export const GRANT = 'grant:';
export const isGranted = (id: string) => id.startsWith(GRANT);

// The choice a preparation was made with: the one it saved, else the entry's first.
export function choiceOf(entry: MagicEntry | undefined, id: string | undefined): MagicChoice | undefined {
  return entry?.choices?.find((c) => c.id === id) ?? entry?.choices?.[0];
}

// "{choice.damage}" -> the choice's damage; fields it doesn't have are empty.
export function fillChoice(text: string, choice: MagicChoice | undefined): string {
  return text.replace(/\{choice\.(\w+)\}/g, (_, k: string) => String((choice as Record<string, unknown> | undefined)?.[k] ?? '')).trim();
}

// The name a preparation shows: "Elemental Ray (Scorching Ray)" when made with a choice.
export function preparedName(magic: string, entry: MagicEntry | undefined, choice: string | undefined): string {
  const c = entry?.choices?.length ? choiceOf(entry, choice) : undefined;
  return c ? `${magic} (${c.name})` : magic;
}

type Granting = { grants?: { item: string; damage?: string }[] };

function weaponsFrom(source: string, ref: string, from: Granting | undefined, choice?: MagicChoice): WeaponItem[] {
  const file = ref.split(':')[0];
  return (from?.grants ?? []).flatMap((g, i) => {
    const item = resolveItem(`${file}:${g.item}`) as EquipmentItem | undefined;
    if (!item || item.kind !== 'weapon') return [];
    const damage = g.damage ? fillChoice(g.damage, choice) : '';
    return [{
      id: `${GRANT}${source}:${i}`,
      ref: `${file}:${item.id}`,
      name: damage ? `${item.name} (${damageTypeName(damage)})` : item.name,
      ...weaponStats(item),
      encumbrance: 0,
      bonus: 0,
      ...(damage ? { damage } : {})
    }];
  });
}

// Every weapon the character can take in hand without carrying it: one from each filled, unspent slot whose entry
// grants one (two prepared spells give two), and from each carried item, worn armor or weapon whose entry or
// dweomer grants one.
export function grantedWeapons(rules: Ruleset, cls: CharacterClass, data: SheetData): WeaponItem[] {
  const out: WeaponItem[] = [];
  for (const pool of resourcesOf(cls)?.res.pools ?? []) {
    if (pool.kind !== 'slots') continue;
    entriesOf<Preparation>(data.resources, pool.id).forEach((p, i) => {
      if (p.spent || !p.ref) return;
      const entry = resolve(p.ref);
      if (entry && 'system' in entry) out.push(...weaponsFrom(`${pool.id}.${i}`, p.ref, entry, choiceOf(entry, p.choice)));
    });
  }
  const inv = data.inventory;
  for (const it of [...inv.items, ...inv.armor.filter((a) => a.id === armorWornOf(rules, inv.equipped)), ...inv.weapons]) {
    for (const ref of [it.ref, it.enchantment?.ref]) {
      const e = ref ? resolve(ref) : undefined;
      if (ref && e && (e as Granting).grants) out.push(...weaponsFrom(`${it.id}.${ref}`, ref, e as Granting));
    }
  }
  return out;
}
