import { describe, expect, it } from 'vitest';
import { Character, attackThresholds, classLevel, defaultTalents, freshState, xpToNext } from './character';
import { createSheet, levelSteps, levelUp, readSheet, takeSecondClass, writeSheet } from './sheet';
import { nextTrack, tracks } from './dualclass';

// Dual-classing (Compendium 2E p. 284; Heph 2026-12-09): own-track XP until the second class catches up, then 2x;
// saves and hit dice follow the highest class.
const a = { con: 0, str: 1, dex: 0, int: 0, wis: 0, cha: 0 };
const fighter = (level: number) => {
  const s = createSheet({ name: 'D', rules: 'e9', origin: 'human', classId: 'fighter', abilities: a, talentBase: defaultTalents(a) });
  for (let i = 1; i < level; i++) levelUp(s, { hpRoll: 3 });
  return s;
};
const char = (s: ReturnType<typeof fighter>) => new Character(s, freshState());

describe('dual-classing', () => {
  it('starts the second class at a catching-up level 1 that costs all XP', () => {
    const s = fighter(5);
    s.class.xp = 4;
    const e = takeSecondClass(s, 'wizard', {}, () => 0.5);
    expect(s.class.name).toBe('fighter+wizard');
    expect(s.class.xp).toBe(0);
    expect(e).toMatchObject({ class: 'wizard', catchup: true, hp: 0 });
    const c = char(s);
    expect(c.level).toBe(5);
    expect(classLevel(c, 'wizard')).toBe(1);
    // Its own track, no multiple, while it catches up.
    expect(xpToNext(c)).toBe(2);
  });

  it('gives a catching-up level no hit die and no throw change', () => {
    const s = fighter(5);
    takeSecondClass(s, 'wizard');
    expect(levelSteps(s).steps.map((x) => x.step)).toEqual(['schedule']);
  });

  it('alternates once the classes match, at the combined XP, and saves follow the highest class', () => {
    const s = fighter(3);
    takeSecondClass(s, 'wizard');
    levelUp(s, {});
    levelUp(s, {});
    expect(tracks(s)).toMatchObject({ baseLevel: 3, secondLevel: 3, parity: true });
    expect(nextTrack(tracks(s))).toBe('choose');
    expect(xpToNext(char(s))).toBe(8);
    const melee = attackThresholds(char(s)).melee;
    const e = levelUp(s, { track: 'base', hpRoll: 4 });
    expect(e).toMatchObject({ class: 'fighter', hp: 4 });
    expect(e.catchup).toBeUndefined();
    expect(char(s).level).toBe(4);
    // The fighter's own level drives attack throws.
    expect(attackThresholds(char(s)).melee).toBe(melee - 1);
    expect(nextTrack(tracks(s))).toBe('second');
    expect(levelSteps(s).steps.map((x) => x.step)).toEqual(['saves', 'hp', 'schedule']);
  });

  it('round-trips through a file', () => {
    const s = fighter(2);
    takeSecondClass(s, 'wizard');
    const back = readSheet(JSON.parse(JSON.stringify(writeSheet(s))));
    expect(back.class).toMatchObject({ name: 'fighter+wizard', second: 'wizard' });
    expect(back.class.levelups.at(-1)).toMatchObject({ class: 'wizard', catchup: true });
  });
});
