import { describe, expect, it } from 'vitest';
import { iconKeys, magicCardScope, magicIcon, magicIconSvg, magicNumber, magicType } from './card-scope';
import { layoutFor } from './layouts';
import type { MagicEntry } from '../../equipment/equipment';
import { RULESETS, Ruleset } from '../../rules/rules';

// The rules say how magic is shown (rules.json "magic"); these tests use Materia Mundi's.
const mm = RULESETS.find((r) => r.id === 'mm')!;

const bolts: MagicEntry = { id: 'arcane-bolts', name: 'Arcane Bolts', system: 'arcane', circle: 1, tags: ['Aetheric', 'Conjuration'], cantrip: 'Magic Missile (aetheric)', page: 99, summary: 'Motes.' };

describe('magic cards', () => {
  it("write the type line Heph's way, with every tag in parentheses", () => {
    expect(magicType(bolts, mm)).toBe('Arcane Spell (Aetheric Conjuration)');
    expect(magicType({ id: 'x', name: 'X', system: 'primal', tags: ['Wood'] }, mm)).toBe('Primal Glamour (Wood)');
    expect(magicType({ id: 'y', name: 'Y', system: 'divine', tags: ['Death', 'Blessing'] }, mm)).toBe('Divine Miracle (Death Blessing)');
    expect(magicType({ id: 'z', name: 'Z', system: 'dweomer', origins: ['arcane'], form: 'potion' }, mm)).toBe('Arcane Dweomer (Potion)');
  });

  it('badge a spell with its circle and a dweomer with its rarity', () => {
    expect(magicNumber(bolts, mm)).toBe('1');
    expect(magicNumber({ id: 'z', name: 'Z', system: 'dweomer', rarity: 'uncommon' }, mm)).toBe('U');
    expect(magicNumber({ id: 'z', name: 'Z', system: 'dweomer', rarities: ['legendary', 'uncommon', 'rare'] }, mm)).toBe('U-L');
  });

  it('show the full text when the data has it, the summary until then, and the cantrip for arcane spells only', () => {
    expect(magicCardScope(bolts, mm)).toMatchObject({ m: { name: 'Arcane Bolts', number: '1', cantrip: 'Magic Missile (aetheric)', text: 'Motes.', page: 99 } });
    expect((magicCardScope({ ...bolts, text: 'Full.\n\nMore.' }, mm).m as { text: string }).text).toBe('Full.\n\nMore.');
    expect((magicCardScope({ ...bolts, system: 'divine' }, mm).m as { cantrip: string }).cantrip).toBe('');
  });

  it('follow whatever the rules say, with nothing of their own', () => {
    const odd = new Ruleset({ ...mm.options, magic: { rarities: [{ id: 'common', name: 'Plain', letter: 'P' }], systems: [
      { id: 'arcane', name: 'Weird', noun: 'Hex', card: '{noun} of the {name} ({tags})' },
      { id: 'dweomer', name: 'Trinket', noun: 'Trinket', by: 'rarity', card: '{noun} ({form})' }
    ] } });
    expect(magicType(bolts, odd)).toBe('Hex of the Weird (Aetheric Conjuration)');
    expect(magicType({ id: 'z', name: 'Z', system: 'dweomer' }, odd)).toBe('Trinket');
    expect(magicNumber({ id: 'z', name: 'Z', system: 'dweomer', rarity: 'common' }, odd)).toBe('P');
    expect((magicCardScope(bolts, odd).m as { cantrip: string }).cantrip).toBe('');
  });

  it('pick an icon by tag, then system, then form', () => {
    expect(iconKeys(bolts)).toEqual(['arcane-aetheric', 'aetheric', 'arcane-conjuration', 'conjuration', 'arcane']);
    const files = { '../modules/e9-core/layout/icons/arcane.svg': '/a.svg', '../modules/e9-core/layout/icons/conjuration.svg': '/c.svg' };
    expect(magicIcon(bolts, files)).toBe('/c.svg');
    expect(magicIcon({ ...bolts, tags: [] }, files)).toBe('/a.svg');
    expect(magicIcon({ ...bolts, system: 'divine', tags: [] }, files)).toBe('');
    // drawn inline in the card's line colour
    const svg = magicIconSvg(bolts, [], { '../modules/e9-core/layout/icons/conjuration.svg': '<?xml version="1.0"?><svg><path style="fill:none;stroke:#000;stroke-width:2px;"/></svg>' });
    expect(svg).toBe('<svg><path style="fill:none;stroke:var(--card-line,#231f20);stroke-width:2px;"/></svg>');
    // a system's own icon for a tag comes before the shared one (Heph: divination2 is the divine one)
    const div = { ...files, '../modules/e9-core/layout/icons/divination.svg': '/d.svg', '../modules/e9-core/layout/icons/divine-divination.svg': '/dd.svg' };
    expect(magicIcon({ ...bolts, tags: ['Divination'] }, div)).toBe('/d.svg');
    expect(magicIcon({ ...bolts, system: 'divine', tags: ['Common', 'Divination'] }, div)).toBe('/dd.svg');
  });

  it("Materia Mundi's card layout (mm-core, over e9-core) parses and has Heph's art and symbols", () => {
    const l = layoutFor('mm')!;
    expect(l.problems).toEqual([]);
    expect(magicIconSvg({ ...bolts, tags: ['Flame'] }, l.modules)).toContain('var(--card-line');
    expect(l.surfaces['card-magic']?.length).toBeGreaterThan(0);
    expect(l.art['card-magic']).toBeTruthy();
    const scope = magicCardScope(bolts, mm);
    const keys = [...JSON.stringify(l.surfaces['card-magic']).matchAll(/"key":"([\w.]+)"/g)].map((m) => m[1]);
    for (const k of keys) expect(k.split('.').reduce<unknown>((o, p) => (o as Record<string, unknown>)?.[p], scope), k).not.toBeUndefined();
  });

  it("Materia Mundi's card has a back: its colours and the symbol, no text (Heph 2026-12-08)", () => {
    const l = layoutFor('mm')!;
    expect(l.surfaces['card-magic-back']?.length).toBeGreaterThan(0);
    expect(JSON.stringify(l.surfaces['card-magic-back'])).not.toContain('"key"');
    const art = l.artSvg['card-magic-back']!;
    for (const v of ['--card-ornament', '--card-field', '--card-line']) expect(art).toContain(`var(${v}`);
    expect(art).not.toMatch(/(fill|stroke):#/);
    expect(l.css).toContain('--card-field');
  });

  it("shows an arcane spell's school, never its element (Heph 2026-12-09: rules.json iconTags)", () => {
    const only = mm.magicSystem('arcane')?.iconTags;
    expect(only).toEqual(['Abjuration', 'Divination', 'Conjuration', 'Transmutation']);
    const spell = { ...bolts, system: 'arcane', tags: ['Flame', 'Conjuration'] };
    expect(iconKeys(spell, only)[0]).toBe('arcane-conjuration');
    expect(iconKeys(spell, only)).not.toContain('flame');
    const l = layoutFor('mm')!;
    expect(magicIconSvg(spell, l.modules, undefined, only)).toBe(magicIconSvg({ ...spell, tags: ['Conjuration'] }, l.modules));
  });
});

describe('a card at one rarity', () => {
  it('reads that rarity\'s letter, not the range', async () => {
    const { atRarity, atCircle } = await import('../../equipment/equipment');
    const { rulesFor } = await import('../../rules/rules');
    const mm = rulesFor('mm');
    const many = mm.equipment.magic.find((m) => mm.magicSystem(m.system)?.by === 'rarity' && (m.rarities?.length ?? 0) > 1);
    if (!many) return;
    expect(magicNumber(many, mm)).toContain('-');
    const r = many.rarities![1];
    const letter = mm.magic.rarities.find((x) => x.id === r)!;
    expect(magicNumber(atRarity(many, r), mm)).toBe(letter.letter ?? letter.name.charAt(0));
    expect(atRarity(many, 'nope')).toBe(many);
    const sys = mm.magicSystem(many.system);
    const { rarityCircle } = await import('../../equipment/equipment');
    const circle = rarityCircle(many, r, sys);
    const same = many.rarities!.filter((x) => rarityCircle(many, x, sys) === circle);
    if (circle && same.length === 1) expect(atCircle(many, circle, sys).rarity).toBe(r);
  });
});
