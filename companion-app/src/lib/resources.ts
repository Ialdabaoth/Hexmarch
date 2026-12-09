// Character resources (MMRPG modules/CHARACTER_MODEL.md section 4): the lists a class keeps (a spellbook) and the
// pools it fills from them and spends (prepared spells). The rules name and size them; the app only fits, spends
// and refreshes. Heph 2026-12-09: nothing about circles, books or armor is the app's own.

import type { CharacterClass, ClassResources, RankDef, ResourceList, ResourcePool, Ruleset } from '../rules/rules';

export interface SlotCheck {
  // Slots allowed of each rank at this level; index 0 is the lowest rank.
  allowed: number[];
  // The highest rank this level can hold.
  maxCircle: number;
  // Indexes into the entries that don't fit the level's slots.
  over: number[];
  // Slots of each rank still empty once the entries are placed.
  free: number[];
}

// The row of a by-level table for this level (row 0 is level 1; past the end, the last row).
export function atLevel<T>(table: T[], level: number): T | undefined {
  return table[Math.min(Math.max(level, 1), table.length) - 1];
}

// Fit entries into a slots pool's row for the level. `holds: "lower"` lets a slot take an entry of its rank or any
// lower one (E9); "same" only its own. `penalty` is taken off each rank's slots (a wizard in light armor).
export function checkPreparations(table: number[][], level: number, prepared: { circle: number }[], penalty: number[] = [], holds: 'lower' | 'same' = 'lower'): SlotCheck {
  const row = atLevel(table, level) ?? [];
  const allowed = row.map((n, k) => Math.max(0, n - (penalty[k] ?? 0)));
  const free = [...allowed];
  const over: number[] = [];
  // Place the highest ranks first, each into the lowest free slot that can hold it.
  const order = prepared.map((p, i) => ({ circle: p.circle, i })).sort((a, b) => b.circle - a.circle);
  for (const { circle, i } of order) {
    const slot = free.findIndex((n, k) => n > 0 && (holds === 'same' ? k + 1 === circle : k + 1 >= circle));
    if (slot < 0) over.push(i);
    else free[slot]--;
  }
  const maxCircle = allowed.reduce((m, n, k) => (n > 0 ? k + 1 : m), 0);
  return { allowed, maxCircle, over: over.sort((a, b) => a - b), free };
}

// The rank of each empty slot, lowest first, for showing blank preparations.
export function emptySlots(check: SlotCheck): number[] {
  return check.free.flatMap((n, k) => Array<number>(n).fill(k + 1));
}

// Entries in rank order, lowest first, keeping each one's index in the sheet's list.
// Equal ranks stay in the order they were added.
export function byCircle<T extends { circle: number }>(list: T[]): { entry: T; i: number }[] {
  return list.map((entry, i) => ({ entry, i })).sort((a, b) => a.entry.circle - b.entry.circle || a.i - b.i);
}

// How many a list may hold at this level; null means any number, undefined that the rules set no limit.
export function listLimit(list: ResourceList, level: number): number | null | undefined {
  return list.size ? (atLevel(list.size, level) ?? null) : undefined;
}

// What the character has on that a pool's effects look at: worn armor's type, and held things (a shield).
export interface Wearing {
  armor?: { type?: string; name?: string };
  held: { shield?: boolean; name?: string }[];
}

// What a class's resource effects do to a pool now: slots taken off each rank, and what stops it being spent
// (named by the item, e.g. "Chain mail"). An effect's "armor" condition matches the worn armor's type, or
// "shield" for a held shield.
export function poolEffect(res: ClassResources | undefined, pool: string, on: Wearing): { penalty: number[]; blockedBy?: string; lessened: boolean } {
  let penalty: number[] = [];
  let blockedBy: string | undefined;
  for (const e of res?.effects ?? []) {
    if ((e.pool ?? e.block) !== pool) continue;
    const by = e.when?.armor ? matchArmor(e.when.armor, on) : '';
    if (by === undefined) continue;
    if (e.block) blockedBy ??= by || pool;
    if (e.less) penalty = e.less.map((n, k) => n + (penalty[k] ?? 0)).concat(penalty.slice(e.less.length));
  }
  return { penalty, blockedBy, lessened: penalty.some((n) => n > 0) };
}

// The name of what meets an armor condition, or undefined when nothing does.
function matchArmor(types: string[], on: Wearing): string | undefined {
  if (on.armor?.type && types.includes(on.armor.type)) return on.armor.name ?? on.armor.type;
  const shield = types.includes('shield') ? on.held.find((h) => h.shield) : undefined;
  return shield ? (shield.name ?? 'shield') : undefined;
}

// A class's prepared magic as the sheet keeps it today: its first list is the sheet's "book" and the first slots
// pool filled from it is "prepared" (CHARACTER_MODEL 4.6 moves sheets to keys by id in a later slice).
export interface Prepared {
  res: ClassResources;
  list: ResourceList;
  pool: ResourcePool;
  // The class part the resources belong to, whose level sizes the pool (dual-classing).
  owner: string;
}
export function preparedOf(cls: CharacterClass): Prepared | undefined {
  const owner = (cls.parts ?? [cls]).find((p) => p.resources) ?? cls;
  const res = owner.resources;
  const pool = res?.pools?.find((p) => p.kind === 'slots' && p.from);
  const list = pool && res?.lists?.find((l) => l.id === pool.from);
  return res && pool && list ? { res, list, pool, owner: owner.id } : undefined;
}

// A rank's values, names and short names (rules.json "ranks"); a rank the rules don't declare counts 1, 2, 3.
export function rankOf(rules: Ruleset, id: string | undefined): Required<Pick<RankDef, 'names' | 'short'>> & RankDef {
  const r = (id && rules.ranks[id]) || {};
  const names = r.names ?? [];
  return { ...r, names, short: r.short ?? names };
}
export function rankName(rules: Ruleset, id: string | undefined, n: number): string {
  return rankOf(rules, id).names[n - 1] ?? String(n);
}
export function rankShort(rules: Ruleset, id: string | undefined, n: number): string {
  return rankOf(rules, id).short[n - 1] ?? String(n);
}
// Every value of a rank, as numbers from 1 (the sheet stores a rank by its place on the scale).
export function rankValues(rules: Ruleset, id: string | undefined): number[] {
  const r = rankOf(rules, id);
  const n = r.values?.length ?? r.names.length;
  return Array.from({ length: Math.max(n, 1) }, (_, i) => i + 1);
}
