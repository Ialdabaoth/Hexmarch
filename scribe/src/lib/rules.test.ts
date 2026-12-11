import { describe, expect, it } from 'vitest';
import { optionChoices, optionStatus, rootChoices, settleOptions } from './rules';

const e9 = { format: 'hexmarch-rules/1', kind: 'rules', id: 'e9-core', version: '0.1.0', ruleset: 'e9', title: 'E9' };
const mm = { format: 'hexmarch-rules/1', kind: 'rules', id: 'mm-core', version: '0.2.0', ruleset: 'mm', title: 'Materia Mundi', extends: 'e9-core', requires: { 'e9-core': '^0.1' } };
const opt = (id: string, title: string, more: Record<string, unknown> = {}) => ({ format: 'hexmarch-rules/1', kind: 'option', id, title, version: '0.1.0', extends: 'mm-core', rules: 'rules.json', ...more });
const list = [
  e9,
  mm,
  opt('mm-feats', 'Fighter and expert feats'),
  opt('mm-2d6', '2d6 attacks and saves', { conflicts: { 'mm-feats': '*' } }),
  opt('mm-dual', 'Dual-classing', { requires: { 'mm-feats': '^0.1', 'e9-core': '^0.1' } }),
  opt('e9-thing', 'For E9 too', { extends: 'e9-core' }),
  opt('ose-thing', 'For another core', { extends: 'obx-core' }),
  { ...opt('a-core', 'A core'), kind: 'rules', ruleset: 'x', extends: undefined },
  opt('mm-hidden', 'Hidden', { private: true })
];
const core = rootChoices(list).find((r) => r.module === 'mm-core')!;
const offered = optionChoices(list, core);
const of = (id: string) => offered.find((o) => o.id === id)!;

describe('optional rules', () => {
  it('offers the option modules that extend the picked core or what it builds on, and never as a core', () => {
    expect(offered.map((o) => o.id)).toEqual(['mm-2d6', 'mm-dual', 'mm-feats', 'e9-thing']);
    expect(rootChoices(list).map((r) => r.module)).toEqual(['e9-core', 'mm-core', 'a-core']);
  });

  it('greys out conflicts either way round, and options whose required option is unchecked', () => {
    expect(optionStatus(of('mm-2d6'), [], core, offered, list).blocked).toBe(false);
    expect(optionStatus(of('mm-2d6'), ['mm-feats'], core, offered, list)).toMatchObject({ blocked: true, conflicts: [{ id: 'mm-feats', met: false }] });
    expect(optionStatus(of('mm-feats'), ['mm-2d6'], core, offered, list)).toMatchObject({ blocked: true, conflicts: [{ id: 'mm-2d6', title: '2d6 attacks and saves', met: false }] });
    const dual = optionStatus(of('mm-dual'), [], core, offered, list);
    expect(dual.blocked).toBe(true);
    expect(dual.requires).toEqual([
      { id: 'mm-feats', title: 'Fighter and expert feats', range: '^0.1', met: false },
      { id: 'e9-core', title: 'E9', range: '^0.1', met: true }
    ]);
    expect(optionStatus(of('mm-dual'), ['mm-feats'], core, offered, list).blocked).toBe(false);
  });

  it('unchecks what a change leaves blocked, keeping the first of two that clash', () => {
    expect(settleOptions(['mm-feats', 'mm-dual'], core, offered, list)).toEqual(['mm-feats', 'mm-dual']);
    expect(settleOptions(['mm-dual'], core, offered, list)).toEqual([]);
    expect(settleOptions(['mm-feats', 'mm-2d6'], core, offered, list)).toEqual(['mm-feats']);
    expect(settleOptions(['mm-feats', 'gone'], core, offered, list)).toEqual(['mm-feats']);
    expect(settleOptions(['mm-feats'], null, offered, list)).toEqual([]);
  });
});
