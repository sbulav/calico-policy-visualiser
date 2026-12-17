import { browserThemeStorage, resolveTheme } from '../lib/theme';

const prefersLight = window.matchMedia('(prefers-color-scheme: light)').matches;
document.documentElement.dataset.theme = resolveTheme(browserThemeStorage, !prefersLight);
