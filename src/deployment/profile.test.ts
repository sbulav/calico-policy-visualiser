import { describe, expect, it } from 'vitest';

import { parseProfile } from './profile';

const ocean = { id: 'ocean', label: 'Ocean', scheme: 'dark' };

describe('deployment profile', () => {
  it('keeps the original standalone themes and OS defaults', () => {
    const profile = parseProfile({ schemaVersion: 1 });
    expect(profile.themes.map(t => t.id)).toEqual(['midnight', 'light', 'ember', 'dracula', 'nord', 'catppuccin']);
    expect(profile.defaults).toEqual({ dark: 'midnight', light: 'light' });
  });

  it('extends the registry and overrides only the requested scheme', () => {
    const profile = parseProfile({ schemaVersion: 1, extraThemes: [ocean], defaults: { dark: 'ocean' } });
    expect(profile.themes.at(-1)).toEqual(ocean);
    expect(profile.defaults).toEqual({ dark: 'ocean', light: 'light' });
  });

  it.each([
    [{ schemaVersion: 2 }, 'schemaVersion'],
    [{ title: '  ' }, 'title'],
    [{ extraThemes: [ocean, ocean] }, 'ocean'],
    [{ extraThemes: [{ ...ocean, id: 'light' }] }, 'light'],
    [{ extraThemes: [{ ...ocean, scheme: 'auto' }] }, 'scheme'],
    [{ defaults: { dark: 'unknown' } }, 'defaults.dark'],
    [{ defaults: { dark: 'light' } }, 'defaults.dark'],
  ])('rejects invalid input %j', (input, field) => {
    expect(() => parseProfile({ schemaVersion: 1, ...input })).toThrow(field);
  });
});
