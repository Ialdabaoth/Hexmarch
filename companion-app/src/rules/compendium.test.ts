import { describe, expect, it } from 'vitest';
import { COMPENDIUM_SECTIONS, RULESETS, Ruleset, type RulesetOptions } from './rules';

const get = (id: string) => RULESETS.find((r) => r.id === id)!;

describe('Rules tab foldouts', () => {
  it('come from the ruleset, unknown names left out, all of them when it names none', () => {
    const e9 = get('e9').options;
    expect(new Ruleset({ ...e9, compendium: ['panoply', 'nonsense', 'classes'] } as unknown as RulesetOptions).compendium).toEqual(['panoply', 'classes']);
    expect(new Ruleset({ ...e9, compendium: undefined }).compendium).toEqual([...COMPENDIUM_SECTIONS]);
    expect(get('mm').compendium).toContain('origins');
    expect(get('e9').compendium).not.toContain('origins');
  });
});
