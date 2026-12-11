import { describe, expect, it } from 'vitest';
import { Character, freshState, defaultTalents, quickFollower, talentThreshold } from './character';
import { listEntries, preparedOf } from './resources';
import { newItem } from './gear';
import { createSheet, importFile, levelSteps, levelUp, readSheet, writeParts, writeSheet } from './sheet';
import { RULESETS, rulesFor } from '../rules/rules';
import { magicLevel, resolve, type MagicEntry } from '../equipment/equipment';

const abilities = { con: -1, str: 0, dex: 2, int: 0, wis: -1, cha: 1 };

function holly() {
  const s = createSheet({
    name: 'Holly', origin: 'human', classId: 'expert', abilities, talentBase: defaultTalents(abilities), firstTraining: 'stealth'
  });
  levelUp(s, { training: 'stealth', hpRoll: 3 });
  s.followers.push(quickFollower(rulesFor('mm')));
  s.inventory.items = [{ id: 'i1', name: 'Light crossbow', qty: 1 }, { id: 'i2', name: 'Dagger', qty: 2 }];
  return s;
}

describe('character sheet', () => {
  it('is a chronicle with tallies and no derived values', () => {
    const s = holly();
    expect(s.abilities.con).toBe(-1);
    expect(s.abilities.dex).toEqual({ score: 2, agility: 1, finesse: 1 });
    expect(s.abilities.int).toEqual({ score: 0 });
    expect(s.abilities.wis).toEqual({ score: -1, alertness: -1 });
    expect(s.class.levelups).toEqual([
      { level: 1, hp: 5, stealth: 1 },
      { level: 2, hp: 3, stealth: 1 }
    ]);
    const json = JSON.stringify({ ...s, followers: [] });
    expect(json).not.toMatch(/"hpMax"|"talentBase"|"threshold"/);
    expect(s.class).not.toHaveProperty('level');
  });

  it('round-trips through a file', () => {
    const s = holly();
    const back = readSheet(JSON.parse(JSON.stringify(s)));
    expect(back).toEqual(s);
    expect(talentThreshold(new Character(back, freshState()), 'stealth')).toBe(3);
  });

  it('accepts a hand-written sheet', () => {
    const [s] = importFile({
      format: 'hexmarch-character',
      name: 'Brother Aldric',
      origin: 'dwarf',
      class: { name: 'priest', levelups: [{ level: 1 }, { level: 2, hp: '+4', feat: 'Domain: Hearth' }] },
      abilities: { con: 1, str: 1, dex: { score: -1, stealth: '-' }, int: 0, wis: 0, cha: { score: 1, bearing: '+1' } }
    });
    const c = new Character(s, freshState());
    expect(c.level).toBe(2);
    expect(c.hpMax).toBe(11);
    expect(talentThreshold(c, 'bearing')).toBe(4);
    expect(talentThreshold(c, 'stealth')).toBe(6);
    expect(c.sheet.levels()[1].feat).toBe('Domain: Hearth');
  });

  it("keeps magic under the class's list and pool ids", () => {
    const s = createSheet({ name: 'A', origin: 'human', classId: 'priest', abilities, talentBase: defaultTalents(abilities) });
    // 2E priests know every miracle ("all"), so the sheet keeps only their prayer strips.
    expect(s.resources).toEqual({ prepared: [] });
    (s.resources.prepared as any[]).push({ magic: 'Bless', circle: 1, spent: true });
    // Bless is in the Compendium's miracles: it gets a reference and its real circle.
    expect(readSheet(JSON.parse(JSON.stringify(s))).resources.prepared).toEqual([{ ref: 'mm:bless', magic: 'Bless', circle: 2, spent: true }]);
  });

  it('a book bought from the gear list comes written with its spells, and takes more', () => {
    const mm = RULESETS.find((r) => r.id === 'mm')!;
    const ars = mm.equipment.items.find((i) => i.holds && i.entries?.length);
    if (!ars) return; // the module lists no pre-written books
    const book = newItem(mm, ars.name);
    expect(book.entries?.length).toBe(ars.entries!.length);
    expect(book.entries?.every((e) => e.ref && e.magic && e.circle >= 1)).toBe(true);
    const s = createSheet({ name: 'W', origin: 'human', classId: 'wizard', abilities, talentBase: defaultTalents(abilities) });
    book.entries!.push({ magic: 'Saint Brendan\'s Bolt', circle: 2 });
    s.inventory.items.push(book);
    const back = readSheet(JSON.parse(JSON.stringify(writeSheet(s)))).inventory.items.find((i) => i.id === book.id);
    expect(back?.entries?.length).toBe(ars.entries!.length + 1);
  });

  it('writes what a creation procedure gained into the list (a rolled spellbook)', () => {
    const s = createSheet({ rules: 'e9', name: 'W', origin: 'human', classId: 'wizard', abilities, talentBase: defaultTalents(abilities), gained: { spellbook: ['arcane-bolts', 'not-a-spell'] } });
    const books = s.inventory.items.filter((i) => i.entries);
    expect(books.length).toBe(1);
    expect(books[0].entries!.map((e) => e.magic)).toEqual(['Arcane Bolts', 'not-a-spell']);
  });

  it('writes a list kept in items into the book, adding one when none is carried', () => {
    const s = JSON.parse(JSON.stringify(createSheet({ rules: 'e9', name: 'A', origin: 'human', classId: 'wizard', abilities, talentBase: defaultTalents(abilities) })));
    s.inventory.items = s.inventory.items.filter((i: any) => i.name !== 'Spellbook');
    s.resources.spellbook = [{ magic: 'Light', circle: 1 }];
    const back = readSheet(s);
    const book = back.inventory.items.find((i) => i.name === 'Spellbook');
    expect(book?.entries).toEqual([{ magic: 'Light', circle: 1 }]);
    // Saved with the item; lose the book and the spells go with it.
    expect(readSheet(JSON.parse(JSON.stringify(writeSheet(back)))).inventory.items.find((i) => i.name === 'Spellbook')?.entries).toEqual([{ magic: 'Light', circle: 1 }]);
  });

  it("keeps a counter's uses and carries resources in the gear part", () => {
    const s = createSheet({ name: 'A', origin: 'human', classId: 'priest', abilities, talentBase: defaultTalents(abilities) });
    s.resources.luck = { used: 2 };
    const parts = writeParts(s, ['gear']) as any;
    expect(parts.gear.resources.luck).toEqual({ used: 2 });
    expect(readSheet(JSON.parse(JSON.stringify(writeSheet(s)))).resources.luck).toEqual({ used: 2 });
  });

  it('keeps the death mark in the whole sheet and in every part', () => {
    const s = createSheet({ name: 'A', origin: 'human', classId: 'priest', abilities, talentBase: defaultTalents(abilities) });
    expect(readSheet(JSON.parse(JSON.stringify(writeSheet(s)))).dead).toBeUndefined();
    s.dead = true;
    expect(readSheet(JSON.parse(JSON.stringify(writeSheet(s)))).dead).toBe(true);
    const gear = JSON.parse(JSON.stringify(writeParts(s, ['gear'])));
    expect(gear.dead).toBe(true);
    const alive = { ...s };
    delete alive.dead;
    expect(importFile(gear, () => alive)[0].dead).toBe(true);
    expect(importFile(JSON.parse(JSON.stringify(writeParts(alive, ['gear']))), () => s)[0].dead).toBeUndefined();
  });

  it('keeps magic that is not in the equipment file as written', () => {
    const s = createSheet({ name: 'A', origin: 'human', classId: 'priest', abilities, talentBase: defaultTalents(abilities) });
    (s.resources.prepared as any[]).push({ magic: 'Saint Brendan\'s Blessing', circle: 3, spent: false });
    const back = readSheet(JSON.parse(JSON.stringify(writeSheet(s))));
    expect(back.resources.prepared).toEqual([{ magic: "Saint Brendan's Blessing", circle: 3, spent: false }]);
  });

  it('saves a book reference without its circle unless the file leaves it open', () => {
    const s = createSheet({ name: 'D', origin: 'dwarf', classId: 'dweomersmith', abilities, talentBase: defaultTalents(abilities) });
    // Held loose: a list kept in items (rules "in": "item") moves them into the carried craftbook when read.
    s.resources.craftbook = [{ magic: 'Flying Blade', circle: 3 }, { magic: 'Mirror Shield', circle: 1 }];
    const back = readSheet(JSON.parse(JSON.stringify(s)));
    const mm = RULESETS.find((r) => r.id === 'mm')!;
    const list = preparedOf(mm.getClass('dweomersmith'))!.list;
    // Wherever the rules keep the list: the sheet's resources, or the book's entries.
    const kept = (d: any) => d.resources.craftbook ?? d.inventory.items.find((i: any) => i.entries)?.entries;
    // A Flying Blade comes in several rarities, so the sheet's choice stands; a Mirror Shield is always rare, and
    // its circle is the rules' circle for a rare shield (2E: 4th).
    const rare = magicLevel(resolve('mm:mirror-shield') as MagicEntry, mm.magicSystem('dweomer'));
    expect(listEntries(mm, list, back)).toEqual([
      { ref: 'mm:flying-blade', magic: 'Flying Blade', circle: 3 },
      { ref: 'mm:mirror-shield', magic: 'Mirror Shield', circle: rare }
    ]);
    expect(kept(writeSheet(back))).toEqual([
      { ref: 'mm:flying-blade', magic: 'Flying Blade', circle: 3 },
      { ref: 'mm:mirror-shield', magic: 'Mirror Shield' }
    ]);
    expect(listEntries(mm, list, readSheet(JSON.parse(JSON.stringify(writeSheet(back)))))).toEqual(listEntries(mm, list, back));
  });

  it('only accepts images as portraits', () => {
    const s = holly();
    expect(Object.keys(s).slice(4, 7)).toEqual(['name', 'portrait', 'origin']);
    const read = (portrait: string) => readSheet({ ...JSON.parse(JSON.stringify(s)), portrait }).portrait;
    expect(read('data:image/jpeg;base64,AAAA')).toBe('data:image/jpeg;base64,AAAA');
    expect(read('https://example.com/holly.png')).toBe('https://example.com/holly.png');
    expect(read('cache:3f2a9c')).toBe('cache:3f2a9c');
    expect(read('cache:../x')).toBe('');
    expect(read('javascript:alert(1)')).toBe('');
    expect(read('data:text/html;base64,AAAA')).toBe('');
  });

  it('explains bad files', () => {
    const base = { format: 'hexmarch-character', name: 'X', origin: 'human', class: { name: 'fighter', levelups: [{ level: 1, hp: 8 }] }, abilities: { con: 0, str: 0, dex: 0, int: 0, wis: 0, cha: 0 } };
    expect(() => readSheet({ ...base, origin: 'orc' })).toThrow(/origin/);
    expect(() => readSheet({ ...base, abilities: { ...base.abilities, dex: { score: 0, agility: '*' } } })).toThrow(/agility/);
    expect(() => readSheet({ ...base, class: { name: 'fighter', levelups: [] } })).toThrow(/level 1/);
    expect(() => readSheet({ ...base, class: { name: 'fighter', levelups: [{ level: 1, hp: 8 }, { level: 2 }] } })).toThrow(/level 2 needs "hp"/);
  });
});

