import { describe, expect, it } from 'vitest';
import { combine, diceAt, offset, picksMod, stepMod, worst } from './roll-mods';

const e9 = { spectrum: [{ id: 'hard', label: 'Hard' }, { id: 'normal', label: 'Normal' }, { id: 'easy', label: 'Easy' }] };

describe('roll modifiers from the rules', () => {
  it('reads steps from the middle of the spectrum', () => {
    expect(offset(e9, 'easy')).toBe(1);
    expect(offset(e9, 'hard')).toBe(-1);
    expect(offset(e9, undefined)).toBe(0);
    expect(stepMod(e9, 'normal')).toEqual({});
    expect(stepMod(e9, 'easy')).toEqual({ step: 'easy', names: ['Easy'] });
    expect(worst(e9)).toEqual({ step: 'hard', names: ['Hard'] });
  });

  it('cancels easy against hard and holds at the ends', () => {
    const at = (a: string, b: string) => combine(e9, stepMod(e9, a), stepMod(e9, b)).step ?? 'normal';
    expect(at('hard', 'easy')).toBe('normal');
    expect(at('normal', 'hard')).toBe('hard');
    expect(at('easy', 'easy')).toBe('easy');
    expect(at('hard', 'normal')).toBe('hard');
  });

  it('adds the numbers of picks ticked together and moves along the spectrum by their steps', () => {
    const m = { ...e9, hold: 'pick' as const, picks: [
      { id: 'cover', label: 'Cover', add: 2 },
      { id: 'light', label: 'Light', add: -1 },
      { id: 'blessed', label: 'Blessed', step: 1 },
      { id: 'blind', label: 'Blind', step: -1 }
    ] };
    expect(picksMod(m, ['cover', 'light'])).toEqual({ add: 1, names: ['Cover', 'Light'] });
    expect(picksMod(m, ['blessed'])).toEqual({ step: 'easy', names: ['Blessed'] });
    expect(picksMod(m, ['blessed', 'blind'])).toEqual({ names: ['Blessed', 'Blind'] });
    expect(picksMod(m, [])).toEqual({});
  });

  it('adds a stepped number spectrum (a ±N scale) without double counting when combined', () => {
    const m = { spectrum: [-2, -1, 0, 1, 2].map((n) => ({ id: `s${n}`, label: `${n}`, add: n })) };
    expect(stepMod(m, 's2')).toEqual({ step: 's2', add: 2, names: ['2'] });
    expect(combine(m, stepMod(m, 's1'), stepMod(m, 's2'))).toEqual({ step: 's2', add: 2, names: ['2'] });
    expect(combine(m, { add: 3 }, stepMod(m, 's-1'))).toEqual({ step: 's-1', add: 2, names: ['-1'] });
  });

  it("rolls the check's own dice for a step", () => {
    const d = { dice: 'd20', spectrum: { easy: '2d20kh1', hard: '2d20kl1' } };
    expect(diceAt(d, {})).toBe('d20');
    expect(diceAt(d, { step: 'easy' })).toBe('2d20kh1');
    expect(diceAt({ dice: 'd6' }, { step: 'easy' })).toBe('d6');
  });
});
