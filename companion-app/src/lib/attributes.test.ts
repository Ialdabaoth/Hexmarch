import { describe, expect, it } from 'vitest';
import { Character, defaultTalents, freshState } from './character';
import { createSheet } from './sheet';
import { attributeGroups, checkRoll } from './attributes';
import { rulesFor } from '../rules/rules';

const abilities = { con: 2, str: 0, dex: 1, int: -1, wis: 0, cha: 0 };

// The sheet and layouts read the rules' groups and checks (CHARACTER_MODEL.md), not E9's names.
describe('attributes from the rules', () => {
  const c = new Character(createSheet({ rules: 'e9', name: 'A', origin: 'human', classId: 'fighter', abilities, talentBase: defaultTalents(abilities) }), freshState());
  const groups = attributeGroups(c);

  it('gives every group the rules list, in order, with values and the items they point at', () => {
    // A group with a "when" only for the characters it holds for (a priest's faith, not this fighter's).
    expect(groups.map((g) => g.group)).toEqual(rulesFor('e9').attributes.filter((g) => !g.when).map((g) => g.group));
    const priest = new Character(createSheet({ rules: 'e9', name: 'P', origin: 'human', classId: 'priest', abilities, talentBase: defaultTalents(abilities), attributes: { domain: 'Life' } }), freshState());
    expect(attributeGroups(priest).find((g) => g.group === 'faith')?.items[0]).toMatchObject({ id: 'domain', value: 'Life' });
    const con = groups[0].items.find((a) => a.id === 'con')!;
    expect(con).toMatchObject({ value: 2, shown: '+2', check: 'ability' });
    expect(con.ref.save).toMatchObject({ id: 'death', label: 'Death', value: 12, shown: '12+' });
    expect(groups.find((g) => g.group === 'saves')!.items[0]).toMatchObject({ id: 'death', value: 12, check: 'save' });
    // Skills lay out in columns by the ability they name.
    expect(groups.find((g) => g.group === 'skills')!.by).toBe('ability');
  });

  it("rolls each attribute by its group's check", () => {
    const checks = rulesFor('e9').checks;
    expect(checkRoll(checks.save, 'Death', 12)).toEqual({ kind: 'check', label: 'Death save', dice: checks.save, threshold: 12, mod: {} });
    expect(checkRoll(checks.ability, 'Constitution', 2)).toEqual({ kind: 'expr', label: 'Constitution check', expression: 'd6+2' });
    expect(checkRoll(checks.ability, 'Intelligence', -1, { step: 'easy', names: ['Easy'] })).toEqual({ kind: 'expr', label: 'Intelligence check (Easy)', expression: '2d6kh1-1' });
    expect(checkRoll(checks.ability, 'Intelligence', -1, { add: 3, names: ['Help'] })).toEqual({ kind: 'expr', label: 'Intelligence check (Help)', expression: 'd6+2' });
    expect(checkRoll(checks.skill, 'Stealth', 4, { step: 'hard' })).toMatchObject({ kind: 'check', dice: { dice: 'd6', spectrum: { hard: '2d6kl1' } }, threshold: 4, mod: { step: 'hard' } });
    expect(checkRoll(undefined, 'x', 1)).toBeUndefined();
  });
});
