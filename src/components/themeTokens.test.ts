import { describe, expect, it } from 'vitest';

// Components must colour themselves through the semantic theme tokens
// defined in src/index.css (bg-surface, text-fg-muted, border-allow, …), so
// that every theme recolours them. A raw Tailwind palette class such as
// `text-slate-400` would stay the same colour in every theme.
const RAW_PALETTE_CLASS = /\b[\w-]*-(?:slate|gray|zinc|neutral|stone|indigo|emerald|red|green|amber|blue|sky|purple|violet|fuchsia|orange|yellow|cyan|teal|rose|pink|lime)-(?:50|[1-9]00|950|850)\b/g;
const HEX_COLOUR = /#[0-9a-fA-F]{3,8}\b/g;

const sources = import.meta.glob<string>('./**/*.tsx', { query: '?raw', import: 'default', eager: true });

describe('component colours', () => {
  it('finds the component sources to check', () => {
    expect(Object.keys(sources).length).toBeGreaterThan(10);
  });

  it('use no raw Tailwind palette classes', () => {
    const offenders = Object.entries(sources).flatMap(([file, text]) =>
      [...text.matchAll(RAW_PALETTE_CLASS)].map(match => `${file}: ${match[0]}`),
    );
    expect(offenders).toEqual([]);
  });

  it('use no hard-coded hex colours', () => {
    const offenders = Object.entries(sources).flatMap(([file, text]) =>
      [...text.matchAll(HEX_COLOUR)].map(match => `${file}: ${match[0]}`),
    );
    expect(offenders).toEqual([]);
  });
});
