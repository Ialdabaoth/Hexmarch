import { describe, expect, it } from 'vitest';
import { MAX_SIDE, portraitSide } from './portrait';

describe('portraits', () => {
  it("keep the picture's own resolution, cropped square, and only shrink past the canvas limit", () => {
    expect(portraitSide(1200, 1600)).toBe(1200);
    expect(portraitSide(300, 200)).toBe(200);
    expect(portraitSide(6000, 8000)).toBe(MAX_SIDE);
  });
});
