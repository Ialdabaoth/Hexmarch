import { afterEach, describe, expect, it } from 'vitest';
import { RULE_OPTIONS, applyOptions, moduleChain, optionsFrom, optionsOn, useRuleOptions, type RuleOption } from './rule-options';
import { Ruleset, rulesFor, type RulesetOptions } from './rules';

// The 2d6 throws option as the MM thread might write it (Compendium 2E p. 11-12).
const twoD6: Partial<RulesetOptions> = {
  checks: {
    save: { dice: '2d6', spectrum: { easy: '3d6kh2', hard: '3d6kl2' } },
    attack: { dice: '2d6', spectrum: { easy: '3d6kh2', hard: '3d6kl2' }, critical: { roll: 12, improved: { target: 6, by: 5 } } }
  },
  formulas: { throw: 'clamp(10 - floor((x + 2) / 2), 4, 10)', statThrow: 'clamp(10 - floor((17 - x) / 2), 4, 10)' },
  attributes: [{ group: 'saves', formula: 'clamp(10 - floor((me.level + me[this.ability] + 2) / 2), 4, 10)' } as never]
};

const manifest = (id: string, more: object = {}) => ({ format: 'hexmarch-rules/1', kind: 'option', id, title: id, version: '0.1.0', extends: 'mm-core', rules: 'rules.json', ...more });
const opts = optionsFrom([
  { manifest: manifest('mm-2d6-throws', { conflicts: { 'mm-d20-plus': '*' } }), rules: twoD6 },
  { manifest: manifest('mm-d20-plus'), rules: { formulas: { throw: 'clamp(14 - x, 2, 20)' } } },
  { manifest: manifest('mm-needs', { requires: { 'mm-elsewhere': '^1' } }), rules: {} },
  { manifest: manifest('broken'), rules: { formulas: { throw: 'clamp(15 - y, 5, 20)' } } },
  // Not options: a core, and a setting.
  { manifest: { format: 'hexmarch-rules/1', kind: 'rules', id: 'x-core', version: '1', ruleset: 'x', extends: 'e9-core' }, rules: {} },
  { manifest: { id: 'isle', version: '1' }, rules: {} }
]);
const mm = rulesFor('mm').options;
const chain = moduleChain('mm');

describe('optional rules modules', () => {
  afterEach(() => useRuleOptions(null));

  it('reads only option modules', () => {
    expect(opts.map((o) => o.id)).toEqual(['mm-2d6-throws', 'mm-d20-plus', 'mm-needs', 'broken']);
    expect(opts[0].conflicts).toEqual(['mm-d20-plus']);
    expect(chain).toEqual(['mm-core', 'e9-core']);
  });

  it('layers an option over the ruleset, changing only what it gives', () => {
    const a = applyOptions(mm, chain, ['mm-2d6-throws'], opts);
    expect(a.on.map((o) => o.id)).toEqual(['mm-2d6-throws']);
    expect(a.options.checks?.save).toMatchObject({ dice: '2d6', against: 'target', label: 'save' });
    const saves = a.options.attributes?.find((g) => g.group === 'saves');
    expect(saves?.items.length).toBe(mm.attributes?.find((g) => g.group === 'saves')?.items.length);
    expect(saves?.type).toBe('target');
    expect(a.options.equipment).toEqual(mm.equipment);
  });

  it('keeps conflicting, unmet and broken options off, saying why', () => {
    const a = applyOptions(mm, chain, ['mm-2d6-throws', 'mm-d20-plus', 'mm-needs', 'broken', 'not-an-option'], opts);
    expect(a.on.map((o) => o.id)).toEqual(['mm-2d6-throws']);
    expect(a.off.map((x) => [x.option.id, x.reason.split(':')[0]])).toEqual([
      ['mm-d20-plus', 'conflicts with mm-2d6-throws'],
      ['mm-needs', 'needs mm-elsewhere'],
      ['broken', 'an error']
    ]);
  });

  it("turns a campaign's options on for every ruleset they extend, and off again", () => {
    const real = optionsFrom([{ manifest: manifest('mm-2d6-throws'), rules: twoD6 }]) as RuleOption[];
    const applied = applyOptions(mm, chain, ['mm-2d6-throws'], real).options;
    // The 2d6 table (p. 12): level + ability -2 -> 10+, 1 -> 9+, 10+ -> 4+.
    const r = new Ruleset(applied);
    expect([-3, 0, 2, 3, 4].map((x) => r.throw(x))).toEqual([10, 9, 8, 8, 7]);
    expect(r.derived('saves', 'death', { level: 1, con: -3 })).toBe(10);
    expect(r.derived('saves', 'death', { level: 9, con: 3 })).toBe(4);
    expect(r.statThrow(14)).toBe(9);
    expect(r.throwDice('attack').dice).toBe('2d6');
    // An id no bundled module has changes nothing.
    useRuleOptions(['no-such-option']);
    expect(optionsOn('mm')).toEqual([]);
    expect(rulesFor('mm').throwDice('save').dice).toBe('d20');
  });

  // The data repo's own option modules (copied in by scripts/data.sh), when they are there.
  it.runIf(RULE_OPTIONS.some((o) => o.id === 'mm-2d6-throws'))('turns the bundled 2d6 throws on for MM only, and off again', () => {
    expect(useRuleOptions(['mm-2d6-throws'])).toEqual([]);
    expect(optionsOn('mm').map((o) => o.id)).toEqual(['mm-2d6-throws']);
    expect(rulesFor('mm').throwDice('save').dice).toBe('2d6');
    expect(rulesFor('e9').throwDice('save').dice).toBe('d20');
    useRuleOptions(null);
    expect(rulesFor('mm').throwDice('save').dice).toBe('d20');
  });
});
