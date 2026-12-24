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
    expect(e9.characterName(e9.me(cls.id, {}, 3, { origin: origin.id }))).toBe(`Level 3 ${origin.name} ${cls.name}`);
    expect(e9.characterName(e9.me(undefined, {}, 2), undefined, undefined, 'follower')).toBe('L2');
    const two = e9.classes.slice(0, 2);
    expect(e9.getClass(two.map((c) => c.id).join('+')).name).toBe(two.map((c) => c.name).join(' / '));
  });

  it('a module can write it its own way', () => {
    const base = RULESETS.find((r) => r.id === 'e9')!;
    const r = registerRuleset({ ...base.options, id: 'names-test', name: 'Names test', names: { character: '{class} {level} ({origin})', classes: '-' } });
    const two = r.classes.slice(0, 2);
    expect(r.characterName(r.me(two.map((c) => c.id).join('+'), {}, 4, { origin: r.origins[0].id }))).toBe(`${two.map((c) => c.name).join('-')} 4 (${r.origins[0].name})`);
  });

  it('the class as a sheet prints it ("class"), plain without a format', () => {
    const e9 = rulesFor('e9');
    expect(e9.characterName(e9.me('priest', {}, 1), undefined, undefined, 'class')).toBe(e9.getClass('priest').name);
    const r = registerRuleset({ ...rulesFor('mm').options, id: 'names-class', name: 'Names class', names: { class: [{ when: "me.class == 'priest'", format: '{class} ({me.domain})' }, { format: '{class}' }] } });
    expect(r.characterName({ ...r.me('priest', {}, 1), domain: 'War' }, undefined, undefined, 'class')).toBe(`${r.getClass('priest').name} (War)`);
    expect(r.characterName(r.me('fighter', {}, 1), undefined, undefined, 'class')).toBe(r.getClass('fighter').name);
    expect(validateRules({ ...r.options }).errors.filter((e) => e.where.startsWith('names'))).toEqual([]);
    expect(validateRules({ ...r.options }).warnings.filter((e) => e.where.startsWith('names'))).toEqual([]);
  });

  it('a list of {when, format} picks the first that holds, and reads me.<id>', () => {
    const base = RULESETS.find((r) => r.id === 'mm')!;
    const r = registerRuleset({ ...base.options, id: 'names-when', name: 'Names when', names: { character: [
      { when: "me.class == 'priest'", format: 'Level {level} {me.domain} {class}' },
      { when: 'count(me.kinds) > 1', format: 'Level {level} {originname}' },
      { format: 'Level {level} {origin} {class}' }
    ] } });
    const human = r.origins[0].id;
    expect(r.characterName(r.me('priest', { domain: 'War' }, 3, { origin: human }))).toBe('Level 3 War Priest');
    expect(r.characterName(r.me('fighter+expert', {}, 1, { origin: human }), 'x', 'Goat')).toBe(`Level 1 ${r.origins[0].name}`);
    expect(r.characterName(r.me('fighter', {}, 2, { origin: human }))).toBe(`Level 2 ${r.origins[0].name} Fighter`);
  });

  it('refuses a token a format is not given', () => {
    const { errors } = validateRules({ ...RULESETS[1].options, names: { character: '{levle} {class}' } });
    expect(errors.map((e) => e.message).join()).toMatch(/did you mean "level"/);
    const bad = validateRules({ ...RULESETS[1].options, names: { character: [{ when: 'me.levle > 1', format: '{me.nope}' }] } });
    expect(bad.errors.map((e) => e.where).join()).toMatch(/names › character › 1 › when/);
    expect(bad.errors.map((e) => e.message).join()).toMatch(/no me\.nope/);
  });
});
