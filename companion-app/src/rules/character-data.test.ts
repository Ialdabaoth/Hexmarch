import { describe, expect, it } from 'vitest';
import e9 from '../../../modules/e9-core/rules.json';
import { ABILITIES, ATTITUDES, NPC_TRAITS, Ruleset, TALENTS, abilityFromRoll, attitudeFromRoll, loyaltyDifficulty, rulesFor } from './rules';
import { WORN_SLOTS } from '../lib/gear';
import { DAMAGE_TYPES } from '../equipment/equipment';

// Heph 2026-12-08: nothing hard-coded. Abilities, skills, scores, attitudes, NPC traits and worn slots come from
// e9-core rules.json, and a ruleset may bring its own.
describe('character data from rules.json', () => {
  it('reads the root ruleset (e9-core)', () => {
    expect(ABILITIES.map((a) => a.id)).toEqual(['con', 'str', 'dex', 'int', 'wis', 'cha']);
    expect(ABILITIES).toBe(e9.abilities);
    expect(TALENTS).toHaveLength(12);
    expect(ATTITUDES).toEqual(['Hostile', 'Unfriendly', 'Indifferent', 'Friendly', 'Helpful']);
    expect(NPC_TRAITS).toHaveLength(6);
    expect(WORN_SLOTS.map((s) => s.id)).toEqual(['crown', 'amulet', 'ringL', 'ringR', 'belt', 'boots']);
    expect([3, 8, 12, 18].map((t) => abilityFromRoll(t))).toEqual([-3, -1, 0, 3]);
    expect([2, 7, 12].map((t) => attitudeFromRoll(t))).toEqual(['Hostile', 'Indifferent', 'Helpful']);
    expect(['Helpful', 'Friendly', 'Hostile'].map((a) => loyaltyDifficulty(a))).toEqual(['easy', 'normal', 'hard']);
  });

  it("uses a ruleset's own when it has them", () => {
    const base = rulesFor('mm');
    expect(base.brand).toBe('Materia Mundi');
    expect(base.scoreLabel(0)).toBe('Average');
    const other = new Ruleset({
      ...base.options, id: 'other', name: 'Other', brand: 'Other Game',
      abilities: [{ id: 'str', name: 'Might', short: 'Mig', save: 'Poison', saveHint: 'venom' }],
      attitudes: { roll: '2d6', table: [{ max: 6, name: 'Cold' }, { max: 12, name: 'Warm' }], direct: { Warm: 'easy' } }
    });
    expect(other.abilities.map((a) => a.name)).toEqual(['Might']);
    expect(other.attitudeNames).toEqual(['Cold', 'Warm']);
    expect(attitudeFromRoll(9, other.attitudes)).toBe('Warm');
    expect(loyaltyDifficulty('Warm', other.attitudes)).toBe('easy');
    expect(other.brand).toBe('Other Game');
  });

  it('takes damage types and elements from the ruleset (E9 2E has no aetheric; Materia Mundi adds it)', () => {
    expect(rulesFor('e9').damage.elements).not.toContain('aetheric');
    expect(rulesFor('mm').damage.elements).toContain('aetheric');
    expect(rulesFor('mm').damage.types).toContain('metal');
    expect(DAMAGE_TYPES).toContain('aetheric');
  });
});
