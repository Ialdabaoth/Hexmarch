import { describe, expect, it } from 'vitest';
import {
  Character, freshState, attackThresholds, defaultTalents, quickFollower, rollAbilities, saveThreshold,
  talentSpreadValid, talentThreshold, xpToNext, zeroAbilities
} from './character';
import { createSheet, levelUp, readSheet, writeSheet } from './sheet';
import { preparedOf } from './resources';
import { rollName, thresholdCheck } from './checks';
import { abilityFromRoll, maxFollowers, originLabel, rulesFor } from '../rules/rules';

const mm = rulesFor('mm');
const e9 = rulesFor('e9');

const seq = (values: number[], sides = 6) => {
  let i = 0;
  return () => (values[i++ % values.length] - 1) / sides;
};

// Holly, the example Scout on p. 7.
const hollyAbilities = { con: -1, str: 0, dex: 2, int: 0, wis: 0, cha: 1 };
const hollySheet = () =>
  createSheet({
    name: 'Holly',
    origin: 'human',
    classId: 'expert',
    abilities: hollyAbilities,
    talentBase: defaultTalents(hollyAbilities),
    firstTraining: 'stealth'
  });

describe('rules', () => {
  it('converts 3d6 to abilities', () => {
    expect([3, 4, 8, 9, 12, 13, 16, 18].map((t) => abilityFromRoll(t))).toEqual([-3, -2, -1, 0, 0, 1, 2, 3]);
  });

  it('rolls origins', () => {
    const origin = (...rolls: number[]) => mm.rollOrigin(() => rolls.shift()!).origin;
    expect(origin(2)).toBe('human');
    expect(origin(4)).toBe('human');
    expect(origin(5)).toBe('dwarf');
    // The fey table is 2d6 (bestiary p. 133): each die is its own roll.
    expect(origin(6, 1, 1)).toBe('elf');
    expect(origin(6, 4, 4)).toBe('gnome');
    const faun = mm.rollOrigin(((r) => () => r.shift()!)([6, 4, 5, 5]));
    expect(faun).toMatchObject({ origin: 'beastfolk-wise', subtype: 'owl-faun' });
    expect(faun.steps.map((s) => [s.table, s.roll])).toEqual([['Origin', 6], ['Fey origin', 9], ['Faun subtype', 5]]);
    const pucca = mm.rollOrigin(((r) => () => r.shift()!)([6, 5, 5, 1, 1]));
    expect(pucca).toMatchObject({ origin: 'beastfolk', subtype: 'arktoi', form: 'Bear' });
    expect(originLabel(mm, pucca.origin, pucca.subtype, pucca.form)).toBe('Arktoi (Bear)');
  });

  it('gives a troll the enhanced ability of its element, or lets the player pick on a 12', () => {
    const troll = (...rolls: number[]) => mm.rollOrigin(() => rolls.shift()!);
    const stone = troll(6, 6, 6, 1, 1);
    expect(stone).toMatchObject({ origin: 'troll', subtype: 'stone' });
    expect(mm.originFor('troll', stone.subtype).enhanced).toEqual(['con']);
    expect(mm.originFor('troll', 'Flame-troll').enhanced).toEqual(['dex']);
    expect(troll(6, 6, 6, 6, 6)).toMatchObject({ origin: 'troll', choose: true });
    expect(mm.getOrigin('troll').classes).toEqual(['fighter+expert+druid']);
    const a = zeroAbilities();
    const s = createSheet({ rules: 'mm', name: 'Grum', origin: 'troll', subtype: 'Water-troll', classId: 'fighter+expert+druid', abilities: a, talentBase: defaultTalents(a), firstTraining: 'lore' });
    expect(readSheet(JSON.parse(JSON.stringify(writeSheet(s))))).toMatchObject({ origin: 'troll', subtype: 'Water-troll' });
  });

  it('matches the example sheet', () => {
    const c = new Character(hollySheet(), freshState());
    expect(attackThresholds(c)).toEqual({ melee: 14, ranged: 12 });
    expect(saveThreshold(c, 'con')).toBe(15);
    expect(saveThreshold(c, 'cha')).toBe(13);
    expect(c.hpMax).toBe(5);
    expect(talentThreshold(c, 'agility')).toBe(4);
    expect(talentThreshold(c, 'stealth')).toBe(4);
    expect(talentThreshold(c, 'bearing')).toBe(4);
  });

  it('gives fighters their hit die bonus', () => {
    expect(mm.startingHp(mm.me('fighter', { con: 0 }, 1))).toBe(8);
    expect(mm.startingHp(mm.me('expert', { con: -1 }, 1))).toBe(5);
    expect(mm.startingHp(mm.me('wizard', { con: -3 }, 1))).toBe(3);
  });

  it('drops the lowest die for enhanced abilities', () => {
    const { abilities, rolls } = rollAbilities(mm.getOrigin('dwarf'), seq([1, 6, 6, 6]));
    expect(rolls.con).toHaveLength(4);
    expect(rolls.int).toHaveLength(3);
    expect(abilities.con).toBe(3);
  });

  it('validates talent spreads', () => {
    const a = { ...zeroAbilities(), dex: 2, wis: -1 };
    const base = defaultTalents(a);
    expect(talentSpreadValid(a, base)).toBe(true);
    expect(talentSpreadValid(a, { ...base, finesse: 5 })).toBe(false);
    expect(talentSpreadValid(a, { ...base, finesse: 5, stealth: 4 })).toBe(true);
  });

  it('levels up by adding to the chronicle', () => {
    const sheet = hollySheet();
    expect(xpToNext(new Character(sheet, freshState()))).toBe(2);
    const entry = levelUp(sheet, { training: 'stealth', hpRoll: 3 });
    expect(entry).toEqual({ level: 2, hp: 3, stealth: 1 });
    const c = new Character(sheet, freshState());
    expect(c.level).toBe(2);
    expect(c.hpMax).toBe(8);
    expect(talentThreshold(c, 'stealth')).toBe(3);
    // Only fighters' attack throws improve with level (2E p. 9).
    expect(attackThresholds(c).ranged).toBe(12);
    expect(sheet.class.xp).toBe(0); // experience resets to zero on a new level (2E)
  });

  it('gives magic-users their scheduled training', () => {
    const a = zeroAbilities();
    const sheet = createSheet({ name: 'W', origin: 'human', classId: 'wizard', abilities: a, talentBase: defaultTalents(a) });
    expect(levelUp(sheet, { hpRoll: 2, training: 'stealth' })).toEqual({ level: 2, hp: 2, lore: 1 });
  });

  it('keeps damage when max HP grows', () => {
    const sheet = hollySheet();
    const state = { damage: 2, effects: [] };
    levelUp(sheet, { training: 'agility', hpRoll: 4 });
    const c = new Character(sheet, state);
    expect(c.sheet.hp()).toBe(9);
    expect(c.hp).toBe(7);
  });

  it('applies effects to live values only', () => {
    const c = new Character(hollySheet(), {
      damage: 0,
      effects: [
        { label: 'Potion of Might', target: 'str', amount: 1 },
        { label: 'Wet boots', target: 'stealth', amount: -1 },
        { label: 'Aid', target: 'hp', amount: 3 }
      ]
    });
    expect(c.abilities.str).toBe(1);
    expect(c.sheet.ability('str')).toBe(0);
    expect(attackThresholds(c).melee).toBe(13);
    expect(c.sheet.save('str')).toBe(14);
    expect(talentThreshold(c, 'stealth')).toBe(5);
    expect(c.sheet.talent('stealth')).toBe(4);
    expect(c.hp).toBe(8);
    expect(c.sheet.hp()).toBe(5);
  });

  it('follows the follower table', () => {
    expect([6, 5, 4, 3, 2].map(maxFollowers)).toEqual([1, 2, 3, 4, 5]);
    const f = quickFollower(mm, seq([1, 1, 1, 2, 3], 20));
    expect(f.classId).toBe('fighter');
    // No primes in 2E, so a follower starts at +0 everywhere.
    expect(Object.values(f.abilities).every((v) => v === 0)).toBe(true);
  });
});

