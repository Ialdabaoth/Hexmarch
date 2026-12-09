import { roll, describe, type Rng } from './dice';
import type { CheckDice, Difficulty } from '../rules/rules';

export interface LogEntry {
  id: string;
  at: string;
  who: string;
  label: string;
  // What was rolled, e.g. "D20 vs. 14+: [15, 11] → 15" or "3d6: 4 + 2 + 6"
  detail: string;
  total: number;
  outcome?: 'success' | 'failure' | 'critical';
  // Easy or hard checks; older entries don't have it.
  difficulty?: Difficulty;
  // Each die rolled, for the 3D dice; older entries don't have it.
  // `tint` marks bonus damage dice by damage type, so they show apart from the base dice.
  dice?: { sides: number; value: number; kept: boolean; tint?: string }[];
  // Damage by type: "9 piercing + 9 thunder". Only damage rolls have it.
  parts?: { amount: number; type: string }[];
}

// One kind of damage in a damage roll. `equal` types take the same amount again
// (a firearm's thunder).
export interface DamagePart {
  expression: string;
  type: string;
  equal?: string[];
  // Bonus dice from magic, shown in their damage type's colours.
  bonus?: boolean;
}

// "9 piercing + 9 thunder"
export function damageLine(e: Pick<LogEntry, 'parts'>): string {
  return (e.parts ?? []).map((p) => `${p.amount} ${p.type}`).join(' + ');
}

// "Sapphire - Easy Save vs. Curse: 15 (success)"
export function headline(e: LogEntry): string {
  return `${rollName(e)}: ${e.total}${e.outcome ? ` (${e.outcome})` : ''}${e.parts?.length ? ` (${damageLine(e)})` : ''}`;
}

// "Sapphire - Easy Save vs. Curse", for the roll log, which styles the result itself.
export function rollName(e: LogEntry): string {
  const diff = e.difficulty && e.difficulty !== 'normal' ? `${e.difficulty[0].toUpperCase()}${e.difficulty.slice(1)} ` : '';
  return `${e.who} - ${diff}${e.label}`;
}

// "(Rolled D20 vs. 11+: [15, 11] → 15)"
export function rolledLine(e: LogEntry): string {
  return `(Rolled ${e.detail.replace(/~~(\d+)~~/g, '($1)')})`;
}

// Easy rolls two dice and keeps the better, hard keeps the worse (p. 10). `dice` gives the rules' own dice for the
// throw (rules.json checks, e.g. 2d6 with 3d6kh2 / 3d6kl2 under an option); without it, one die of `sides`.
export function thresholdCheck(
  opts: { who: string; label: string; sides?: 6 | 20; dice?: CheckDice; threshold: number; difficulty: Difficulty; improvedCritical?: boolean },
  rng: Rng = Math.random
): LogEntry {
  const d: CheckDice = opts.dice ?? { dice: `d${opts.sides ?? 20}`, easier: `2d${opts.sides ?? 20}kh1`, harder: `2d${opts.sides ?? 20}kl1` };
  const expression = (opts.difficulty === 'easy' ? d.easier : opts.difficulty === 'hard' ? d.harder : undefined) ?? d.dice;
  const r = roll(expression, rng);
  const kept = r.total;
  let outcome: LogEntry['outcome'] = kept >= opts.threshold ? 'success' : 'failure';
  // A natural top roll (E9: a 20 on an attack throw), and Improved Critical Hit (p. 13): beat a good enough target by enough.
  const natural = r.groups.flatMap((g) => g.rolls.filter((_, i) => g.kept[i]));
  if (d.critical?.roll !== undefined && natural.reduce((a, b) => a + b, 0) >= d.critical.roll) outcome = 'critical';
  const imp = d.critical?.improved;
  if (opts.improvedCritical && imp && opts.threshold <= imp.target && kept - opts.threshold >= imp.by) outcome = 'critical';
  const dice = r.groups.flatMap((g) => g.rolls.map((value, i) => ({ sides: g.sides, value, kept: g.kept[i] })));
  const shown = dice.length > 1 ? `[${dice.map((x) => (x.kept ? String(x.value) : `~~${x.value}~~`)).join(', ')}] → ${kept}` : String(kept);
  return {
    id: crypto.randomUUID(),
    at: new Date().toISOString(),
    who: opts.who,
    label: opts.label,
    detail: `${d.dice.toUpperCase()} vs. ${opts.threshold}+: ${shown}`,
    total: kept,
    outcome,
    difficulty: opts.difficulty,
    dice
  };
}

// `min` floors the total, e.g. a hit die never gives less than 1 (p. 9).
export function expressionRoll(opts: { who: string; label: string; expression: string; min?: number }, rng: Rng = Math.random): LogEntry {
  const r = roll(opts.expression, rng);
  const floored = opts.min !== undefined && r.total < opts.min;
  return {
    id: crypto.randomUUID(),
    at: new Date().toISOString(),
    who: opts.who,
    label: opts.label,
    detail: `${opts.expression}: ${describe(r)}${floored ? ` (minimum ${opts.min})` : ''}`,
    total: floored ? opts.min! : r.total,
    dice: r.groups.flatMap((g) => g.rolls.map((value, i) => ({ sides: g.sides, value, kept: g.kept[i] })))
  };
}

// Rolls each kind of damage separately so the result can say how much of each.
export function damageRoll(opts: { who: string; label: string; parts: DamagePart[] }, rng: Rng = Math.random): LogEntry {
  const rolled = opts.parts.map((p) => ({ part: p, r: roll(p.expression, rng) }));
  // Amounts of the same type add up: "12 slashing", not "5 slashing + 7 slashing".
  const parts: { amount: number; type: string }[] = [];
  for (const { part, r } of rolled)
    for (const type of [part.type, ...(part.equal ?? [])]) {
      const same = parts.find((p) => p.type === type);
      if (same) same.amount += r.total;
      else parts.push({ amount: r.total, type });
    }
  return {
    id: crypto.randomUUID(),
    at: new Date().toISOString(),
    who: opts.who,
    label: opts.label,
    detail: rolled.map(({ part, r }) => `${part.expression} ${part.type}: ${describe(r)}`).join('; '),
    total: parts.reduce((s, p) => s + p.amount, 0),
    parts,
    dice: rolled.flatMap(({ part, r }) =>
      r.groups.flatMap((g) => g.rolls.map((value, i) => ({ sides: g.sides, value, kept: g.kept[i], ...(part.bonus ? { tint: part.type } : {}) })))
    )
  };
}
