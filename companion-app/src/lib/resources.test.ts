import { describe, expect, it } from 'vitest';
import { byCircle, slotCasts, checkPreparations, costOf, listEntries, prepTags, counterMax, emptySlots, ensureHoldings, listLimit, offered, poolEffect, refreshPools, usedOf, type Holdings } from './resources';
import { RULESETS, type CharacterClass, type ClassResources, type ResourcePool } from '../rules/rules';

const STD = [[1], [2], [2, 1], [2, 2], [2, 2, 1], [2, 2, 2], [0, 3, 2, 1], [0, 2, 2, 2], [0, 0, 3, 2, 1]];
const c = (...circles: number[]) => circles.map((circle) => ({ circle }));

describe('checkPreparations', () => {
  it('allows what the level table allows', () => {
    expect(checkPreparations(STD, 3, c(1, 1, 2)).over).toEqual([]);
  });
  it('flags preparations beyond the count', () => {
    expect(checkPreparations(STD, 1, c(1, 1)).over).toEqual([1]);
  });
  it('flags circles above the level', () => {
    expect(checkPreparations(STD, 2, c(2)).over).toEqual([0]);
    expect(checkPreparations(STD, 2, c(2)).maxCircle).toBe(1);
  });
  it('lets lower circles fill higher slots', () => {
    // Level 7 has no first-circle slots, but first-circle magic fits in higher ones.
    expect(checkPreparations(STD, 7, c(1, 1, 1, 1, 1, 1)).over).toEqual([]);
    expect(checkPreparations(STD, 7, c(1, 1, 1, 1, 1, 1, 1)).over).toEqual([6]);
  });
  it('keeps the high slot for high magic', () => {
    expect(checkPreparations(STD, 3, c(1, 1, 2)).over).toEqual([]);
    expect(checkPreparations(STD, 3, c(1, 2, 2)).over).toEqual([2]);
  });
});

describe('pool effects (wizard armor)', () => {
  const rules = RULESETS[0];
  const LIGHT = "me.slots.armor and me.slots.armor.type == 'light'";
  const effects = (light: number[], blocked: string): ClassResources => ({
    effects: [{ pool: 'prepared', less: light, if: LIGHT }, { block: 'prepared', if: blocked, by: "if(me.slots.off and me.slots.off.shield, me.slots.off.name, me.slots.armor.name)" }]
  });
  const MM = effects([1, 1, 1, 1, 1], "me.slots.armor and has(['medium', 'heavy'], me.slots.armor.type)");
  const E9 = effects([1, 1], "me.slots.armor and has(['medium', 'heavy'], me.slots.armor.type) or me.slots.off and me.slots.off.shield");
  // What the effects read: me.slots (worn armor, a held shield).
  const wearing = (type?: string, shield = false) => ({ slots: { armor: type ? { type, name: `${type} coat` } : false, off: shield ? { shield: true, name: 'Buckler' } : false } });
  it('light armor costs one of each circle (MM)', () => {
    const { penalty, blockedBy } = poolEffect(rules, MM, 'prepared', wearing('light'));
    expect(blockedBy).toBeUndefined();
    expect(checkPreparations(STD, 5, [], penalty).allowed).toEqual([1, 1, 0]);
  });
  it('light armor costs a first and second (E9)', () => {
    expect(checkPreparations(STD, 5, [], poolEffect(rules, E9, 'prepared', wearing('light')).penalty).allowed).toEqual([1, 1, 1]);
  });
  it('heavier armor or an E9 shield blocks casting, named by the item', () => {
    expect(poolEffect(rules, MM, 'prepared', wearing('heavy')).blockedBy).toBe('heavy coat');
    expect(poolEffect(rules, MM, 'prepared', wearing(undefined, true)).blockedBy).toBeUndefined();
    expect(poolEffect(rules, E9, 'prepared', wearing(undefined, true)).blockedBy).toBe('Buckler');
    expect(poolEffect(rules, undefined, 'prepared', wearing('heavy', true))).toEqual({ penalty: [], blockedBy: undefined, lessened: false });
    expect(poolEffect(rules, E9, 'other', wearing('heavy')).blockedBy).toBeUndefined();
  });
});