describe('E9 rules', () => {
  const sheet = (classId: string, a = { con: 0, str: 1, dex: 2, int: 0, wis: 0, cha: 0 }) =>
    createSheet({ rules: 'e9', name: 'Test', origin: 'human', classId, abilities: a, talentBase: defaultTalents(a), firstTraining: 'stealth' });

  it('rolls on the E9 origin table: human only in 2E (p. 2)', () => {
    expect([1, 4, 6].map((n) => e9.rollOrigin(() => n).origin)).toEqual(['human', 'human', 'human']);
  });

  it('records the rules on the sheet', () => {
    const s = sheet('expert');
    expect(s.rules).toBe('e9');
    expect(new Character(s, freshState()).rules.name).toBe('E9');
  });

  it('only improves fighter attack throws with level (p. 11)', () => {
    const fighter = sheet('fighter');
    const expert = sheet('expert');
    for (const s of [fighter, expert]) {
      levelUp(s, { hpRoll: 3, training: 'agility' });
      levelUp(s, { hpRoll: 3, training: 'agility' });
    }
    const f = new Character(fighter, freshState());
    const x = new Character(expert, freshState());
    // Level 3, Str +1, Dex +2.
    expect(attackThresholds(f)).toEqual({ melee: 11, ranged: 10 });
    expect(attackThresholds(x)).toEqual({ melee: 13, ranged: 12 });
    expect(saveThreshold(x, 'dex')).toBe(10);
  });

  it('gives fighters 8 + Con and others 6 + Con (p. 5)', () => {
    expect(e9.startingHp(e9.me('fighter', { con: 1 }, 1))).toBe(9);
    expect(e9.startingHp(e9.me('priest', { con: -1 }, 1))).toBe(5);
  });

  it('lets experts train any talent at any level (p. 15)', () => {
    expect(e9.trainableAt(e9.getClass('expert'), 1)).toHaveLength(12);
    expect(mm.trainableAt(mm.getClass('expert'), 2)).toHaveLength(12);
  });

  it('rolls followers from the origin and class lists', () => {
    const f = quickFollower(e9, seq([1, 1, 2]));
    expect(f.origin).toBe('human');
    expect(e9.hasClass(f.classId)).toBe(true);
  });

  it('never goes below a 5+ throw', () => {
    expect(e9.throw(3 + 9)).toBe(5);
    expect(mm.throw(3 + 9)).toBe(5);
  });
});

