// Dual-classing (Compendium 2E p. 284, option module mm-dual-classing; Heph 2026-12-09): a character takes a second
// class during play. It is built on combined classes, as non-human origins are: the sheet's class becomes
// "<first>+<second>", and the second part keeps its own level. Until it catches up with the first, each of its
// levels costs its own track's XP (no multiple) and gives no hit die or save change, only its class's benefits; once
// the two match, the player picks which to train and they alternate, at the combined class's 2x (3x) XP. Saves and
// hit dice always follow the highest class level.

import type { ClassId, Ruleset } from '../rules/rules';
import type { LevelupEntry, SheetData } from './sheet';

export interface Tracks {
  // The class id before dual-classing ("fighter", or a non-human's "fighter+wizard"), and the second class.
  base: ClassId;
  second?: ClassId;
  baseLevel: number;
  secondLevel: number;
  // The character's level: the highest class level (saves, hit dice).
  level: number;
  // The second class has caught up at least once: from then on levels alternate.
  parity: boolean;
}

// Which class an entry levelled: no "class" means the first class.
const ofSecond = (e: LevelupEntry, second?: ClassId) => !!second && e.class === second;

export function tracks(data: Pick<SheetData, 'class'>): Tracks {
  const second = data.class.second;
  const base = second ? data.class.name.split('+').filter((p) => p !== second).join('+') : data.class.name;
  const all = data.class.levelups;
  const secondLevel = all.filter((e) => ofSecond(e, second)).length;
  const baseLevel = all.length - secondLevel;
  const parity = !!second && (secondLevel >= baseLevel || all.some((e) => ofSecond(e, second) && !e.catchup) || all.some((e) => !ofSecond(e, second) && e.class === base));
  return { base, second, baseLevel: Math.max(1, baseLevel), secondLevel, level: Math.max(1, baseLevel, secondLevel), parity };
}

// Which class gains the next level: the first class, the second while it catches up, the lower of the two once they
// alternate, or the player's choice when they are equal.
export function nextTrack(t: Tracks): 'base' | 'second' | 'choose' {
  if (!t.second) return 'base';
  if (!t.parity) return 'second';
  if (t.baseLevel === t.secondLevel) return 'choose';
  return t.baseLevel < t.secondLevel ? 'base' : 'second';
}

// The level of the class a part belongs to ("wizard" in "fighter+wizard"), for its own tables and training.
export function partLevel(t: Tracks, part: ClassId): number {
  return t.second === part ? t.secondLevel : t.baseLevel;
}

// Each class kind at the level of the highest class of that kind, for formulas (me.kindlevel.fighter).
export function kindLevels(rules: Ruleset, t: Tracks): Record<string, number> {
  const out: Record<string, number> = {};
  const add = (id: ClassId, level: number) => {
    const cls = rules.getClass(id);
    for (const p of cls.parts ?? [cls]) out[p.kind] = Math.max(out[p.kind] ?? 0, level);
  };
  add(t.base, t.baseLevel);
  if (t.second && t.secondLevel) add(t.second, t.secondLevel);
  return out;
}

// XP for the next level: a catching-up second class pays its own track; otherwise the combined class's multiple.
export function dualXpToNext(rules: Ruleset, data: Pick<SheetData, 'class'>): number {
  const t = tracks(data);
  const parts = (id: ClassId) => rules.getClass(id).parts?.length ?? 1;
  if (t.second && !t.parity) return (t.secondLevel + 1) * parts(t.second);
  return (t.level + 1) * parts(data.class.name);
}

// Whether this character may take a second class under the rules' "dualclass" (an option's), and which ones.
export function dualChoices(rules: Ruleset, data: Pick<SheetData, 'class' | 'origin'>): ClassId[] {
  const d = rules.dualclass;
  if (!d || data.class.second) return [];
  if (!d.anyOrigin && d.origins && !d.origins.includes(data.origin)) return [];
  const have = new Set(data.class.name.split('+'));
  return rules.classes.filter((c) => !have.has(c.id)).map((c) => c.id);
}
