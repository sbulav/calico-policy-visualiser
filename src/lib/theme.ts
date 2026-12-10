export const THEMES = ['midnight', 'light', 'ember', 'dracula', 'nord', 'catppuccin'] as const;

export type ThemeName = (typeof THEMES)[number];

export type ThemeStorage = Pick<Storage, 'getItem' | 'setItem'>;

export const THEME_STORAGE_KEY = 'calico-visualiser:theme';

export function isThemeName(value: unknown): value is ThemeName {
  return typeof value === 'string' && (THEMES as readonly string[]).includes(value);
}

// Reads a stored theme; null when nothing valid is stored or storage is
// blocked (private mode, disabled site data).
export function loadTheme(storage: ThemeStorage): ThemeName | null {
  try {
    const stored = storage.getItem(THEME_STORAGE_KEY);
    return isThemeName(stored) ? stored : null;
  } catch {
    return null;
  }
}

// Persists the choice when storage allows; the theme still applies for the
// session when it does not.
export function saveTheme(name: ThemeName, storage: ThemeStorage): void {
  try {
    storage.setItem(THEME_STORAGE_KEY, name);
  } catch {
    // Storage blocked: keep the in-memory choice only.
  }
}

export function resolveTheme(stored: ThemeName | null, prefersDark: boolean): ThemeName {
  if (stored) return stored;
  return prefersDark ? 'midnight' : 'light';
}

// localStorage behind a lazy accessor: reading `window.localStorage` itself
// throws when site data is blocked, and loadTheme/saveTheme catch that.
export const browserThemeStorage: ThemeStorage = {
  getItem: (key) => window.localStorage.getItem(key),
  setItem: (key, value) => window.localStorage.setItem(key, value),
};

// The theme public/theme-init.js applied before first paint.
export function currentTheme(): ThemeName {
  const applied = document.documentElement.dataset.theme;
  return isThemeName(applied) ? applied : 'midnight';
}

// Switches the page to `name`. The browser chrome colour follows the canvas.
export function applyTheme(name: ThemeName): void {
  const root = document.documentElement;
  root.dataset.theme = name;
  const canvas = getComputedStyle(root).getPropertyValue('--theme-canvas').trim();
  const meta = document.querySelector('meta[name="theme-color"]');
  if (canvas && meta) meta.setAttribute('content', canvas);
}
