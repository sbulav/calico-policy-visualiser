import { describe, expect, it } from 'vitest';

import { resolveTheme, saveTheme, THEME_STORAGE_KEY, type ThemeStorage } from './theme';

function memoryStorage(): ThemeStorage {
  const items = new Map<string, string>();
  return {
    getItem: (key) => items.get(key) ?? null,
    setItem: (key, value) => { items.set(key, value); },
  };
}

function blocked(): never {
  throw new DOMException('denied', 'SecurityError');
}

describe('theme preferences', () => {
  it('uses a supported external preference without writing it back', () => {
    const storage = memoryStorage();
    storage.setItem(THEME_STORAGE_KEY, 'light');
    const writes: string[] = [];
    const adapter = { readTheme: () => 'ember', writeTheme: (id: string) => writes.push(id) };
    expect(resolveTheme(storage, true, adapter)).toBe('ember');
    expect(writes).toEqual([]);
    expect(storage.getItem(THEME_STORAGE_KEY)).toBe('light');
  });

  it('ignores unknown or inaccessible preferences', () => {
    const storage = memoryStorage();
    storage.setItem(THEME_STORAGE_KEY, 'nord');
    expect(resolveTheme(storage, false, { readTheme: () => 'unknown', writeTheme: blocked })).toBe('nord');
    expect(resolveTheme(storage, false, { readTheme: blocked, writeTheme: blocked })).toBe('nord');
    storage.setItem(THEME_STORAGE_KEY, 'unknown');
    expect(resolveTheme(storage, false, null)).toBe('light');
    expect(resolveTheme({ getItem: blocked, setItem: blocked }, false, null)).toBe('light');
  });

  it('persists explicit changes independently when either store fails', () => {
    const storage = memoryStorage();
    saveTheme('nord', storage, { readTheme: blocked, writeTheme: blocked });
    expect(storage.getItem(THEME_STORAGE_KEY)).toBe('nord');
    const writes: string[] = [];
    saveTheme('ember', { getItem: blocked, setItem: blocked }, {
      readTheme: blocked,
      writeTheme: id => writes.push(id),
    });
    expect(writes).toEqual(['ember']);
  });
});
