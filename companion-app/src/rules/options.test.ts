import { describe, expect, it } from 'vitest';
import { ABILITIES, RULESETS, TALENTS, extendRules, rulesFor, type RulesetOptions } from './rules';

// Guards hand edits to the files in options/.
const abilityIds = new Set<string>(ABILITIES.map((a) => a.id));
const talentIds = new Set<string>(TALENTS.map((t) => t.id));

describe.each(RULESETS.map((r) => [`${r.id}-options.json`, r] as const))('%s', (_, rules) => {
  const classIds = new Set(rules.classes.map((c) => c.id));
  const originIds = new Set(rules.origins.map((o) => o.id));

  it('has mechanics', () => {
    expect(['all', 'fighters']).toContain(rules.mechanics.attackProgression);
    expect(rules.mechanics.throwMin).toBeGreaterThanOrEqual(2);
  });

  it('origins point at real classes and abilities', () => {
    for (const o of rules.origins) {
      // A combined class like "fighter+dweomersmith" needs every part to exist.
      for (const c of o.classes) for (const part of c.split('+')) expect(classIds, `${o.id} -> ${part}`).toContain(part);
      for (const a of [...o.enhanced, ...o.deficient]) expect(abilityIds, `${o.id} -> ${a}`).toContain(a);
    }
  });

  it('classes are complete', () => {
    for (const c of rules.classes) {
      expect(['fighter', 'expert', 'magic-user']).toContain(c.kind);
      if (c.prime) expect(abilityIds).toContain(c.prime);
      for (const t of [...(c.trainable ?? []), ...(c.expertise ?? []), ...Object.values(c.trainingSchedule ?? {})]) {
        expect(talentIds, `${c.id} -> ${t}`).toContain(t);
      }
      expect(rules.origins.some((o) => o.classes.some((x) => x.split('+').includes(c.id))), `${c.id} has an origin`).toBe(true);
    }
  });

  it('origin tables cover every roll and lead somewhere real', () => {
    const { start, tables } = rules.originRoll;
    expect(tables).toHaveProperty(start);
    for (const [name, t] of Object.entries(tables)) {
      const [count, sides] = /^(\d*)d(\d+)$/.exec(t.die)!.slice(1).map((x) => Number(x) || 1);
      for (let n = count; n <= count * sides; n++) {
        const hits = t.results.filter((r) => n >= r.min && n <= r.max);
        expect(hits, `${name} roll ${n}`).toHaveLength(1);
        const r = hits[0];
        if (r.origin && r.subtype && rules.getOrigin(r.origin).enhancedBy === 'subtype') expect(rules.originFor(r.origin, r.subtype).enhanced, `${name} roll ${n}`).not.toEqual([]);
        if (r.origin) expect(originIds).toContain(r.origin);
        else expect(tables, `${name} -> ${r.table}`).toHaveProperty(r.table!);
      }
    }
  });

  it('quick NPC table, if any, uses real origins and classes', () => {
    for (const r of rules.options.quickNpc?.results ?? []) {
      expect(originIds).toContain(r.origin);
      expect(rules.getOrigin(r.origin).classes, `${r.origin} ${r.class}`).toContain(r.class);
    }
  });
});

describe('older sheets', () => {
  it('reads the old "1e" rules id as Materia Mundi', () => {
    expect(rulesFor('1e').id).toBe('mm');
  });
});

describe('extendRules', () => {
  const base = rulesFor('e9').options;
  const human = { ...base.origins[0], classes: ['fighter', 'druid'] };
  const druid = { ...base.classes[0], id: 'druid', name: 'Druid' };
  const add = { id: 'x', name: 'X', extends: 'e9', origins: [human], classes: [druid], mechanics: { throwMin: 4 } } as unknown as RulesetOptions;
  const r = extendRules(base, add);

  it('changes a base class field by field, its resource pools and lists by id', () => {
    const priest = base.classes.find((c) => c.id === 'priest')!;
    const pool = priest.resources!.pools![0];
    const x = extendRules(base, { id: 'x', name: 'X', classes: [{ id: 'priest', resources: { pools: [{ id: pool.id, casts: '[slot.tag]' }] } }] } as unknown as RulesetOptions);
    const p = x.classes.find((c) => c.id === 'priest')!;
    expect(p.name).toBe(priest.name);
    expect(p.features).toEqual(priest.features);
    expect(p.resources!.lists).toEqual(priest.resources!.lists);
    expect(p.resources!.pools![0]).toEqual({ ...pool, casts: '[slot.tag]' });
  });

  it('puts a new step "after" the one it names, in the order they come', () => {
    const x = extendRules(base, { id: 'x', name: 'X', creation: [{ step: 'b', do: 'pick', label: 'B', after: 'class' }, { step: 'c', do: 'pick', label: 'C', after: 'class' }, { step: 'z', do: 'pick', label: 'Z' }] } as unknown as RulesetOptions);
    const steps = x.creation!.map((s) => s.step);
    expect(steps.slice(steps.indexOf('class'), steps.indexOf('class') + 3)).toEqual(['class', 'b', 'c']);
    expect(steps[steps.length - 1]).toBe('z');
  });

  it('keeps the base, replaces by id and adds the rest after', () => {
    expect(r.id).toBe('x');
    expect(r.origins.find((o) => o.id === 'human')!.classes).toEqual(['fighter', 'druid']);
    expect(r.classes.map((c) => c.id)).toEqual([...base.classes.map((c) => c.id), 'druid']);
    expect(r.mechanics).toMatchObject({ ...base.mechanics, throwMin: 4 });
    expect(r.originRoll).toBe(base.originRoll);
  });

  it('puts its own equipment file before the base ones', () => {
    expect(r.equipment).toEqual(['x', ...new Set(base.equipment)].filter((id, i, all) => all.indexOf(id) === i));
  });
});
