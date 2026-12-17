interface Theme {
  id: string;
  label: string;
  scheme: 'dark' | 'light';
}

const builtins: Theme[] = [
  { id: 'midnight', label: 'Midnight', scheme: 'dark' },
  { id: 'light', label: 'Light', scheme: 'light' },
  { id: 'ember', label: 'Ember', scheme: 'dark' },
  { id: 'dracula', label: 'Dracula', scheme: 'dark' },
  { id: 'nord', label: 'Nord', scheme: 'dark' },
  { id: 'catppuccin', label: 'Catppuccin', scheme: 'dark' },
];

function object(value: unknown, field: string): Record<string, unknown> {
  if (!value || typeof value !== 'object' || Array.isArray(value)) {
    throw new Error(field + ' must be an object');
  }
  return value as Record<string, unknown>;
}

function text(value: unknown, field: string): string {
  if (typeof value !== 'string' || !value.trim()) throw new Error(field + ' must be a non-empty string');
  return value.trim();
}

export function parseProfile(input: unknown) {
  const profile = object(input, 'profile.json');
  if (profile.schemaVersion !== 1) throw new Error('Expected schemaVersion 1');

  const themes = [...builtins];
  const extra = profile.extraThemes === undefined ? [] : profile.extraThemes;
  if (!Array.isArray(extra)) throw new Error('extraThemes must be an array');
  for (const [index, item] of extra.entries()) {
    const field = 'extraThemes[' + index + ']';
    const theme = object(item, field);
    const id = text(theme.id, field + '.id');
    if (!/^[a-z][a-z0-9-]*$/.test(id)) throw new Error(field + '.id must be a lowercase slug');
    if (themes.some(t => t.id === id)) throw new Error(field + '.id duplicates ' + id);
    const { scheme } = theme;
    if (scheme !== 'dark' && scheme !== 'light') throw new Error(field + '.scheme must be dark or light');
    themes.push({ id, label: text(theme.label, field + '.label'), scheme });
  }

  const defaults = { dark: 'midnight', light: 'light' };
  if (profile.defaults !== undefined) {
    for (const [scheme, id] of Object.entries(object(profile.defaults, 'defaults'))) {
      if ((scheme !== 'dark' && scheme !== 'light') || !themes.some(t => t.id === id && t.scheme === scheme)) {
        throw new Error('defaults.' + scheme + ' must name a registered theme of that scheme');
      }
      defaults[scheme] = text(id, 'defaults.' + scheme);
    }
  }

  return {
    hasExtraThemes: extra.length > 0,
    themes,
    defaults,
    title: profile.title === undefined ? 'Calico Network Policy Visualiser' : text(profile.title, 'title'),
    logo: profile.logo === undefined ? null : text(profile.logo, 'logo'),
    favicon: profile.favicon === undefined ? null : text(profile.favicon, 'favicon'),
  };
}
