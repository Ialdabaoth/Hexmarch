// What a roll button on a layout asks for (SHEET_LAYOUT.md): the Companion's own checks (attack, damage, dice), or a
// check the rules name, rolled on the attribute whose id the button's key gives. Shared by the card and the screen sheet.
import { checkRoll } from '../attributes';
import { damageRoll, expressionRoll, thresholdCheck, type LogEntry } from '../checks';
import type { Character } from '../character';
import type { RollRequest, SheetView } from '../render';
import { modName, type RollMod } from '../roll-mods';
import type { Check } from './parse';
import type { RollModifiers, Ruleset } from '../../rules/rules';

export function layoutRoll(v: SheetView, check: Check, value: unknown, o: { label?: string; min?: number; mod?: RollMod }): RollRequest | undefined {
  const mod = o.mod;
  if (check === 'attack') {
    return typeof value === 'number' ? { kind: 'check', label: o.label ?? 'Attack', dice: v.c.rules.throwDice('attack'), threshold: value, attack: true, mod } : undefined;
  }
  if (check === 'damage') {
    // key "main" (or none) = the first attack; a number = that attack (d.strikes ids).
    const a = v.gear.attacks[typeof value === 'number' ? value : 0] ?? v.gear.attacks[0];
    const name = [a.main?.name ?? 'Unarmed', a.off?.name].filter(Boolean).join(' + ');
    return { kind: 'damage', label: `${name} damage${v.gear.attacks.length > 1 && a.band ? ` (${a.band})` : ''}`, parts: a.damageParts };
  }
  if (check === 'dice') return { kind: 'expr', label: o.label ?? String(value), expression: String(value), ...(o.min !== undefined ? { min: o.min } : {}) };
  const a = v.groups.flatMap((g) => g.items).find((x) => x.id === value);
  const r = a && checkRoll(v.c.rules.checks[check], o.label ?? a.label, a.value, mod);
  return r && r.kind === 'expr' && o.label ? { ...r, label: modName(mod) ? `${o.label} (${modName(mod)})` : o.label } : r;
}

// What holding a layout's roll button offers: the rules' modifiers for a check they define (damage and plain dice
// have none, so holding them is a plain roll).
export function layoutMods(rules: Ruleset, check: Check): RollModifiers {
  return rules.checks[check] ? rules.modifiers(check) : {};
}

// The roll log entry for a request, rolled for a character (Improved Critical Hits from its class).
export function rollEntry(c: Character, r: RollRequest): LogEntry {
  if (r.kind === 'check') {
    return thresholdCheck({ who: c.name, label: r.label, dice: r.dice, threshold: r.threshold, mod: r.mod, improvedCritical: r.attack && c.rules.getClass(c.classId).improvedCritical });
  }
  if (r.kind === 'damage') return damageRoll({ who: c.name, label: r.label, parts: r.parts });
  return expressionRoll({ who: c.name, label: r.label, expression: r.expression, min: r.min });
}
