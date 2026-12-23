import { describe, expect, it } from 'vitest';
import { feetInches, rollFormula, rollStature } from './stature';
import { rulesFor } from '../rules/rules';

const sixes = () => 0.999; // every die rolls its highest
describe('height and weight at creation', () => {
  it('works out the rules formulas', () => {
    expect(rollFormula('4d6+54', {}, sixes)).toBe(78);
    expect(rollFormula('(2d6+H-45)x5', { H: 60 }, sixes)).toBe(135);
    expect(rollFormula('(1d6+H)/2', { H: 36 }, sixes)).toBe(21);
    expect(() => rollFormula('2d6+Q')).toThrow();
    expect(feetInches(69)).toBe(`5'9"`);
  });
  it('rolls a line for the notes from the origin', () => {
    expect(rollStature({ height: '4d6+54', weight: '(2d6+H-45)x5' }, sixes)).toBe(`Height 6'6", weight 225 lb.`);
    expect(rollStature({ height: '5d6+50' }, sixes)).toBe(`Height 6'8".`);
    expect(rollStature({}, sixes)).toBe('');
  });
  it('reads every origin the rules give', () => {
    for (const id of ['e9', 'mm']) for (const o of rulesFor(id).origins) if (o.height) expect(rollStature(o), `${id} ${o.id}`).toMatch(/^Height \d+'\d+"/);
  });
});
