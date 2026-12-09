import { describe, expect, it } from 'vitest';
import { RULESETS, type AttributeGroup } from './rules';
import { validateRules } from './validate';

const mechanics = { attackProgression: 'fighters', throwMin: 5 } as const;
const abilities = (extra: object = {}): AttributeGroup => ({
  group: 'abilities', label: 'Abilities', type: 'score', range: [-3, 3], ...extra,
  items: [{ id: 'con', label: 'Constitution', save: 'death' }, { id: 'dex', label: 'Dexterity', save: 'blast' }]
});
const saves = (formula: string, extra: object = {}): AttributeGroup => ({
  group: 'saves', label: 'Saves', type: 'target', derived: true, formula, fields: { ability: 'abilities' }, ...extra,
  items: [{ id: 'death', label: 'Death', ability: 'con' }, { id: 'blast', label: 'Blast', ability: 'dex' }]
} as AttributeGroup);
const messages = (v: ReturnType<typeof validateRules>) => v.errors.map((e) => `${e.where}: ${e.message}`);

describe('rules validator (Heph 2026-12-09)', () => {
  it('passes the built-in rulesets', () => {
    for (const r of RULESETS) {
      const v = validateRules(r.options);
      expect(messages(v), r.id).toEqual([]);
      expect(v.warnings, r.id).toEqual([]);
    }
  });

  it('catches typos in names, with a suggestion', () => {
    const v = validateRules({ mechanics, attributes: [abilities(), saves('clamp(15 - (me.levl + me.constution), mechanics.throwMn, 20)')] } as any);
    expect(messages(v).join('\n')).toContain('unknown "me.levl"; did you mean "level"?');
    expect(messages(v).join('\n')).toContain('unknown "mechanics.throwMn"; did you mean "throwMin"?');
  });

  it('needs me[this.field] to be a declared field, and declared fields to name real ids', () => {
    const undeclared = validateRules({ mechanics, attributes: [abilities(), saves('15 - me[this.ability]', { fields: {} })] } as any);
    expect(messages(undeclared).join('\n')).toContain('needs a field declared');
    const bad = saves('15 - me[this.ability]');
    bad.items[1].ability = 'dexx';
    expect(messages(validateRules({ mechanics, attributes: [abilities(), bad] } as any)).join('\n')).toContain('"dexx" isn\'t in abilities; did you mean "dex"?');
  });

  it('checks formulas in the hands and load blocks', () => {
    const v = validateRules({ mechanics, attributes: [abilities()], formulas: { cap: '6 + me.con' }, hands: { damage: [{ dice: 'd6', add: 'me.strr' }] }, load: [{ label: 'heavy', over: 'capp()' }] } as any);
    const m = messages(v).join('\n');
    expect(m).toContain('hands › damage › 1');
    expect(m).toContain('load › heavy');
  });

  it('checks function arity and result types', () => {
    const v = validateRules({ mechanics, attributes: [abilities(), saves("clamp(15 - me.level, 5) + 'x'")] } as any);
    const all = messages(v).join('\n');
    expect(all).toContain('clamp() takes 3 values, not 2');
    expect(all).toContain('"+" needs numbers, not text');
  });

  it('finds circles between derived attributes', () => {
    const g = saves('me.blast + 1');
    g.items[1].formula = 'me.death + 1';
    expect(messages(validateRules({ mechanics, attributes: [abilities(), g] } as any)).join('\n')).toContain('depends on itself');
  });

  it("dry-runs every level to find missing table rows (an OSE-style lookup)", () => {
    const g = saves("lookup(mechanics.saves, me.level).death");
    const v = validateRules({ mechanics: { ...mechanics, saves: [{ max: 9, death: 12 }] }, attributes: [abilities(), g] } as any);
    expect(messages(v).join('\n')).toMatch(/fails at level 10 .*no row for 10/);
  });

  it('wants one-word lowercase ids, unique across groups', () => {
    const g = abilities();
    g.items.push({ id: 'Strength Score', label: 'x' }, { id: 'death', label: 'y' });
    const all = messages(validateRules({ mechanics, attributes: [g, saves('1')] } as any)).join('\n');
    expect(all).toContain('one lowercase word');
    expect(all).toContain('"death" is also in');
  });

  it("knows the rules' named formulas as functions, and catches a misspelt one", () => {
    const ok = validateRules({ mechanics, attributes: [abilities()], formulas: { _about: 'Notes are skipped.', throw: '15 - x', melee: 'throw(me.dex + me.level)' } } as any);
    expect(messages(ok)).toEqual([]);
    const bad = validateRules({ mechanics, attributes: [abilities()], formulas: { throw: '15 - x', melee: 'thorw(me.dex)' } } as any);
    expect(messages(bad).join('\n')).toContain('unknown function "thorw"; did you mean "throw"?');
  });
});