describe('equipment references (format version 3)', () => {
  const w = { con: 0, str: 2, dex: 1, int: 0, wis: 0, cha: 0 };
  const warrior = () => createSheet({ name: 'W', origin: 'human', classId: 'fighter', abilities: w, talentBase: defaultTalents(w) });

  it('saves only the reference and what is unique to each item', () => {
    const s = warrior();
    const sword = s.inventory.weapons.find((x) => x.type === 'Longsword')!;
    sword.bonus = 1;
    const saved = writeSheet(s) as any;
    expect(saved.version).toBe(6);
    expect(saved.inventory.weapons.find((x: { id: string }) => x.id === sword.id)).toEqual({ id: sword.id, ref: 'mm:longsword', name: 'Longsword', bonus: 1 });
    expect(saved.inventory.armor[0]).toEqual({ id: s.inventory.armor[0].id, ref: 'mm:heavy-armor', name: 'Plate armor' });
    expect(JSON.stringify(saved.inventory)).not.toMatch(/"size"|"encumbrance"|"properties"/);
  });

  it('fills the numbers back in from the equipment file', () => {
    const s = warrior();
    expect(readSheet(JSON.parse(JSON.stringify(writeSheet(s))))).toEqual(s);
  });

  it('gives a version 2 sheet references where its numbers match the file', () => {
    const [s] = importFile({
      format: 'hexmarch-character', version: 2, rules: 'mm', name: 'Old', origin: 'human',
      class: { name: 'fighter', levelups: [{ level: 1 }] },
      abilities: { con: 0, str: 0, dex: 0, int: 0, wis: 0, cha: 0 },
      inventory: {
        armor: [{ id: 'a1', name: 'Mail', type: 'medium', encumbrance: 2 }],
        weapons: [
          { id: 'w1', name: 'Sword', type: 'Longsword', size: 'medium', properties: ['Parry'] },
          { id: 'w2', name: 'Big sword', type: 'Longsword', size: 'heavy', properties: ['Parry'] }
        ],
        items: ["Dungeoneer's kit", 'Lucky coin']
      }
    });
    expect(s.inventory.armor[0]).toMatchObject({ ref: 'mm:medium-armor', name: 'Mail' });
    expect(s.inventory.weapons[0].ref).toBe('mm:longsword');
    // Edited away from the file: kept as a custom weapon.
    expect(s.inventory.weapons[1].ref).toBeUndefined();
    expect(s.inventory.weapons[1].size).toBe('heavy');
    expect(s.inventory.items.map((i) => [i.ref, i.name])).toEqual([['mm:dungeoneers-kit', "Dungeoneer's kit"], [undefined, 'Lucky coin']]);
  });

  it('keeps a reference this device cannot find, with the numbers saved alongside it', () => {
    const [s] = importFile({
      format: 'hexmarch-character', version: 3, rules: 'mm', name: 'Hansa', origin: 'human',
      class: { name: 'fighter', levelups: [{ level: 1 }] },
      abilities: { con: 0, str: 0, dex: 0, int: 0, wis: 0, cha: 0 },
      inventory: {
        weapons: [{ id: 'w1', ref: 'hansa:ordensschwert', name: 'Ordensschwert', type: 'Ordensschwert', size: 'heavy', encumbrance: 1 }],
        items: [{ id: 'i1', ref: 'hansa:seal', name: 'Seal of the Order', qty: 2 }]
      }
    });
    expect(s.inventory.weapons[0]).toMatchObject({ ref: 'hansa:ordensschwert', size: 'heavy', encumbrance: 1 });
    expect((writeSheet(s) as any).inventory.weapons[0].size).toBe('heavy');
    expect(s.inventory.items[0]).toEqual({ id: 'i1', ref: 'hansa:seal', name: 'Seal of the Order', qty: 2 });
  });
});

