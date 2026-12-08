import { describe, expect, it } from 'vitest';
import { RULESETS } from './rules';

const files = import.meta.glob<{ rules?: string[]; procedures?: Record<string, { steps?: unknown[] }> }>(
  '../../../modules/*-core/procedures/*.json', { eager: true, import: 'default' });

type Step = { roll?: string; as?: string; branch?: string; ranges?: { roll: [number, number]; steps?: Step[] }[]; pass?: Step[]; fail?: Step[] };

// The faces a plain dice roll ("2d6", "1d6") can show.
function faces(die: string): [number, number] | null {
  const m = /^(\d*)d(\d+)$/.exec(die);
  return m ? [Number(m[1]) || 1, (Number(m[1]) || 1) * Number(m[2])] : null;
}

describe('rules modules procedures', () => {
  it('cover every face of a branched dice roll exactly once', () => {
    const problems: string[] = [];
    const walk = (where: string, list: Step[] = []) => {
      const dice: Record<string, string> = {};
      for (const s of list) {
        if (s.roll && s.as) dice[s.as] = s.roll;
        if (s.branch && s.ranges && dice[s.branch]) {
          const f = faces(dice[s.branch]);
          if (f) for (let n = f[0]; n <= f[1]; n++) {
            const hits = s.ranges.filter((r) => n >= r.roll[0] && n <= (r.roll[1] ?? r.roll[0])).length;
            if (hits !== 1) problems.push(`${where}: ${dice[s.branch]} ${n} is in ${hits} ranges`);
          }
        }
        for (const r of s.ranges ?? []) walk(where, r.steps);
        walk(where, s.pass);
        walk(where, s.fail);
      }
    };
    for (const [path, f] of Object.entries(files)) for (const [name, p] of Object.entries(f.procedures ?? {})) walk(`${path} ${name}`, p.steps as Step[]);
    expect(problems).toEqual([]);
  });

  it('give origins and subtypes the ruleset has', () => {
    for (const rules of RULESETS) {
      for (let i = 0; i < 300; i++) {
        const r = rules.rollOrigin((sides) => 1 + Math.floor(Math.random() * sides));
        const o = rules.getOrigin(r.origin);
        expect(o.id).toBe(r.origin);
        if (r.subtype) expect(o.subtypes?.map((s) => s.id), `${r.origin} ${r.subtype}`).toContain(r.subtype);
      }
    }
  });
});