describe('same-rank slots', () => {
  it('holds "same" keeps each entry to its own rank', () => {
    expect(checkPreparations(STD, 7, c(1), [], 'same').over).toEqual([0]);
    expect(checkPreparations(STD, 3, c(1, 2), [], 'same').over).toEqual([]);
  });
});

describe('listLimit', () => {
  const KNOWN = [4, 6, 8, 10, 12, 15, 20, 30, null];
  it('follows a list size table', () => {
    expect(listLimit({ id: 'g', label: 'G', size: KNOWN }, 1)).toBe(4);
    expect(listLimit({ id: 'g', label: 'G', size: KNOWN }, 8)).toBe(30);
    expect(listLimit({ id: 'g', label: 'G', size: KNOWN }, 9)).toBeNull();
    expect(listLimit({ id: 'g', label: 'G' }, 3)).toBeUndefined();
  });
});

describe('emptySlots', () => {
  it('lists the slots a level has left open, lowest circle first', () => {
    const slots = [[1], [2], [2, 1], [2, 2]];
    expect(emptySlots(checkPreparations(slots, 4, [{ circle: 1 }]))).toEqual([1, 2, 2]);
    expect(emptySlots(checkPreparations(slots, 4, [{ circle: 2 }, { circle: 1 }]))).toEqual([1, 2]);
    expect(emptySlots(checkPreparations(slots, 4, []))).toEqual([1, 1, 2, 2]);
  });
});

describe('byCircle', () => {
  it('orders by circle, keeping sheet indexes and the added order within a circle', () => {
    const list = [{ circle: 2, magic: 'a' }, { circle: 1, magic: 'b' }, { circle: 2, magic: 'c' }, { circle: 1, magic: 'd' }];
    expect(byCircle(list).map(({ entry, i }) => `${entry.magic}${i}`)).toEqual(['b1', 'd3', 'a0', 'c2']);
  });
});

describe('counter and free pools (CHARACTER_MODEL 4.3)', () => {
  const points: ResourcePool = { id: 'points', label: 'Spell points', kind: 'counter', rank: 'circle', from: 'spellbook', max: [4, 6, 9], cost: { map: { '1': 1, '2': 2, '3': 3 } }, refresh: 'rest' };
  const sage = {
    id: 'sage', name: 'Sage', kind: 'magic-user', page: 1, hitDieBonus: 0, gear: '', features: [],
    resources: { lists: [{ id: 'spellbook', label: 'Spellbook', rank: 'circle' }], pools: [points, { id: 'cantrips', label: 'Cantrip', kind: 'free', from: 'spellbook' }, { id: 'prepared', label: 'Prepared spell', kind: 'slots', from: 'spellbook', table: [[1]], refresh: 'rest' }] }
  } as CharacterClass;
  const e9 = RULESETS.find((r) => r.id === 'e9')!;

  it('gives the sheet a place for each list and pool, keeping what it holds', () => {
    expect(ensureHoldings(sage, { spellbook: [{ magic: 'Light', circle: 1 }] })).toEqual({ spellbook: [{ magic: 'Light', circle: 1 }], points: { used: 0 }, prepared: [] });
  });
  it('sizes a counter by level, less effects', () => {
    expect(counterMax(points, 2)).toBe(6);
    expect(counterMax(points, 9)).toBe(9);
    expect(counterMax(points, 2, 2)).toBe(4);
    expect(counterMax({ ...points, max: 3 }, 5)).toBe(3);
  });
  it('costs by rank, 1 when the rules give none', () => {
    expect(costOf(e9, points, 3)).toBe(3);
    expect(costOf(e9, { ...points, cost: undefined }, 3)).toBe(1);
  });
  it('refreshes every pool the event brings back', () => {
    const held: Holdings = { spellbook: [], points: { used: 3 }, prepared: [{ magic: 'Light', circle: 1, spent: true }] };
    expect(refreshPools(sage, held, 'rest')).toEqual(['Spell points', 'Prepared spell']);
    expect(usedOf(held, 'points')).toBe(0);
    expect(held.prepared).toEqual([{ magic: 'Light', circle: 1, spent: false }]);
    expect(refreshPools(sage, held, 'day')).toEqual([]);
  });
});

