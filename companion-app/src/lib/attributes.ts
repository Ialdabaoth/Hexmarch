// A character's attributes as the rules group them (rules.json "attributes", CHARACTER_MODEL.md): every group with
// its items' values, for the sheet screen and layouts, and the roll a tap on one makes (rules.json "checks"). Nothing
// here knows E9: the group ids the E9 engine still keeps its own numbers for come from rules.ts ENGINE.
import { hasExpertise, saveThreshold, talentThreshold, type Character } from './character';
import { ENGINE, type AbilityId, type AttributeGroup, type CheckDef, type Difficulty, type TalentId } from '../rules/rules';
import type { RollRequest } from './render';

export interface AttributeView {
  id: string;
  label: string;
  short: string;
  hint: string;
  value: number | string | boolean;
  // How the value reads: "+2" for a score, "11+" for a target.
  shown: string;
  check?: string;
  // The class names it among its expertise (an easy roll for it).
  expert: boolean;
  // Each declared field's item in its own group ({save: {id: "death", label: "Death", value: 11}}).
  ref: Record<string, { id: string; label: string; short: string; value: unknown; shown: string }>;
  [field: string]: unknown;
}
export interface GroupView {
  group: string;
  label: string;
  type: AttributeGroup['type'];
  check?: string;
  // The check's dice ("d20"), for a heading.
  dice?: string;
  items: AttributeView[];
  // A declared field whose group comes earlier: the sheet lays this group out in columns by it (skills by ability).
  by?: string;
}

const signed = (n: number) => (n > 0 ? `+${n}` : String(n));
export const shownAs = (type: AttributeGroup['type'], v: unknown): string =>
  typeof v === 'number' ? (type === 'target' ? `${v}+` : type === 'score' ? signed(v) : String(v)) : typeof v === 'boolean' ? (v ? '✓' : '') : String(v ?? '');

export function attributeGroups(c: Character): GroupView[] {
  const rules = c.rules;
  const groups = rules.attributes;
  const me: Record<string, unknown> = { level: c.level, class: c.classId };
  const values = new Map<string, unknown>();
  // Recorded values first (the E9 engine keeps abilities and skills), then derived ones in group order.
  for (const g of groups) {
    for (const it of g.items) {
      let v: unknown;
      if (g.group === ENGINE.abilities) v = c.abilities[it.id as AbilityId];
      else if (g.group === ENGINE.skills) v = talentThreshold(c, it.id as TalentId);
      else if (!g.derived) v = (c.data as unknown as { attributes?: Record<string, unknown> }).attributes?.[it.id] ?? (g.range ? g.range[0] : 0);
      if (v !== undefined) { values.set(it.id, v); me[it.id] = v; }
    }
  }
  for (const g of groups.filter((x) => x.derived)) {
    for (const it of g.items) {
      const v = g.group === ENGINE.saves && typeof it.ability === 'string' ? saveThreshold(c, it.ability as AbilityId) : rules.derived(g.group, it.id, me);
      values.set(it.id, v);
      me[it.id] = v;
    }
  }
  const itemOf = new Map(groups.flatMap((g) => g.items.map((it) => [it.id, { it, g }] as const)));
  return groups.map((g, gi) => {
    const fields = g.fields ?? {};
    const by = Object.entries(fields).find(([, target]) => groups.findIndex((x) => x.group === target) < gi)?.[0];
    return {
      group: g.group,
      label: g.label,
      type: g.type,
      ...(g.check ? { check: g.check, dice: rules.checks[g.check]?.dice } : {}),
      ...(by ? { by } : {}),
      items: g.items.map((it) => {
        const value = values.get(it.id) as AttributeView['value'];
        const ref: AttributeView['ref'] = {};
        for (const field of Object.keys(fields)) {
          const o = itemOf.get(String(it[field]));
          if (o) ref[field] = { id: o.it.id, label: o.it.label, short: o.it.short ?? o.it.label, value: values.get(o.it.id), shown: shownAs(o.g.type, values.get(o.it.id)) };
        }
        return { ...it, label: it.label, short: it.short ?? it.label, hint: it.hint ?? '', value, expert: hasExpertise(c, it.id as TalentId), shown: shownAs(g.type, value), ...(it.check ?? g.check ? { check: (it.check as string | undefined) ?? g.check } : {}), ref };
      })
    };
  });
}

// What tapping an attribute rolls, by its check: roll the dice against its target, or add it to the dice. Easier
// and harder use the check's own dice for them when it gives them; a roll against a target rolls two and keeps the
// better or worse.
export function checkRoll(def: CheckDef | undefined, label: string, value: unknown, difficulty: Difficulty = 'normal'): RollRequest | undefined {
  if (!def || typeof value !== 'number') return undefined;
  const name = def.label ? `${label} ${def.label}` : label;
  if (def.against === 'target') {
    const sides = Number(/d(\d+)/.exec(def.dice)?.[1]);
    if (sides !== 6 && sides !== 20) return { kind: 'expr', label: name, expression: def.dice };
    return { kind: 'check', label: name, sides, threshold: value, difficulty };
  }
  const dice = difficulty === 'easy' ? def.easier ?? def.dice : difficulty === 'hard' ? def.harder ?? def.dice : def.dice;
  return { kind: 'expr', label: difficulty === 'normal' ? name : `${name} (${difficulty})`, expression: `${dice}${value ? signed(value) : ''}` };
}
