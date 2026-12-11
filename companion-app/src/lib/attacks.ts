// The attacks a character can make (rules.json "attacks", Heph 2026-12-11: "make this even more generic"): the rules
// module lists patterns over the slots, and every pattern whose "when" holds is an attack. The app only works the
// patterns out; which weapons strike together, how far, and with what damage are the module's.
import type { Ruleset } from '../rules/rules';

export interface Attack {
  id: string;
  // The slots whose things it attacks with, in order (the first is the one whose magic counts).
  uses: string[];
  // The rules' named formula giving its attack throw ("melee"), or "".
  throw: string;
  from: number;
  to: number;
  // What the rules call the distance ("adjacent", "2-3 paces", "range 10").
  band: string;
  // Dice with {<slot id>} for that slot's weapon's own damage and {unarmed} (gear.ts weaponDamage fills them).
  damage: string;
  notes: Record<string, string>;
}

// slots = what fills each slot (gear.ts slotContents: the slot's thing, or false); the patterns read them by id.
export function attackPatterns(rules: Ruleset, me: Record<string, unknown>, slots: Record<string, unknown>): Attack[] {
  const out: Attack[] = [];
  for (const p of rules.attacks.patterns ?? []) {
    try {
      if (p.when && !rules.value(p.when, me, slots)) continue;
      const from = p.from ? Number(rules.value(p.from, me, slots)) : 1;
      const to = p.to ? Number(rules.value(p.to, me, slots)) : from;
      if (!(to >= from)) continue;
      const thr = p.throw ? String(rules.value(p.throw, me, slots) ?? '') : '';
      out.push({ id: p.id, uses: p.uses ?? [], throw: thr, from, to, band: rules.band({ from, to, throw: thr }), damage: p.damage, notes: p.notes ?? {} });
    } catch {
      // A pattern that can't be worked out for this character (a field it needs is missing) isn't an attack.
    }
  }
  return out;
}

// The dice tokens an attack's damage can use: each slot that holds weapons, and "unarmed".
export function damageTokens(rules: Ruleset): string[] {
  return [...rules.handSlots.map((s) => s.id), 'unarmed'];
}
