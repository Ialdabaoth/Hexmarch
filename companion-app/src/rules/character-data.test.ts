import { describe, expect, it } from 'vitest';
import e9 from '../../../modules/e9-core/rules.json';
import { ABILITIES, ATTITUDES, NPC_TRAITS, Ruleset, TALENTS, abilityFromRoll, attitudeFromRoll, loyaltyStep, rulesFor } from './rules';
import { WORN_SLOTS } from '../lib/gear';
import { DAMAGE_TYPES } from '../equipment/equipment';

// Heph 2026-12-08: nothing hard-coded. Abilities, skills, scores, attitudes, NPC traits and worn slots come from
// e9-core rules.json, and a ruleset may bring its own.
describe('character data from rules.json', () => {
  it('reads the root ruleset (e9-core)', () => {
    expect(ABILITIES.map((a) => a.id)).toEqual(['con', 'str', 'dex', 'int', 'wis', 'cha']);
    expect(ABILITIES.map((a) => a.name)).toEqual(e9.attributes[0].items.map((a) => a.label));
    expect(ABILITIES[0]).toMatchObject({ save: 'Death', saveHint: 'disease or poison' });
    expect(TALENTS).toHaveLength(12);
    expect(ATTITUDES).toEqual(['Hostile', 'Unfriendly', 'Indifferent', 'Friendly', 'Helpful']);
    expect(NPC_TRAITS).toHaveLength(6);
    expect(WORN_SLOTS.map((s) => s.id)).toEqual(['crown', 'amulet', 'ringL', 'ringR', 'belt', 'boots']);
    expect([3, 8, 12, 18].map((t) => abilityFromRoll(t))).toEqual([-3, -1, 0, 3]);
    expect([2, 7, 12].map((t) => attitudeFromRoll(t))).toEqual(['Hostile', 'Indifferent', 'Helpful']);
    expect(['Helpful', 'Friendly', 'Hostile'].map((a) => loyaltyStep(a))).toEqual(['easy', 'normal', undefined]);
  });

  it("uses a ruleset's own when it has them", () => {
    const base = rulesFor('mm');
    expect(base.brand).toBe('Materia Mundi');
    expect(base.scoreLabel(0)).toBe('Average');
    const other = new Ruleset({
      ...base.options, id: 'other', name: 'Other', brand: 'Other Game',
      attributes: [
        { group: 'abilities', label: 'Abilities', type: 'score', items: [{ id: 'str', label: 'Might', short: 'Mig' }] },
        { group: 'saves', label: 'Saves', type: 'target', derived: true, formula: '20 - me.level', items: [{ id: 'poison', label: 'Poison', hint: 'venom', ability: 'str' }] }
      ],
      attitudes: { roll: '2d6', table: [{ max: 6, name: 'Cold' }, { max: 12, name: 'Warm' }], direct: { Warm: 'easy' } }
    });
    expect(other.abilities).toEqual([{ id: 'str', name: 'Might', short: 'Mig', save: 'Poison', saveHint: 'venom' }]);
    expect(other.derived('saves', 'poison', { level: 4 })).toBe(16);
    expect(other.attitudeNames).toEqual(['Cold', 'Warm']);
    expect(attitudeFromRoll(9, other.attitudes)).toBe('Warm');
    expect(loyaltyStep('Warm', other.attitudes)).toBe('easy');
    expect(loyaltyStep('Cold', other.attitudes)).toBeUndefined();
    expect(other.brand).toBe('Other Game');
  });

  it("works out E9's saves from the rules' formula, as the book does (15 - (level + ability), 5 to 20)", () => {
    const e = rulesFor('e9');
    expect(e.derived('saves', 'death', { level: 3, con: 2 })).toBe(10);
    expect(e.derived('saves', 'death', { level: 9, con: 3 })).toBe(5);
    expect(e.derived('saves', 'fear', { level: 1, cha: -3 })).toBe(17);
    expect(e.throw(0)).toBe(15);
    expect(Object.keys(e.checks)).toEqual(['ability', 'save', 'skill', 'attack']);
  });

  it('takes damage types and elements from the ruleset (E9 2E has no aetheric; Materia Mundi adds it)', () => {
    expect(rulesFor('e9').damage.elements).not.toContain('aetheric');
    expect(rulesFor('mm').damage.elements).toContain('aetheric');
    expect(rulesFor('mm').damage.types).toContain('metal');
    expect(DAMAGE_TYPES).toContain('aetheric');
  });
});
