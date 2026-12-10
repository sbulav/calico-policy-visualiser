import { describe, expect, it } from 'vitest';

import { motionDuration } from './usePrefersReducedMotion';

describe('motionDuration', () => {
  it('keeps the animation duration when motion is allowed', () => {
    expect(motionDuration(300, false)).toBe(300);
  });

  it('makes the transition instant when the user prefers reduced motion', () => {
    expect(motionDuration(300, true)).toBe(0);
  });
});
