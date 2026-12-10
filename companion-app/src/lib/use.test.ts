import { describe, expect, it } from 'vitest';
import { RULESETS, Ruleset, type ResourcePool } from '../rules/rules';
import { usePool } from './use';
import { catalogOf, prepTags, preparedOf, slotCasts } from './resources';

const mm = RULESETS.find((r) => r.id === 'mm')!;

describe('using from a pool (rules "use" procedures)', () => {
  const pool: ResourcePool = { id: 'p', label: 'Prepared spell', kind: 'slots' };
  it('just spends without a procedure', () => {
    expect(usePool(mm, 'A', pool, { magic: 'Light', circle: 1 }, 1)).toEqual({ spend: true });
  });
  it('logs a missing procedure and still spends', () => {
    const r = usePool(mm, 'A', { ...pool, use: 'no-such-thing' }, { magic: 'Light', circle: 1 }, 1);
    expect(r.spend).toBe(true);
    expect(r.log?.detail).toMatch(/no "no-such-thing"/);
  });
  it('runs the druid bardsong procedure with the circle, when the rules have one', () => {
    const songs = (mm.getClass('druid').resources?.pools ?? []).find((p) => p.use === 'bardsong');
    if (!songs) return; // mm-core without bardsongs
    const r = usePool(mm, 'A', songs, { magic: 'Song', circle: 3 }, 5, { charm: 4 }, () => 4);
    expect(r.run?.rolls.filter((x) => x.label === 'Charm check').length).toBe(3);
    expect(r.log?.label).toBe(`${songs.label}: Song`);
  });
});

describe('what a slot can be cast as (pool "casts", a list with the default first)', () => {
  it('a tag slot casts its own tag, then what the formula adds (2E Beast glamours from any talisman)', () => {
    const prep = preparedOf(mm.getClass('druid'))!;
    if (!prep.pool.tags) return; // mm-core before the materia fix
    expect(prepTags(mm, prep.list, prep.pool)).not.toContain('Beast');
    expect(catalogOf(mm, prep.list).some((m) => m.tags?.[0] === 'Song')).toBe(false);
    const own = slotCasts(mm, prep.list, { ...prep.pool, casts: undefined }, { tag: 'Stone', circle: 5 }).map((m) => m.magic);
    expect(own).toContain('Earthquake');
    expect(own.every((n) => mm.equipment.findMagic(n, 'primal')?.tags?.[0] === 'Stone')).toBe(true);
    const cast = slotCasts(mm, prep.list, { ...prep.pool, casts: "[slot.tag, 'Beast']" }, { tag: 'Stone', circle: 5 }).map((m) => mm.equipment.findMagic(m.magic, 'primal')?.tags?.[0]);
    expect(cast[0]).toBe('Stone');
    expect(cast).toContain('Beast');
    expect(cast.lastIndexOf('Stone')).toBeLessThan(cast.indexOf('Beast'));
  });

  // The tags and opposing pairs are the module's; this test gives its own (a priest's domain, say).
  const prep = preparedOf(mm.getClass('priest'))!;
  const divine = mm.equipment.magicOf('divine');
  const [a, b] = [...new Set(divine.map((m) => m.tags?.[0]).filter(Boolean))] as string[];
  const pool: ResourcePool = { ...prep.pool, casts: `if(slot.tag == lookup(mechanics.opposite, me.creed), [], [me.creed])` };
  const rules = new Ruleset({ ...mm.options, mechanics: { ...mm.mechanics, opposite: { [a]: b, [b]: a } } as typeof mm.mechanics });
  it('an entry slot casts what it holds first, then the listed tags up to its rank, as the formula decides', () => {
    const ofA = divine.find((m) => m.tags?.[0] === a)!;
    const ofB = divine.find((m) => m.tags?.[0] === b)!;
    const names = slotCasts(rules, prep.list, pool, { ref: ofA.ref, circle: 9 }, { creed: a }).map((m) => m.magic);
    expect(names[0]).toBe(ofA.name);
    expect(names.length).toBeGreaterThan(1);
    expect(names.every((n) => mm.equipment.findMagic(n, 'divine')?.tags?.[0] === a)).toBe(true);
    expect(slotCasts(rules, prep.list, pool, { ref: ofA.ref, circle: 9 }, { creed: b }).map((m) => m.magic)).toEqual([ofA.name]);
    expect(slotCasts(rules, prep.list, pool, { ref: ofB.ref, circle: 9 }, { creed: b }).length).toBeGreaterThan(1);
  });
});