describe('lists known whole and pools prepared by tag (2E priests and druids)', () => {
  const mm = RULESETS.find((r) => r.id === 'mm')!;
  const glamours = { id: 'glamours', label: 'Glamours', holds: { system: 'primal' }, rank: 'circle', all: true };

  it('a list known whole is every catalog entry it holds', () => {
    const all = listEntries(mm, glamours, { resources: {}, inventory: { items: [] } });
    expect(all.length).toBe(mm.equipment.magicOf('primal').length);
    expect(all.map((e) => e.magic)).toContain('Earthquake');
  });
  it('offers each first tag, and casts any entry of the tag up to the slot circle', () => {
    expect(prepTags(mm, glamours)).toEqual(['Air', 'Beast', 'Dream', 'Flame', 'Song', 'Stone', 'Water', 'Wood', 'Wyrd']);
    expect(slotCasts(mm, glamours, undefined, { tag: 'Stone', circle: 2 }).map((e) => e.magic)).toEqual(['Iron Ward', 'Tremorsense']);
  });
});

describe('a pool can leave entries off its prepare lists ("offer")', () => {
  it('keeps what the formula says no to off, and everything on when it fails', () => {
    const mm = RULESETS.find((r) => r.id === 'mm')!;
    const miracle = mm.equipment.magicOf('divine').find((m) => m.tags?.[0] === 'Common')!;
    const other = mm.equipment.magicOf('divine').find((m) => m.tags?.[0] && m.tags[0] !== 'Common')!;
    const pool = { id: 'prepared', label: 'Prayer', kind: 'slots', offer: "not has([me.domain, 'Common'], entry.tags[0])" } as ResourcePool;
    const e = (m: typeof miracle) => ({ ref: m.ref, magic: m.name, circle: 1 });
    expect(offered(mm, pool, { domain: 'Sun' }, e(miracle))).toBe(false);
    expect(offered(mm, pool, { domain: other.tags![0] }, e(other))).toBe(false);
    expect(offered(mm, pool, { domain: 'Nothing' }, e(other))).toBe(true);
    expect(offered(mm, { ...pool, offer: 'nonsense(' }, {}, e(miracle))).toBe(true);
    expect(offered(mm, { ...pool, offer: undefined }, {}, e(miracle))).toBe(true);
  });
});

describe('pool effects read the slots (e9-core wizard)', () => {
  it('blocks a wizard in medium armor or with a shield, and names what does it; reads pools', async () => {
    const { createSheet } = await import('./sheet');
    const { Character, defaultTalents, freshState, meOf } = await import('./character');
    const { newArmor, newWeapon } = await import('./gear');
    const e9 = RULESETS.find((r) => r.id === 'e9')!;
    const a = { con: 0, str: 0, dex: 1, int: 2, wis: 0, cha: 0 };
    const s = createSheet({ name: 'W', origin: 'human', classId: 'wizard', abilities: a, talentBase: defaultTalents(a), rules: 'e9' } as never);
    const res = e9.getClass('wizard').resources;
    const chain = newArmor(e9, 'medium', 'Chain shirt');
    s.inventory.armor.push(chain);
    s.inventory.equipped.armor = chain.id;
    expect(poolEffect(e9, res, 'prepared', meOf(new Character(s, freshState()))).blockedBy).toBe('Chain shirt');
    delete s.inventory.equipped.armor;
    const shield = newWeapon(e9, 'Shield');
    s.inventory.weapons.push(shield);
    s.inventory.equipped.off = shield.id;
    const c = new Character(s, freshState());
    expect(poolEffect(e9, res, 'prepared', meOf(c)).blockedBy).toBe(shield.name);
    expect(e9.value('me.pools.prepared.spent', meOf(c))).toBe(0);
  });
});
