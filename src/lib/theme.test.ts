import { describe, expect, it } from 'vitest';

import {
  THEME_STORAGE_KEY,
  THEMES,
  loadTheme,
  resolveTheme,
  saveTheme,
  type ThemeStorage,
} from './theme';

const prePaintScript = Object.values(
  import.meta.glob<string>('/public/theme-init.js', { query: '?raw', import: 'default', eager: true }),
)[0] ?? '';

function memoryStorage(): ThemeStorage {
  const items = new Map<string, string>();
  return {
    getItem: (key) => items.get(key) ?? null,
    setItem: (key, value) => {
      items.set(key, value);
    },
  };
}

describe('resolveTheme', () => {
  it('follows a dark OS preference when nothing is stored', () => {
    expect(resolveTheme(null, true)).toBe('midnight');
  });

  it('follows a light OS preference when nothing is stored', () => {
    expect(resolveTheme(null, false)).toBe('light');
  });

  it('prefers the stored choice over the OS preference', () => {
    expect(resolveTheme('dracula', false)).toBe('dracula');
    expect(resolveTheme('light', true)).toBe('light');
  });
});

describe('pre-paint script (public/theme-init.js)', () => {
  it('knows exactly the same themes and storage key as the app', () => {
    const listed = prePaintScript.match(/\[([^\]]*)\]/)?.[1]
      .split(',')
      .map(name => name.trim().replace(/^'|'$/g, ''));
    expect(listed).toEqual([...THEMES]);
    expect(prePaintScript).toContain(`'${THEME_STORAGE_KEY}'`);
  });
});

describe('loadTheme / saveTheme', () => {
  it('reads back a saved theme', () => {
    const storage = memoryStorage();
    saveTheme('nord', storage);
    expect(loadTheme(storage)).toBe('nord');
  });

  it('ignores a stored value that is not a known theme', () => {
    const storage = memoryStorage();
    storage.setItem('calico-visualiser:theme', 'solarized');
    expect(loadTheme(storage)).toBeNull();
  });

  it('treats blocked storage as nothing stored and never throws', () => {
    const blocked: ThemeStorage = {
      getItem: () => {
        throw new DOMException('denied', 'SecurityError');
      },
      setItem: () => {
        throw new DOMException('denied', 'SecurityError');
      },
    };
    expect(() => saveTheme('light', blocked)).not.toThrow();
    expect(loadTheme(blocked)).toBeNull();
  });
});
