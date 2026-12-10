import { describe, expect, it } from 'vitest';
import { fillName, nameTokens } from './names';
import { RULESETS, registerRuleset, rulesFor } from './rules';
import { validateRules } from './validate';

describe('name formats (rules.json "names")', () => {
  it('fills tokens, takes the first non-empty of {a|b}, and drops a [part] with an empty token', () => {
    expect(fillName('Level {level} {origin}[ ({form})] {class}', { level: 3, origin: 'Faun', class: 'Fighter' })).toBe('Level 3 Faun Fighter');
    expect(fillName('Level {level} {origin}[ ({form})] {class}', { level: 3, origin: 'Faun', form: 'Goat', class: 'Fighter' })).toBe('Level 3 Faun (Goat) Fighter');
    expect(fillName('{subtype|origin}', { origin: 'Fey', subtype: '' })).toBe('Fey');
    expect(fillName('{subtype|origin}', { origin: 'Fey', subtype: 'Pucca' })).toBe('Pucca');
    expect(fillName('L{level}[ {origin}][ {class}]', { level: 2 })).toBe('L2');
    expect(nameTokens('{a|b} [{c}]')).toEqual(['a', 'b', 'c']);
  });

  it('e9-core writes the class line, and combined classes join with its separator', () => {
    const e9 = rulesFor('e9');
    const origin = e9.origins[0];
    const cls = e9.classes[0];
    expect(e9.characterName(3, origin.id, cls.id)).toBe(`Level 3 ${origin.name} ${cls.name}`);
    expect(e9.characterName(2, undefined, undefined, undefined, undefined, 'follower')).toBe('L2');
    const two = e9.classes.slice(0, 2);
    expect(e9.getClass(two.map((c) => c.id).join('+')).name).toBe(two.map((c) => c.name).join(' / '));
  });

  it('a module can write it its own way', () => {
    const base = RULESETS.find((r) => r.id === 'e9')!;
    const r = registerRuleset({ ...base.options, id: 'names-test', name: 'Names test', names: { character: '{class} {level} ({origin})', classes: '-' } });
    const two = r.classes.slice(0, 2);
    expect(r.characterName(4, r.origins[0].id, two.map((c) => c.id).join('+'))).toBe(`${two.map((c) => c.name).join('-')} 4 (${r.origins[0].name})`);
  });

  it('refuses a token a format is not given', () => {
    const { errors } = validateRules({ ...RULESETS[1].options, names: { character: '{levle} {class}' } });
    expect(errors.map((e) => e.message).join()).toMatch(/did you mean "level"/);
  });
});
