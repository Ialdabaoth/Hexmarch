// Character resources (MMRPG modules/CHARACTER_MODEL.md section 4): the lists a class keeps (a spellbook) and the
// pools it fills from them and spends (prepared spells). The rules name and size them; the app only fits, spends
// and refreshes. Heph 2026-12-09: nothing about circles, books or armor is the app's own.

import type { CharacterClass, ClassResources, RankDef, ResourceList, ResourcePool, Ruleset } from '../rules/rules';
import type { BookEntry, Preparation } from './sheet';
import { magicLevels, resolveItem, resolveMagic } from '../equipment/equipment';
import type { CarriedItem } from './gear';

// What a character holds of each list and pool, by its id (CHARACTER_MODEL 4.6): a list's entries, a slots pool's
// preparations, a counter's uses. A free pool keeps nothing.
export interface Counter {
  used: number;
}
export type Holding = BookEntry[] | Preparation[] | Counter;
export type Holdings = Record<string, Holding>;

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

// A class's resources and the class part they belong to, whose level sizes them (dual-classing).
export function resourcesOf(cls: CharacterClass): { res: ClassResources; owner: string } | undefined {
  const owner = (cls.parts ?? [cls]).find((p) => p.resources) ?? cls;
  return owner.resources ? { res: owner.resources, owner: owner.id } : undefined;
}

// Give the sheet a place for every list and pool the class has that it doesn't hold yet (a new character, or a
// second class taken in play). What it already holds stays, even for a class it no longer has.
export function ensureHoldings(cls: CharacterClass, held: Holdings): Holdings {
  const res = resourcesOf(cls)?.res;
  for (const l of res?.lists ?? []) if (!l.all && l.in !== 'item') held[l.id] ??= [];
  for (const p of res?.pools ?? []) {
    if (p.kind === 'slots') held[p.id] ??= [];
    else if (p.kind === 'counter') held[p.id] ??= { used: 0 };
  }
  return held;
}

// A list's entries or a slots pool's preparations; empty when the sheet holds none.
export function entriesOf<T extends BookEntry = BookEntry>(held: Holdings, id: string): T[] {
  const h = held[id];
  return Array.isArray(h) ? (h as T[]) : [];
}

// A list's entries: what the sheet holds, or for a list known whole ("all"), every catalog entry it holds, lowest
// rank first, at its lowest rank.
// A list kept in items is everything written in the books the character carries.
export function listEntries(rules: Ruleset, list: ResourceList, data: { resources: Holdings; inventory: { items: CarriedItem[] } }): BookEntry[] {
  if (list.in === 'item') return holdersOf(list, data.inventory.items).flatMap((i) => i.entries ?? []);
  if (!list.all) return entriesOf(data.resources, list.id);
  return catalogOf(rules, list).map((m) => ({ ref: m.ref, magic: m.name, circle: m.levels[0] }));
}

// The carried items a list is kept in: those whose equipment entry "holds" its id (a wizard's spellbooks).
export function holdersOf(list: ResourceList, items: CarriedItem[]): CarriedItem[] {
  return list.in === 'item' ? items.filter((i) => resolveItem(i.ref)?.holds === list.id) : [];
}

// What the equipment files offer a list, with the ranks each entry can be had at, lowest first.
export function catalogOf(rules: Ruleset, list: ResourceList) {
  const { tags, except } = list.holds ?? {};
  return rules.equipment
    .magicOf(list.holds?.system)
    .filter((m) => (!tags || tags.includes(m.tags?.[0] ?? '')) && !except?.includes(m.tags?.[0] ?? ''))
    .map((m) => ({ ...m, levels: magicLevels(m, rules.magicSystem(m.system)) }))
    .filter((m) => m.levels.length)
    .sort((a, b) => a.levels[0] - b.levels[0] || a.name.localeCompare(b.name));
}

// The tags a "prepares": "tag" pool can be prepared with: the first tag of each entry of its list, in book order.
export function prepTags(rules: Ruleset, list: ResourceList, pool?: ResourcePool): string[] {
  if (pool?.tags) return pool.tags;
  return [...new Set(catalogOf(rules, list).map((m) => m.tags?.[0]).filter((t): t is string => !!t))].sort();
}

