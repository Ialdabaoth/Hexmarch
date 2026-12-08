import { describe, expect, it } from 'vitest';
import { BESTIARY } from '../../bestiary/bestiary';
import { creatureScope, isHuge, type PrintMonster } from './creature-scope';
import { LAYOUTS } from './layouts';
import { keysIn } from './parse';
import { has, lookup } from './values';

describe('creature cards', () => {
  const monsters = BESTIARY.list() as PrintMonster[];

  it('fills every value the card front and the creature back show, for every creature', () => {
    const e9 = LAYOUTS['e9-core'];
    for (const m of monsters) {
      const scope = creatureScope(m);
      for (const surface of ['card-front', 'creature-back'] as const)
        for (const k of keysIn(e9.surfaces[surface]!)) if (!k.local) expect(has(scope, k.key), `${m.name}: ${k.key}`).toBe(true);
    }
  });

  it("reads the stat block onto a character's card", () => {
    const rat = creatureScope(BESTIARY.get('mm:giant-rat') as PrintMonster);
    expect(lookup(rat, 'd.name')).toBe('Giant Rat');
    expect(lookup(rat, 'd.mainName')).toBe('Bite');
    expect(lookup(rat, 'd.damage')).toBe('d6÷2');
    const con = (lookup(rat, 'd.abilities') as { id: string; score: string; threshold: number }[]).find((a) => a.id === 'con');
    expect(con).toMatchObject({ score: '-2', threshold: 16 });
    expect(lookup(rat, 'd.text')).toBe('Scavenging rodent; fights when cornered.');
  });

  it('sends huge creatures to a page', () => {
    expect(monsters.filter(isHuge).length).toBeGreaterThan(0);
    expect(isHuge(BESTIARY.get('mm:giant-rat')!)).toBe(false);
  });
});
