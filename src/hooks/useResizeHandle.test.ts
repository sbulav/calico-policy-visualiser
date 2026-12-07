import { describe, expect, it } from 'vitest';

import { clampSize, resizeForKey } from './useResizeHandle';

describe('clampSize', () => {
  it('keeps the size within bounds', () => {
    expect(clampSize(100, 250, 600)).toBe(250);
    expect(clampSize(700, 250, 600)).toBe(600);
    expect(clampSize(400, 250, 600)).toBe(400);
  });
});

describe('resizeForKey', () => {
  const x = { axis: 'x' as const, min: 250, max: 600 };

  it('moves a left-anchored divider with the arrow keys', () => {
    expect(resizeForKey('ArrowRight', 350, x)).toBe(360);
    expect(resizeForKey('ArrowLeft', 350, x)).toBe(340);
  });

  it('uses a larger step with Shift', () => {
    expect(resizeForKey('ArrowRight', 350, { ...x, large: true })).toBe(400);
  });

  it('grows a right-anchored panel when the divider moves toward the start', () => {
    expect(resizeForKey('ArrowLeft', 320, { ...x, inverted: true })).toBe(330);
    expect(resizeForKey('ArrowRight', 320, { ...x, inverted: true })).toBe(310);
  });

  it('uses up/down for the y axis and ignores left/right', () => {
    const y = { axis: 'y' as const, min: 80, max: 500, inverted: true };
    expect(resizeForKey('ArrowUp', 208, y)).toBe(218);
    expect(resizeForKey('ArrowDown', 208, y)).toBe(198);
    expect(resizeForKey('ArrowLeft', 208, y)).toBeNull();
  });

  it('jumps to the bounds with Home and End and clamps steps', () => {
    expect(resizeForKey('Home', 350, x)).toBe(250);
    expect(resizeForKey('End', 350, x)).toBe(600);
    expect(resizeForKey('ArrowRight', 598, x)).toBe(600);
  });

  it('ignores other keys', () => {
    expect(resizeForKey('Enter', 350, x)).toBeNull();
  });
});
