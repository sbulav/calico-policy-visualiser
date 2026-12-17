import { existsSync, mkdtempSync, readFileSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { afterEach, expect, it } from 'vitest';

import { stageProfile } from './profile';

const folders: string[] = [];
function folder() {
  const dir = mkdtempSync(join(tmpdir(), 'visualiser-'));
  folders.push(dir);
  return dir;
}

afterEach(() => {
  for (const dir of folders.splice(0)) rmSync(dir, { recursive: true, force: true });
});

it('fails closed for missing profiles and files', () => {
  const input = folder();
  const output = folder();
  expect(() => stageProfile(join(input, 'missing'), output)).toThrow('missing');
  expect(() => stageProfile(input, output)).toThrow('profile.json');
  writeFileSync(join(input, 'profile.json'), '{"schemaVersion":1,"logo":"missing.svg"}');
  expect(() => stageProfile(input, output)).toThrow('missing.svg');
});

it('rejects external URLs, traversal and symlinks outside the profile', () => {
  const input = folder();
  const outside = join(folder(), 'outside.svg');
  writeFileSync(outside, 'private');
  symlinkSync(outside, join(input, 'link.svg'));
  for (const logo of ['https://example.org/logo.svg', '../outside.svg', outside, 'link.svg']) {
    writeFileSync(join(input, 'profile.json'), JSON.stringify({ schemaVersion: 1, logo }));
    expect(() => stageProfile(input, folder())).toThrow(/logo/);
  }
});

it('clears only generated profile files when switching back to standalone', () => {
  const root = folder();
  const output = join(root, 'profile');
  writeFileSync(join(root, 'keep'), 'unrelated');
  const custom = stageProfile('examples/ocean', output);
  expect(custom.title).toBe('Example Policy Viewer');
  expect(custom.logo).toBeTruthy();
  const standalone = stageProfile(undefined, output);
  expect(standalone.logo).toBeNull();
  expect(existsSync(join(output, 'public', custom.logo ?? ''))).toBe(false);
  expect(existsSync(join(root, 'keep'))).toBe(true);
});

it('stages only self-contained adapters and styles, then removes them on a default build', () => {
  const output = folder();
  stageProfile('examples/ocean', output);
  expect(readFileSync(join(output, 'header.js'), 'utf8')).toContain('Example portal');
  expect(readFileSync(join(output, 'preferences.js'), 'utf8')).toContain('example:theme');
  expect(readFileSync(join(output, 'theme.css'), 'utf8')).toContain('ocean');
  stageProfile(undefined, output);
  expect(readFileSync(join(output, 'header.js'), 'utf8')).not.toContain('Example portal');
  expect(readFileSync(join(output, 'preferences.js'), 'utf8')).not.toContain('example:theme');
  expect(readFileSync(join(output, 'theme.css'), 'utf8')).toBe('');
});

it.each([
  ['preferences.js', 'export function readTheme() {}', 'writeTheme'],
  ['header.js', 'export const other = 1;', 'mountHeader'],
  ['theme.css', '@import "https://example.org/theme.css";', 'theme.css'],
])('rejects an invalid %s before publishing', (file, contents, field) => {
  const input = folder();
  writeFileSync(join(input, 'profile.json'), '{"schemaVersion":1}');
  writeFileSync(join(input, file), contents);
  expect(() => stageProfile(input, folder())).toThrow(field);
});

it('protects profile source inside the generated output', () => {
  const output = folder();
  const input = mkdtempSync(join(output, 'input-'));
  const manifest = join(input, 'profile.json');
  writeFileSync(manifest, '{"schemaVersion":1}');
  const alias = join(folder(), 'alias');
  symlinkSync(input, alias, 'dir');
  expect(() => stageProfile(alias, output)).toThrow(/generated/);
  expect(existsSync(manifest)).toBe(true);
});

it('requires a stylesheet for an extra theme', () => {
  const input = folder();
  writeFileSync(join(input, 'profile.json'), JSON.stringify({
    schemaVersion: 1,
    extraThemes: [{ id: 'outside', label: 'Outside', scheme: 'dark' }],
  }));
  expect(() => stageProfile(input, folder())).toThrow('theme.css');
  writeFileSync(join(input, 'theme.css'), '/* empty */');
  expect(() => stageProfile(input, folder())).toThrow('theme.css');
});
