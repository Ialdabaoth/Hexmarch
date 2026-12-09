// What a roll button on a layout asks for (SHEET_LAYOUT.md): the Companion's own checks (attack, damage, dice), or a
// check the rules name, rolled on the attribute whose id the button's key gives. Shared by the card and the screen sheet.
import { checkRoll } from '../attributes';
import { damageRoll, expressionRoll, thresholdCheck, type LogEntry } from '../checks';
import type { Character } from '../character';
import type { RollRequest, SheetView } from '../render';
import type { Difficulty } from '../../rules/rules';
import type { Check } from './parse';

export function layoutRoll(v: SheetView, check: Check, value: unknown, o: { label?: string; min?: number; difficulty?: Difficulty }): RollRequest | undefined {
  const difficulty = o.difficulty;
  if (check === 'attack') {
    return typeof value === 'number' ? { kind: 'check', label: o.label ?? 'Attack', dice: v.c.rules.throwDice('attack'), threshold: value, attack: true, difficulty } : undefined;
  }
  if (check === 'damage') return { kind: 'damage', label: `${v.gear.main?.name ?? 'Unarmed'} damage`, parts: v.gear.damageParts };
  if (check === 'dice') return { kind: 'expr', label: o.label ?? String(value), expression: String(value), ...(o.min !== undefined ? { min: o.min } : {}) };
  const a = v.groups.flatMap((g) => g.items).find((x) => x.id === value);
  const r = a && checkRoll(v.c.rules.checks[check], o.label ?? a.label, a.value, difficulty);
  return r && r.kind === 'expr' && o.label ? { ...r, label: o.label } : r;
}

// The roll log entry for a request, rolled for a character (Improved Critical Hits from its class).
export function rollEntry(c: Character, r: RollRequest): LogEntry {
  if (r.kind === 'check') {
    return thresholdCheck({ who: c.name, label: r.label, dice: r.dice, threshold: r.threshold, difficulty: r.difficulty ?? 'normal', improvedCritical: r.attack && c.rules.getClass(c.classId).improvedCritical });
  }
  if (r.kind === 'damage') return damageRoll({ who: c.name, label: r.label, parts: r.parts });
  return expressionRoll({ who: c.name, label: r.label, expression: r.expression, min: r.min });
}