describe('combined classes (Materia Mundi origins)', () => {
  const mm2 = rulesFor('mm');
  const a = { con: 1, str: 1, dex: 0, int: 1, wis: 1, cha: -1 };
  const dwarf = () =>
    createSheet({ rules: 'mm', name: 'Durin', origin: 'dwarf', classId: 'fighter+dweomersmith', abilities: a, talentBase: defaultTalents(a) });

  it('gives each origin its fixed class bundle', () => {
    expect(mm2.getOrigin('dwarf').classes).toEqual(['fighter+dweomersmith']);
    expect(mm2.getClass('fighter+expert+druid').name).toBe('Fighter / Expert / Druid');
    expect(mm2.hasClass('expert+druid')).toBe(true);
    expect(mm2.hasClass('expert+wizardry')).toBe(false);
  });

  it('levels every part together', () => {
    const s = dwarf();
    const cls = mm2.getClass('fighter+dweomersmith');
    expect(cls.hitDieBonus).toBe(2);
    expect(preparedOf(cls)?.pool.id).toBe('prepared');
    levelUp(s, { hpRoll: 4, feat: 'Cleave' });
    const c = new Character(s, freshState());
    // Fighter part: attack throws improve with level.
    expect(attackThresholds(c).melee).toBe(12);
    expect(c.sheet.levels()[1].feat).toBe('Cleave');
    expect(c.sheet.levels()[1].training.length).toBeGreaterThan(0);
  });

  it('costs three times the experience for an elf\'s three classes, whatever the abilities', () => {
    const elfA = { ...zeroAbilities(), str: 1, dex: -1, wis: 1 };
    const s = createSheet({ rules: 'mm', name: 'Ael', origin: 'elf', classId: 'fighter+expert+druid', abilities: elfA, talentBase: defaultTalents(elfA), firstTraining: 'lore' });
    // 2E has no prime abilities: level 2 costs 2, paid once for each of the three classes.
    expect(xpToNext(new Character(s, freshState()))).toBe(6);
  });

  it('costs twice the experience for two classes', () => {
    const gnomeA = { ...zeroAbilities(), wis: 1, int: 1 };
    const s = createSheet({ rules: 'mm', name: 'Pip', origin: 'gnome', classId: 'expert+druid', abilities: gnomeA, talentBase: defaultTalents(gnomeA), firstTraining: 'alertness' });
    expect(xpToNext(new Character(s, freshState()))).toBe(4);
  });

  it('keeps both trainings when two classes train the same talent', () => {
    const gnomeA = { ...zeroAbilities(), wis: 1, int: 1 };
    const s = createSheet({ rules: 'mm', name: 'Pip', origin: 'gnome', classId: 'expert+druid', abilities: gnomeA, talentBase: defaultTalents(gnomeA), firstTraining: 'alertness' });
    levelUp(s, { training: 'agility', hpRoll: 3 });
    levelUp(s, { training: 'agility', hpRoll: 3 });
    const before = new Character(s, freshState()).talents.survival;
    // Level 4: the expert picks Survival and the druid trains it on schedule.
    const entry = levelUp(s, { training: 'survival', hpRoll: 3 });
    expect(entry.survival).toBe(2);
    expect(new Character(s, freshState()).talents.survival).toBe(Math.max(2, before - 2));
  });
});

