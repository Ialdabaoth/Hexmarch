// Using something from a pool (CHARACTER_MODEL 4.4): the pool's "use" procedure, if the rules give one, runs
// with what is being used, and its rolls go to the roll log. Heph 2026-12-10: "For using prepared magics, we need a
// customizable procedure (since different games will have different rules)". Without one, using just spends.

import type { ResourcePool, Ruleset } from '../rules/rules';
import { hasProcedure, runProcedure, type ProcedureEntry } from '../rules/procedures';
import { rollDie } from './dice';
import type { LogEntry } from './checks';

export interface Used {
  magic: string;
  ref?: string;
  circle: number;
  tag?: string;
}

export interface UseResult {
  // False when the procedure answered {"spend": false}: the slot stays ready.
  spend: boolean;
  // The procedure's roll log entry; none when the pool has no "use" procedure.
  log?: LogEntry;
  run?: ProcedureEntry;
}

export function usePool(rules: Ruleset, who: string, pool: ResourcePool, used: Used, level: number, rng: (sides: number) => number = (s) => rollDie(s)): UseResult {
  if (!pool.use) return { spend: true };
  const label = `${pool.label}: ${used.magic || 'unnamed'}`;
  if (!hasProcedure(rules.procedures, pool.use)) {
    return { spend: true, log: logOf(who, label, `The rules have no "${pool.use}" procedure.`, 0) };
  }
  const run = runProcedure(rules.procedures, pool.use, rng, { magic: used.magic, ref: used.ref ?? '', circle: used.circle, tag: used.tag ?? '', pool: pool.label, level });
  const result = run.result as { spend?: unknown } | undefined;
  const detail = [...run.rolls.map((r) => `${r.label ?? r.roll} ${r.total}`), ...run.text, ...run.warnings].join('; ');
  const last = run.rolls[run.rolls.length - 1];
  return { spend: !(result && typeof result === 'object' && result.spend === false), run, log: logOf(who, label, detail, last?.total ?? 0) };
}

function logOf(who: string, label: string, detail: string, total: number): LogEntry {
  return { id: crypto.randomUUID(), at: new Date().toISOString(), who, label, detail, total };
}