describe('magic items (item + dweomer)', () => {
  const sheetWith = (inventory: object) => importFile({
    format: 'hexmarch-character', version: 3, rules: 'mm', name: 'M', origin: 'human',
    class: { name: 'fighter', levelups: [{ level: 1 }] },
    abilities: { con: 0, str: 0, dex: 0, int: 0, wis: 0, cha: 0 },
    inventory
  })[0];

  it('turns a written enchantment into a dweomer when the file has it', () => {
    const s = sheetWith({
      weapons: [
        { id: 'w1', type: 'Longsword', enchantment: 'Flametongue' },
        { id: 'w2', type: 'Dagger', enchantment: 'Blessed by Saint Olaf' }
      ]
    });
    expect(s.inventory.weapons[0].enchantment).toEqual({ ref: 'mm:flametongue', name: 'Flametongue' });
    expect(s.inventory.weapons[1].enchantment).toEqual({ name: 'Blessed by Saint Olaf' });
  });

  it('saves the rarity only when the dweomer leaves it open', () => {
    const s = sheetWith({
      weapons: [{ id: 'w1', ref: 'mm:shield', name: 'Shield', enchantment: { ref: 'mm:mirror-shield', rarity: 'common' } }],
      items: [{ id: 'i1', name: 'Ring of Elemental Power', enchantment: { ref: 'mm:ring-of-elemental-power', rarity: 'rare', charges: 3, quality: 'fair' } }]
    });
    const saved = writeSheet(s) as any;
    expect(saved.inventory.weapons[0].enchantment).toEqual({ ref: 'mm:mirror-shield', name: 'Mirror Shield' });
    expect(saved.inventory.items[0].enchantment).toEqual({ ref: 'mm:ring-of-elemental-power', name: 'Ring of Elemental Power', rarity: 'rare', charges: 3, quality: 'fair' });
    expect(readSheet(JSON.parse(JSON.stringify(saved)))).toEqual(s);
  });

  it('accepts a bare dweomer reference', () => {
    const s = sheetWith({ armor: [{ id: 'a1', type: 'heavy', enchantment: 'mm:orichalc-plate' }] });
    expect(s.inventory.armor[0].enchantment).toEqual({ ref: 'mm:orichalc-plate', name: 'Orichalc Plate' });
  });
});

