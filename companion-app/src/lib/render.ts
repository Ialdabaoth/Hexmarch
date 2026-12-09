// Everything a rendered sheet shows. Printouts are records, so they use the sheet's
// permanent values and leave current HP blank; the home screen passes the live state.

import { Character, attackThresholds, carrying, equipment, freshState, type LiveState, hasExpertise, hitDieLabel, saveThreshold, xpToNext } from './character';
import type { SheetData } from './sheet';
import type { DamagePart } from './checks';
import type { RollMod } from './roll-mods';
import { originLabel, type CheckDice } from '../rules/rules';
import { armorEffect, checkPreparations, emptySlots } from './magic';
import { attributeGroups } from './attributes';

export function sheetView(data: SheetData, live?: LiveState) {
  const c = new Character(data, live ?? freshState());
  const cls = c.rules.getClass(c.classId);
  const signed = (n: number) => (n > 0 ? `+${n}` : String(n));
  const gear = equipment(c);
  const armor = armorEffect(cls.magic?.armor, gear.worn?.type, !!(gear.main?.shield || gear.off?.shield));
  return {
    c,
    live: !!live,
    cls,
    title: `Level ${c.level} ${originLabel(c.rules, c.origin, c.data.subtype, c.data.form)} ${cls.name}`,
    xp: `${c.xp} / ${xpToNext(c)}`,
    hitDie: hitDieLabel(c),
    attacks: attackThresholds(c),
    carry: carrying(c),
    gear,
    magic: c.magic.lines(),
    // What stops prepared magic being cast, e.g. "heavy armor" for a wizard.
    magicBlockedBy: armor.blockedBy,
    // The circle of each slot this level hasn't filled yet (spent preparations still fill theirs).
    emptySlots: cls.magic ? emptySlots(checkPreparations(cls.magic.slots, c.level, data.inventory.prepared, armor.penalty)) : [],
    // Every attribute group the rules give, with values (rules.json "attributes").
    groups: attributeGroups(c),
    abilities: c.rules.abilities.map((a) => ({ ...a, score: signed(c.abilities[a.id]), threshold: saveThreshold(c, a.id) })),
    talents: c.rules.skills.map((t) => ({ ...t, threshold: c.talents[t.id], expert: hasExpertise(c, t.id) })),
    // Shared features of the class's kind (every magic-user's) first, then the class's own.
    features: c.rules.classFeatures(cls).filter((f) => f.level <= c.level),
    levels: c.sheet.levels(),
    signed,
    // Rarities print as C/U/R/L to keep the line short.
    circle: (n: number) => (cls.magic?.circleWord === 'Rarity' ? 'CURL'[n - 1] ?? `R${n}` : `${n}${['st', 'nd', 'rd'][n - 1] ?? 'th'}`)
  };
}

// What tapping a value on a rendered card asks to roll.
export type RollRequest =
  | { kind: 'check'; label: string; dice: CheckDice; threshold: number; attack?: boolean; mod?: RollMod }
  | { kind: 'expr'; label: string; expression: string; min?: number }
  | { kind: 'damage'; label: string; parts: DamagePart[] };

export type SheetView = ReturnType<typeof sheetView>;
