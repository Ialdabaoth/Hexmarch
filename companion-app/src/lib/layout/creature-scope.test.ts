import { describe, expect, it } from 'vitest';
import { BESTIARY, isHuge } from '../../bestiary/bestiary';
import { rulesFor } from '../../rules/rules';
import { creatureScope, type PrintMonster } from './creature-scope';
import { LAYOUTS } from './layouts';
import { keysIn } from './parse';
import { has, lookup } from './values';

const mm = rulesFor('mm');

describe('creature cards', () => {
  const monsters = BESTIARY.list() as PrintMonster[];

  it('fills every value the card front and the creature back show, for every creature', () => {
    const e9 = LAYOUTS['e9-core'];
    for (const m of monsters) {
      const scope = creatureScope(m, mm);
      for (const surface of ['card-front', 'creature-back'] as const)
        for (const k of keysIn(e9.surfaces[surface]!)) if (!k.local) expect(has(scope, k.key), `${m.name}: ${k.key}`).toBe(true);
    }
  });

  it("reads the stat block onto a character's card", () => {
    const rat = creatureScope(BESTIARY.get('mm:giant-rat') as PrintMonster, mm);
    expect(lookup(rat, 'me.name')).toBe('Giant Rat');
    expect(lookup(rat, 'me.mainName')).toBe('Bite');
    expect(lookup(rat, 'me.damage')).toBe('d6÷2');
    const con = (lookup(rat, 'me.abilities') as { id: string; score: string; threshold: number }[]).find((a) => a.id === 'con');
    expect(con).toMatchObject({ score: '-2', threshold: 16 });
    expect(lookup(rat, 'me.text')).toBe('Scavenging rodent; fights when cornered.');
  });

  it('sends huge creatures to a page', () => {
    expect(monsters.filter((m) => isHuge(m, mm)).length).toBeGreaterThan(0);
    expect(isHuge(BESTIARY.get('mm:giant-rat')!, mm)).toBe(false);
  });
});

describe('hit location charts', () => {
  it('reads chart rows into one table, across a blank line', async () => {
    const { textBlocks } = await import('./creature-scope');
    const b = textBlocks('Huge Size - consult the following chart:\n\n2, 3, 11 Tail 2x [hp] + 15 SP\n\n4 Right Foreleg 1x [hp] + 5 SP\n12 Head* ½ [hp] + 5 SP\n\n*Duck - The dragon can spend 1 ichor.');
    expect(b.map((x) => x.kind)).toEqual(['p', 'chart', 'p']);
    expect(b[1]).toEqual({ kind: 'chart', rows: [
      { roll: '2, 3, 11', location: 'Tail', hp: '2x [hp] + 15 SP' },
      { roll: '4', location: 'Right Foreleg', hp: '1x [hp] + 5 SP' },
      { roll: '12', location: 'Head*', hp: '½ [hp] + 5 SP' }
    ] });
    expect(textBlocks('6-8 Body 500 hp, 200 SP')[0]).toEqual({ kind: 'chart', rows: [{ roll: '6-8', location: 'Body', hp: '500 hp, 200 SP' }] });
  });
});
