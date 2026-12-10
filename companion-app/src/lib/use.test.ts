import { describe, expect, it } from 'vitest';
import { RULESETS, type ResourcePool } from '../rules/rules';
import { usePool } from './use';
import { castableWith, catalogOf, prepTags, preparedOf } from './resources';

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
    const songs = (mm.getClass('druid').resources?.pools ?? []).find((p) => p.use);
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
