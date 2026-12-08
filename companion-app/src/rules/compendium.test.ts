import { describe, expect, it } from 'vitest';
import { COMPENDIUM_SECTIONS, Ruleset, settingsRules, type RulesetOptions } from './rules';

describe('Rules tab foldouts', () => {
  it('come from the ruleset, unknown names left out, all of them when it names none', () => {
    const e9 = settingsRules('e9').options;
    expect(new Ruleset({ ...e9, compendium: ['panoply', 'nonsense', 'classes'] } as unknown as RulesetOptions).compendium).toEqual(['panoply', 'classes']);
    expect(new Ruleset({ ...e9, compendium: undefined }).compendium).toEqual([...COMPENDIUM_SECTIONS]);
    expect(settingsRules('mm').compendium).toContain('origins');
  });
});
