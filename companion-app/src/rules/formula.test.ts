import { describe, expect, it } from 'vitest';
import { formula, formulaNumber, FormulaError, namedScope } from './formula';

const scores = [{ max: 3, score: -3 }, { max: 8, score: -1 }, { max: 12, score: 0 }, { max: 18, score: 3 }];

describe('rules formulas', () => {
  it('does arithmetic, comparisons and logic in the usual order', () => {
    expect(formula('1 + 2 * 3', {})).toBe(7);
    expect(formula('(1 + 2) * 3', {})).toBe(9);
    expect(formula('-2 + 5', {})).toBe(3);
    expect(formula('2 < 3 and not (1 == 2)', {})).toBe(true);
    expect(formula("if(level >= 5, 'high', 'low')", { level: 6 })).toBe('high');
  });

  it('reads names, paths and computed keys', () => {
    const scope = { level: 3, abilities: { con: 2, dex: -1 }, this: { ability: 'dex' }, mechanics: { throwMin: 5 } };
    expect(formula('abilities.con', scope)).toBe(2);
    expect(formula('abilities[this.ability]', scope)).toBe(-1);
    expect(formulaNumber('clamp(15 - (abilities[this.ability] + level), mechanics.throwMin, 20)', scope)).toBe(13);
  });

  it('looks up range and keyed tables, and fails loudly on a missing row or name', () => {
    expect(formula('lookup(scores, 10).score', { scores })).toBe(0);
    expect(formula('lookup(scores, 18).score', { scores })).toBe(3);
    expect(formula('lookup(t, k)', { t: { a: 1 }, k: 'a' })).toBe(1);
    expect(() => formula('lookup(scores, 20)', { scores })).toThrow(FormulaError);
    expect(() => formula('nope + 1', {})).toThrow(FormulaError);
    expect(formula('try(lookup(scores, 20).score, 9)', { scores })).toBe(9);
  });

  it("follows several keys, as OSE's saves do (Heph 2026-12-09)", () => {
    const saves = { fighter: [{ max: 3, death: 12 }, { max: 6, death: 10 }] };
    expect(formula("Lookup(saves, me.class, me.level, 'death')", { saves, me: { class: 'fighter', level: 4 } })).toBe(10);
    expect(formula('15 - (me.level + me.con)', { me: { level: 3, con: 2 } })).toBe(10);
  });

  it('sums and counts, and refuses what is not a formula', () => {
    expect(formula('sum(xs) + count(xs)', { xs: [1, 2, 3] })).toBe(9);
    expect(formula('max(1, 4, 2) + min(5, 0)', {})).toBe(4);
    expect(() => formula('1 +', {})).toThrow(FormulaError);
    expect(() => formula('alert(1)', {})).toThrow(FormulaError);
    expect(() => formula('x.constructor', { x: {} })).toThrow(FormulaError);
  });

  it("calls the rules' named formulas by name, and has() looks in a list", () => {
    const f = { throw: 'clamp(15 - x, 5, 20)', melee: "throw(me.str + if(has(me.kinds, 'fighter'), me.level, 1))", loop: 'loop(x)' };
    expect(formula('melee()', namedScope(f, { str: 2, level: 4, kinds: ['fighter'] }, {}))).toBe(9);
    expect(formula('melee()', namedScope(f, { str: 2, level: 4, kinds: ['expert'] }, {}))).toBe(12);
    expect(() => formula('loop(1)', namedScope(f, {}, {}))).toThrow(/circle/);
  });
});