describe('level-up steps from the rules (rules.json "levelup")', () => {
  const make = (classId: string) => createSheet({ name: 'L', rules: 'e9', origin: 'human', classId, abilities, talentBase: defaultTalents(abilities) });
  const dos = (classId: string, levels = 0) => {
    const s = make(classId);
    for (let i = 0; i < levels; i++) levelUp(s, { hpRoll: 3 });
    return levelSteps(s).steps.map((x) => x.step);
  };
  it('gives each class its own steps', () => {
    // E9 2E has no feats (they are Materia Mundi's, in the mm-feats option).
    expect(dos('fighter')).toEqual(['throws', 'hp', 'schedule']);
    expect(dos('expert')).toEqual(['saves', 'hp', 'train', 'schedule']);
    expect(dos('wizard')).toEqual(['saves', 'hp', 'schedule']);
  });
  it('rolls the rules hit die plus the hitbonus formula', () => {
    const s = make('fighter');
    const e = levelUp(s, { feat: 'Cleave' }, () => 0.99);
    // d6 rolls 6; Con -1 plus the fighter's hit die bonus.
    expect(e.hp).toBe(6 - 1 + rulesFor('e9').getClass('fighter').hitDieBonus);
    expect(e.feat).toBe('Cleave');
  });
});

describe('options change level-up steps by name', () => {
  it('replaces a step field by field and adds new ones after', async () => {
    const { extendRules } = await import('../rules/rules');
    const base = rulesFor('e9').options;
    const out = extendRules(base, { id: 'x', name: 'X', levelup: [{ step: 'feat', do: 'feat', label: 'Feat', when: 'mod(me.level, 2) == 0', unique: true }, { step: 'extra', do: 'say', label: 'More.' }] } as any);
    const out2 = extendRules(out, { id: 'y', name: 'Y', levelup: [{ step: 'feat', when: 'mod(me.level, 2) == 1' }] } as any);
    expect(out.levelup!.find((s) => s.step === 'feat')).toMatchObject({ when: 'mod(me.level, 2) == 0' });
    expect(out2.levelup!.find((s) => s.step === 'feat')).toMatchObject({ when: 'mod(me.level, 2) == 1' });
    expect(out.levelup!.at(-1)!.step).toBe('extra');
    expect(out2.levelup!.find((s) => s.step === 'feat')).toMatchObject({ do: 'feat', unique: true });
    expect(out.creation!.map((s) => s.step)).toEqual(base.creation!.map((s) => s.step));
  });
});

describe('a creation feat step', () => {
  it('records the level-one feat in the chronicle', () => {
    const s = createSheet({ name: 'F', rules: 'e9', origin: 'human', classId: 'fighter', abilities, talentBase: defaultTalents(abilities), firstFeat: ' Cleave ' });
    expect(s.class.levelups[0].feat).toBe('Cleave');
  });
});
