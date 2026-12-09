// Roll modifiers from the rules (rules.json "modifiers", CHARACTER_MODEL.md section 2.1). The app knows only that a
// tap is a plain roll and a hold offers the rules' choices: a step of the spectrum (slide) or checkboxes (pick).
// Everything a choice does, and its name, comes from the rules.

import type { CheckDice, RollModifiers, RollStep } from '../rules/rules';

// What a hold chose: a spectrum step (none = the plain middle), a number to add, and the names to log.
export interface RollMod {
  step?: string;
  add?: number;
  names?: string[];
}

export const PLAIN: RollMod = {};

// The plain middle of the spectrum.
function middle(m: RollModifiers): number {
  return Math.floor(((m.spectrum?.length ?? 1) - 1) / 2);
}

// A step's place from the middle, + toward the best end; a step the spectrum doesn't have counts as the middle.
export function offset(m: RollModifiers, step: string | undefined): number {
  const i = step ? (m.spectrum ?? []).findIndex((s) => s.id === step) : -1;
  return i < 0 ? 0 : i - middle(m);
}

// The step `n` places from the middle, held at either end.
function stepAt(m: RollModifiers, n: number): RollStep | undefined {
  const s = m.spectrum ?? [];
  return s.length ? s[Math.max(0, Math.min(s.length - 1, middle(m) + n))] : undefined;
}

// One step of the spectrum, as a hold on it would give: its own add, and its name unless it is the plain middle.
export function stepMod(m: RollModifiers, step: string | undefined): RollMod {
  const n = offset(m, step);
  const s = stepAt(m, n);
  if (!s || n === 0) return s?.add ? { add: s.add } : {};
  return { step: s.id, ...(s.add ? { add: s.add } : {}), names: [s.label] };
}

// The worst step of the spectrum (what a rule falls back to when it names none).
export function worst(m: RollModifiers): RollMod {
  return stepMod(m, m.spectrum?.[0]?.id);
}

// The picks ticked together: their adds sum, and their steps move along the spectrum and cancel (E9 easy + hard).
export function picksMod(m: RollModifiers, ids: string[]): RollMod {
  const picks = (m.picks ?? []).filter((p) => ids.includes(p.id));
  const n = picks.reduce((a, p) => a + (p.step ?? 0), 0);
  const s = stepMod(m, stepAt(m, n)?.id);
  const add = picks.reduce((a, p) => a + (p.add ?? 0), s.add ?? 0);
  const names = picks.map((p) => p.label);
  return { ...(s.step ? { step: s.step } : {}), ...(add ? { add } : {}), ...(names.length ? { names } : {}) };
}

// A rule's own modifier and the player's on top: steps move together along the spectrum, adds sum.
export function combine(m: RollModifiers, base: RollMod, extra: RollMod): RollMod {
  const s = stepMod(m, stepAt(m, offset(m, base.step) + offset(m, extra.step))?.id);
  const stepAdd = (x: RollMod) => stepAt(m, offset(m, x.step))?.add ?? 0;
  const add = (base.add ?? 0) - stepAdd(base) + (extra.add ?? 0) - stepAdd(extra) + (s.add ?? 0);
  const names = [...(s.names ?? []), ...[...(base.names ?? []), ...(extra.names ?? [])].filter((x) => !(m.spectrum ?? []).some((t) => t.label === x))];
  return { ...(s.step ? { step: s.step } : {}), ...(add ? { add } : {}), ...(names.length ? { names } : {}) };
}

// The dice a check rolls at a modifier's step.
export function diceAt(d: CheckDice, mod: RollMod): string {
  return (mod.step && d.spectrum?.[mod.step]) || d.dice;
}

// "Easy", "Cover, Light", for the roll log.
export function modName(mod: RollMod | undefined): string {
  return mod?.names?.join(', ') ?? '';
}
