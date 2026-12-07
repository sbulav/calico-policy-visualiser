import { describe, expect, it } from 'vitest';

import { initialState, policyReducer } from './policyContextDef';

describe('policyReducer', () => {
  it('clears the line highlight when a new policy is parsed', () => {
    const highlighted = policyReducer(initialState, { type: 'HIGHLIGHT_LINES', payload: { startLine: 3, endLine: 5 } });
    expect(highlighted.highlightedLines).not.toBeNull();

    const reparsed = policyReducer(highlighted, {
      type: 'SET_POLICY',
      payload: { policy: null, ruleLineRanges: null, warnings: [] },
    });
    expect(reparsed.highlightedLines).toBeNull();
  });
});