describe('checks', () => {
  it('uses the better die when easy and the worse when hard', () => {
    const d20 = rulesFor('e9').throwDice('save');
    const easy = thresholdCheck({ who: 'x', label: 'y', dice: d20, threshold: 14, mod: { step: 'easy', names: ['Easy'] } }, seq([5, 15], 20));
    expect(easy.total).toBe(15);
    expect(easy.outcome).toBe('success');
    expect(easy.mods).toBe('Easy');
    const hard = thresholdCheck({ who: 'x', label: 'y', dice: d20, threshold: 14, mod: { step: 'hard' } }, seq([5, 15], 20));
    expect(hard.outcome).toBe('failure');
  });

  it('adds what the modifiers add', () => {
    const d20 = rulesFor('e9').throwDice('save');
    const r = thresholdCheck({ who: 'x', label: 'Save', dice: d20, threshold: 14, mod: { add: 1, names: ['Cover', 'Light'] } }, seq([13], 20));
    expect(r.total).toBe(14);
    expect(r.outcome).toBe('success');
    expect(r.detail).toBe('D20 vs. 14+: 13 + 1 → 14');
    expect(rollName(r)).toBe('x - Save (Cover, Light)');
  });

  it('scores improved critical hits', () => {
    const dice = rulesFor('e9').throwDice('attack');
    const r = thresholdCheck({ who: 'x', label: 'y', dice, threshold: 9, improvedCritical: true }, seq([19], 20));
    expect(r.outcome).toBe('critical');
    // Without the class feature only a natural 20 is a critical hit.
    expect(thresholdCheck({ who: 'x', label: 'y', dice, threshold: 9 }, seq([19], 20)).outcome).toBe('success');
    expect(thresholdCheck({ who: 'x', label: 'y', dice, threshold: 9 }, seq([20], 20)).outcome).toBe('critical');
  });

  it("rolls the rules' own throw dice (2d6, easy 3d6 keep the best two)", () => {
    const dice = { dice: '2d6', spectrum: { easy: '3d6kh2', hard: '3d6kl2' }, critical: { roll: 12, improved: { target: 6, by: 5 } } };
    const easy = thresholdCheck({ who: 'x', label: 'y', dice, threshold: 9, mod: { step: 'easy' } }, seq([1, 4, 5], 6));
    expect(easy.total).toBe(9);
    expect(easy.outcome).toBe('success');
    expect(easy.detail).toBe('2D6 vs. 9+: [~~1~~, 4, 5] → 9');
    expect(thresholdCheck({ who: 'x', label: 'y', dice, threshold: 6, improvedCritical: true }, seq([5, 6], 6)).outcome).toBe('critical');
  });
});

describe('creation from the rules (rules.json "creation")', () => {
  it('lists the steps in order and skips one whose "when" fails', () => {
    const e9 = rulesFor('e9');
    expect(e9.creation.map((s) => s.do)).toEqual(['origin', 'roll', 'spread', 'class', 'pick', 'train', 'name']);
    const domain = e9.creation.find((s) => s.do === 'pick')!;
    expect(e9.stepApplies(domain, e9.me('priest', {}, 1))).toBe(true);
    expect(e9.stepApplies(domain, e9.me('wizard', {}, 1))).toBe(false);
    const train = e9.creation.find((s) => s.do === 'train')!;
    expect(e9.stepApplies(train, e9.me('expert', {}, 1))).toBe(true);
    expect(e9.stepApplies(train, e9.me('fighter', {}, 1))).toBe(false);
  });
});
