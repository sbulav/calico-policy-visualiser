import { describe, expect, it } from 'vitest';

import { parsePortInput, PORT_INPUT_ERROR } from './portInput';

describe('parsePortInput', () => {
  it('treats an empty field as any port', () => {
    expect(parsePortInput('')).toEqual({ port: undefined, error: null });
    expect(parsePortInput('   ')).toEqual({ port: undefined, error: null });
  });

  it('accepts integers from 1 to 65535', () => {
    expect(parsePortInput('1')).toEqual({ port: 1, error: null });
    expect(parsePortInput(' 443 ')).toEqual({ port: 443, error: null });
    expect(parsePortInput('65535')).toEqual({ port: 65535, error: null });
  });

  it('rejects out-of-range ports', () => {
    for (const raw of ['0', '65536', '99999999']) {
      expect(parsePortInput(raw)).toEqual({ port: undefined, error: PORT_INPUT_ERROR });
    }
  });

  it('rejects values that Number() would coerce', () => {
    for (const raw of ['80.5', '1e3', '0x50', '-80', '+80', '80/TCP', 'http', '80 443']) {
      expect(parsePortInput(raw)).toEqual({ port: undefined, error: PORT_INPUT_ERROR });
    }
  });
});