// What a slot prepared with a tag can cast: entries of the list whose first tag is the slot's, at its rank or lower.
// A pool's "borrow" lets entries of other first tags use the slot too (2E Beast glamours from any talisman).
export function castableWith(rules: Ruleset, list: ResourceList, slot: { tag?: string; circle: number }, pool?: ResourcePool): BookEntry[] {
  const fits = (first: string | undefined) => {
    if (first === slot.tag) return true;
    const b = first ? pool?.borrow?.[first] : undefined;
    return b === '*' || (Array.isArray(b) && !!slot.tag && b.includes(slot.tag));
  };
  return catalogOf(rules, list)
    .filter((m) => fits(m.tags?.[0]) && m.levels[0] <= slot.circle)
    .map((m) => ({ ref: m.ref, magic: m.name, circle: m.levels[0] }));
}

// What a slot holding an entry can be spent on besides it (pool "alsofor"): entries whose first tag is one of the
// tags ("{me.domain}" read from the character), at the slot's rank or lower, unless the slot holds an entry of the
// tag opposed to the character's own (2E priest: domain and Common miracles from any strip not of the opposing domain).
export function alsoCastable(rules: Ruleset, list: ResourceList, pool: ResourcePool, slot: { ref?: string; circle: number }, me: Record<string, unknown>): BookEntry[] {
  const a = pool.alsofor;
  if (!a) return [];
  const tags = a.tags.map((t) => t.replace(/\{me\.([\w-]+)\}/g, (_, k) => String(me[k] ?? ''))).filter(Boolean);
  const opposed = tags[0] ? a.opposes?.[tags[0]] : undefined;
  const heldTag = resolveMagic(slot.ref)?.tags?.[0];
  if (opposed && heldTag === opposed) return [];
  return catalogOf(rules, list)
    .filter((m) => tags.includes(m.tags?.[0] ?? '') && m.levels[0] <= slot.circle && m.ref !== slot.ref)
    .map((m) => ({ ref: m.ref, magic: m.name, circle: m.levels[0] }));
}

// A counter pool's uses so far (read only; setUsed changes it).
export function usedOf(held: Holdings, id: string): number {
  const h = held[id];
  return h && !Array.isArray(h) ? h.used : 0;
}
export function setUsed(held: Holdings, id: string, used: number) {
  const h = held[id];
  if (h && !Array.isArray(h)) h.used = Math.max(0, used);
  else held[id] = { used: Math.max(0, used) };
}

// How many a counter holds at this level, less what effects take off.
export function counterMax(pool: ResourcePool, level: number, less = 0): number {
  const max = Array.isArray(pool.max) ? (atLevel(pool.max, level) ?? 0) : (pool.max ?? 0);
  return Math.max(0, max - less);
}

// What spending an entry of this rank costs a counter: the rules' cost map, keyed by the rank's value; 1 by default.
export function costOf(rules: Ruleset, pool: ResourcePool, rank: number): number {
  if (!pool.cost) return 1;
  const value = rankOf(rules, pool.cost.rank ?? pool.rank).values?.[rank - 1] ?? rank;
  return pool.cost.map[String(value)] ?? 1;
}

// The pools a rules event brings back (E9's rest): spent slots are made again and counters filled. The labels of
// those that changed.
export function refreshPools(cls: CharacterClass, held: Holdings, event: string): string[] {
  const done: string[] = [];
  for (const p of resourcesOf(cls)?.res.pools ?? []) {
    if (p.refresh !== event) continue;
    if (p.kind === 'slots') {
      const spent = entriesOf<Preparation>(held, p.id).filter((e) => e.spent);
      for (const e of spent) e.spent = false;
      if (spent.length) done.push(p.label);
    } else if (p.kind === 'counter' && usedOf(held, p.id)) {
      setUsed(held, p.id, 0);
      done.push(p.label);
    }
  }
  return done;
}

// A class's prepared magic: the first slots pool that is filled from a list, and that list.
export interface Prepared {
  res: ClassResources;
  list: ResourceList;
  pool: ResourcePool;
  // The class part the resources belong to, whose level sizes the pool (dual-classing).
  owner: string;
}
export function preparedOf(cls: CharacterClass): Prepared | undefined {
  const found = resourcesOf(cls);
  const pool = found?.res.pools?.find((p) => p.kind === 'slots' && p.from);
  const list = pool && found?.res.lists?.find((l) => l.id === pool.from);
  return found && pool && list ? { res: found.res, list, pool, owner: found.owner } : undefined;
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
