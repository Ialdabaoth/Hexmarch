import { describe, expect, it } from 'vitest';
import { RULESETS, extendRules, type RulesetOptions } from './rules';

const get = (id: string) => RULESETS.find((r) => r.id === id)!;

describe('kind features', () => {
  it("print a magic-user's shared features before the class's own, and a fighter gets none", () => {
    const e9 = get('e9');
    const wizard = e9.classFeatures(e9.getClass('wizard')).map((f) => f.name);
    expect(wizard.slice(0, 2)).toEqual(['Prepared Magic', 'Skill Training']);
    expect(wizard).toContain('Spellbook');
    expect(wizard.indexOf('Simpler Magics')).toBeLessThan(wizard.indexOf('Spellbook'));
    expect(e9.classFeatures(e9.getClass('fighter')).map((f) => f.name)).toEqual(e9.getClass('fighter').features.map((f) => f.name));
  });

  it('let an extending ruleset reword a shared feature by name', () => {
    const base = get('e9').options;
    const add = { id: 'x', name: 'X', kinds: { 'magic-user': { features: [{ name: 'Prepared Magic', level: 1, text: 'Reworded.' }] } } } as unknown as RulesetOptions;
    const out = extendRules(base, add).kinds!['magic-user']!.features;
    expect(out.find((f) => f.name === 'Prepared Magic')!.text).toBe('Reworded.');
    expect(out.length).toBe(base.kinds!['magic-user']!.features.length);
  });
});
