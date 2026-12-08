import { describe, expect, it } from 'vitest';
import { loreFor } from './lore';
import { COMPENDIUM_SECTIONS, RULESETS, Ruleset, type RulesetOptions } from './rules';

const get = (id: string) => RULESETS.find((r) => r.id === id)!;

describe('Rules tab foldouts', () => {
  it('come from the ruleset, unknown names left out, all of them when it names none', () => {
    const e9 = get('e9').options;
    expect(new Ruleset({ ...e9, compendium: ['panoply', 'nonsense', 'classes'] } as unknown as RulesetOptions).compendium).toEqual(['panoply', 'classes']);
    expect(new Ruleset({ ...e9, compendium: undefined }).compendium).toEqual([...COMPENDIUM_SECTIONS]);
    expect(get('mm').compendium).toContain('origins');
    expect(get('e9').compendium).not.toContain('origins');
    expect(get('mm').compendium).toEqual(['classes', 'origins', 'procedures', 'panoply', 'bestiary', 'lore']);
  });

  it('read the lore outline of the module that provides the ruleset', () => {
    const h = loreFor('mm')!;
    expect(h.chapters!.map((c) => c.name)).toContain('History');
    expect(h.chapters![0].sections![0]).toMatchObject({ name: expect.any(String), page: expect.any(Number) });
    expect(loreFor('e9')).toBeNull();
  });
});
