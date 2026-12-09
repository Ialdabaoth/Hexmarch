import { describe, expect, it } from 'vitest';
import { hoverAt, stepPlaces } from './hold.svelte';

const e9 = { hold: 'slide' as const, spectrum: [{ id: 'hard', label: 'Hard' }, { id: 'normal', label: 'Normal' }, { id: 'easy', label: 'Easy' }] };
const five = { spectrum: [-2, -1, 0, 1, 2].map((n) => ({ id: `s${n}`, label: String(n), add: n })) };

describe('holding a roll', () => {
  it('puts better steps above the button and worse below, leaving out the plain middle', () => {
    expect(stepPlaces(e9, 30, 40).map((s) => [s.id, s.dy])).toEqual([['hard', 53], ['easy', -53]]);
    expect(stepPlaces(five, 30, 40).map((s) => [s.id, s.dy])).toEqual([['s-2', 111], ['s-1', 53], ['s1', -53], ['s2', -111]]);
  });

  it('picks a step once past halfway toward the nearest one, then the closest', () => {
    const steps = stepPlaces(five, 30, 40);
    expect(hoverAt(steps, 0, -20, 60)).toBeNull();
    expect(hoverAt(steps, 0, -30, 60)).toBe('s1');
    expect(hoverAt(steps, 0, -100, 60)).toBe('s2');
    expect(hoverAt(steps, 0, 60, 60)).toBe('s-1');
    expect(hoverAt(steps, 200, -60, 60)).toBeNull();
  });
});
