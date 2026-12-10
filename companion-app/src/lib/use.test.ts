import { describe, expect, it } from 'vitest';
import { RULESETS, type ResourcePool } from '../rules/rules';
import { usePool } from './use';
import { alsoCastable, castableWith, catalogOf, prepTags, preparedOf } from './resources';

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

describe('druid talismans (2E)', () => {
  const prep = preparedOf(mm.getClass('druid'))!;
  it('offers only the pool tags and lets borrowed tags cast from any talisman', () => {
    if (!prep.pool.tags) return; // mm-core before the materia fix
    expect(prepTags(mm, prep.list, prep.pool)).not.toContain('Beast');
    expect(prepTags(mm, prep.list, prep.pool)).not.toContain('Song');
    expect(catalogOf(mm, prep.list).some((m) => m.tags?.[0] === 'Song')).toBe(false);
    const cast = castableWith(mm, prep.list, { tag: 'Stone', circle: 5 }, prep.pool).map((m) => m.magic);
    expect(cast).toContain('Earthquake');
    expect(cast.some((n) => mm.equipment.findMagic(n, 'primal')?.tags?.[0] === 'Beast')).toBe(true);
  });
});

describe('pool "alsofor" (e.g. a priest\'s domain and Common miracles)', () => {
  // The tags and opposing pairs are the module's; this test gives its own.
  const prep = preparedOf(mm.getClass('priest'))!;
  const divine = mm.equipment.magicOf('divine');
  const [a, b] = [...new Set(divine.map((m) => m.tags?.[0]).filter(Boolean))] as string[];
  const pool: ResourcePool = { ...prep.pool, alsofor: { tags: ['{me.creed}'], opposes: { [a]: b, [b]: a } } };
  it('spends a slot on the listed tags up to its rank, never from a slot holding the opposing tag', () => {
    const ofA = divine.find((m) => m.tags?.[0] === a)!;
    const ofB = divine.find((m) => m.tags?.[0] === b)!;
    const names = alsoCastable(mm, prep.list, pool, { ref: ofA.ref, circle: 9 }, { creed: a }).map((m) => m.magic);
    expect(names.length).toBeGreaterThan(0);
    expect(names).not.toContain(ofA.name); // the slot's own is cast as itself
    expect(names.every((n) => mm.equipment.findMagic(n, 'divine')?.tags?.[0] === a)).toBe(true);
    expect(alsoCastable(mm, prep.list, pool, { ref: ofA.ref, circle: 9 }, { creed: b })).toEqual([]);
    expect(alsoCastable(mm, prep.list, pool, { ref: ofB.ref, circle: 9 }, { creed: b }).length).toBeGreaterThan(0);
  });
});
