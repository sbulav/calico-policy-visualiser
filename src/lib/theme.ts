import preferences from '../generated/profile/preferences.js';
import registry from '../generated/profile/registry.json';

export const THEMES = registry.themes;
export type ThemeStorage = Pick<Storage, 'getItem' | 'setItem'>;

export const THEME_STORAGE_KEY = 'calico-visualiser:theme';

export function isThemeName(value: unknown): value is string {
  return THEMES.some(theme => theme.id === value);
}

function supportedPreference(read: () => unknown) {
  try {
    const id = read();
    return isThemeName(id) ? id : null;
  } catch {
    return null;
  }
}

export function resolveTheme(storage: ThemeStorage, prefersDark: boolean, adapter = preferences): string {
  return supportedPreference(() => adapter?.readTheme())
    ?? supportedPreference(() => storage.getItem(THEME_STORAGE_KEY))
    ?? registry.defaults[prefersDark ? 'dark' : 'light'];
}

export function saveTheme(name: string, storage: ThemeStorage, adapter = preferences): void {
  try {
    storage.setItem(THEME_STORAGE_KEY, name);
  } catch {
    // Local storage may be blocked independently of the adapter.
  }
  try {
    adapter?.writeTheme(name);
  } catch {
    // The user's choice still applies to the current page.
  }
}

// localStorage behind a lazy accessor: reading `window.localStorage` itself
// throws when site data is blocked, and resolveTheme/saveTheme catch that.
export const browserThemeStorage: ThemeStorage = {
  getItem: (key) => window.localStorage.getItem(key),
  setItem: (key, value) => window.localStorage.setItem(key, value),
};

// The theme the startup script applied before first paint.
export function currentTheme(): string {
  const applied = document.documentElement.dataset.theme;
  return isThemeName(applied) ? applied : registry.defaults.dark;
}

// Switches the page to `name`. The browser chrome colour follows the canvas.
export function applyTheme(name: string): void {
  const root = document.documentElement;
  root.dataset.theme = name;
  const canvas = getComputedStyle(root).getPropertyValue('--theme-canvas').trim();
  const meta = document.querySelector('meta[name="theme-color"]');
  if (canvas && meta) meta.setAttribute('content', canvas);
}
