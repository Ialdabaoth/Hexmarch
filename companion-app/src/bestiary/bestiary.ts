// Bestiary files: animals, monsters and fair folk with their printed stat blocks and the
// page they're on. Beast companions and the referee's browser both read them. Sheets
// point into them with references like "mm:giant-rat", as they do for equipment.

import { roll, type Rng } from '../lib/dice';
import type { Ruleset } from '../rules/rules';

// Every module's bestiary file (modules/<module>/bestiary.json); each says which rulesets it is for.
const FILES = import.meta.glob<BestiaryFile>('../../../modules/*/bestiary.json', { eager: true, import: 'default' });

// A save by its lower-case name, as the rules' abilities name them (E9 "death").
export type SaveKind = string;
// The rules' ability ids.
export type AbilityKey = string;
// A creature's kind, as its bestiary file names it ("animal", "fey beast"): the files say which kinds there are.
export type MonsterKind = string;

export interface Monster {
  id: string;
  name: string;
  kind: MonsterKind;
  page?: number;
  // Hit dice as the book prints them: a number, or [min, max] for a range.
  level?: number | [number, number];
  size: string;
  movement: string;
  armor: string;
  // Hit points as printed, e.g. "(3d6+6)x2" or "per hd".
  hp: string;
  attacks: string;
  // Saving throw targets ("Death 15+" is 15); missing where the book gives none.
  saves?: Partial<Record<SaveKind, number>>;
  // Ability adjustments for animals and fey beasts, as the stat block prints them.
  adjustments?: Record<AbilityKey, number>;
  // The book's behaviour line for animals and fey beasts ("1 wary, 2-5 indifferent, 6 aggressive").
  behavior?: string;
  // Ability adjustments as text, for the undead and mortal races.
  abilities?: string;
  feat?: string;
  summary: string;
}

export interface BestiaryFile {
  format: 'hexmarch-bestiary';
  version: number;
  id: string;
  name: string;
  // Rulesets this file is meant for.
  rules: string[];
  monsters: Monster[];
}

export type WithRef<T> = T & { ref: string };

export class Bestiary {
  private byRef = new Map<string, WithRef<Monster>>();

  constructor(readonly files: BestiaryFile[]) {
    for (const f of files) {
      for (const m of f.monsters) {
        const ref = `${f.id}:${m.id}`;
        // The first file wins on a reference, as in the equipment files.
        if (!this.byRef.has(ref)) this.byRef.set(ref, { ...m, ref });
      }
    }
  }

  get(ref: string): WithRef<Monster> | undefined {
    return this.byRef.get(ref);
  }

  list(): WithRef<Monster>[] {
    return [...this.byRef.values()];
  }

  // The creatures of the files meant for a ruleset.
  forRules(rules: Ruleset): WithRef<Monster>[] {
    const ids = new Set(this.files.filter((f) => f.rules?.includes(rules.id)).map((f) => f.id));
    return this.list().filter((m) => ids.has(m.ref.slice(0, m.ref.indexOf(':'))));
  }

  // The kinds there are, in the order the files first use them.
  kinds(rules: Ruleset): string[] {
    return [...new Set(this.forRules(rules).map((m) => m.kind))];
  }

  // Creatures of the ruleset's companion kinds (rules.json bestiary.companions) with a fixed level: the ones a
  // character can keep as a beast companion.
  companions(rules: Ruleset): WithRef<Monster>[] {
    const kinds = rules.bestiary.companions?.kinds ?? [];
    return this.forRules(rules).filter((m) => kinds.includes(m.kind) && typeof m.level === 'number');
  }
}

export const BESTIARY = new Bestiary(Object.keys(FILES).sort().map((p) => FILES[p]));

// Huge creatures don't fit an index card: they print as a whole page (Heph 2026-12-08). The ruleset says which
// kinds and sizes are huge (rules.json bestiary.huge).
export function isHuge(m: Monster, rules: Ruleset): boolean {
  const h = rules.bestiary.huge ?? {};
  return (h.kinds ?? []).includes(m.kind) || (h.sizes ?? []).some((s) => m.size?.toLowerCase().startsWith(s.toLowerCase()));
}

// Whether an attack line has a ranged attack: one of the ruleset's words (rules.json bestiary.ranged) starts a word in it.
export function isRanged(attacks: string, rules: Ruleset): boolean {
  const words = rules.bestiary.ranged ?? [];
  const esc = (w: string) => w.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  return words.length > 0 && new RegExp(`\\b(?:${words.map(esc).join('|')})`, 'i').test(attacks);
}

// The level as one number: a range counts from its low end.
export function levelOf(m: Monster): number | undefined {
  if (typeof m.level === 'number') return m.level;
  return m.level?.[0];
}

// The hit points a monster rolls from its printed formula: "(3d6+6)x2", "7d6÷2", "4d6+8",
// "6d6 + 5 SP". Structure points ("SP") are not hit points, so they're left out.
export function rollHp(formula: string, rng: Rng = Math.random): number {
  const f = formula.replace(/[[\]]/g, '').replace(/\s*\+?\s*\d+\s*SP\s*$/, '').replace(/\s+/g, '').trim();
  const m = f.match(/^\(?([^()x÷]+)\)?(?:x(\d+)|÷(\d+))?$/);
  if (!m) return 1;
  let total = roll(m[1], rng).total;
  if (m[2]) total *= Number(m[2]);
  if (m[3]) total = Math.floor(total / Number(m[3]));
  return Math.max(1, total);
}
