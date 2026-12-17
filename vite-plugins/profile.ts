import { createHash } from 'node:crypto';
import { existsSync, mkdirSync, readFileSync, realpathSync, rmSync, writeFileSync } from 'node:fs';
import { extname, isAbsolute, join, relative, resolve, sep } from 'node:path';

import { buildSync, transformSync } from 'esbuild';

import { parseProfile } from '../src/deployment/profile.ts';

function inside(root: string, file: string) {
  const path = relative(root, file);
  return path !== '..' && !path.startsWith('..' + sep) && !isAbsolute(path);
}

function localFile(root: string, name: string, field: string) {
  const file = resolve(root, name);
  const target = existsSync(file) ? realpathSync(file) : file;
  if (isAbsolute(name) || /^[a-z]+:/i.test(name) || !inside(root, target)) {
    throw new Error(field + ' must be inside the profile directory: ' + name);
  }
  return target;
}

function bundle(name: string, source: string) {
  const css = name === 'theme.css';
  // No resolveDir: a profile must supply self-contained modules and CSS.
  const result = buildSync({
    stdin: { contents: source, sourcefile: name, loader: css ? 'css' : 'js' },
    bundle: true,
    write: false,
    metafile: true,
    format: 'esm',
    minifyWhitespace: css,
  });
  const [file] = Object.values(result.metafile.outputs);
  if (file.imports.length || Object.keys(result.metafile.inputs).length !== 1) {
    throw new Error(name + ' must be self-contained');
  }
  const code = result.outputFiles[0].text;
  if (css) return code;

  const required = name === 'header.js' ? ['mountHeader'] : ['readTheme', 'writeTheme'];
  for (const key of required) {
    if (!file.exports.includes(key)) throw new Error(name + ' must export ' + key);
  }
  // An exception during module evaluation must not prevent the app from loading.
  return transformSync(code, {
    format: 'iife',
    globalName: 'adapter',
    banner: 'export default (() => { try {',
    footer: `return adapter; } catch (error) { console.warn('Cannot initialise ${name}', error); return null; } })();`,
  }).code;
}

// Only the selected assets and adapters enter the build. Never copy a distributor's
// whole directory (which may contain unrelated files) into the published site.
export function stageProfile(directory: string | undefined, output: string) {
  const root = directory === undefined ? undefined : realpathSync(directory);
  if (root && existsSync(output) && inside(realpathSync(output), root)) {
    throw new Error('Keep DEPLOYMENT_PROFILE outside the generated profile directory');
  }
  rmSync(output, { recursive: true, force: true });
  const assets = join(output, 'public');
  mkdirSync(assets, { recursive: true });
  const manifest = root ? readFileSync(localFile(root, 'profile.json', 'profile.json'), 'utf8') : '{"schemaVersion":1}';
  let input: unknown;
  try {
    input = JSON.parse(manifest);
  } catch {
    throw new Error('Invalid JSON in profile.json');
  }
  const profile = parseProfile(input);

  function image(name: string | null, field: string) {
    if (!name || !root) return null;
    const source = localFile(root, name, field);
    const extension = extname(name).toLowerCase();
    if (!['.svg', '.png', '.ico', '.jpg', '.jpeg', '.webp'].includes(extension)) {
      throw new Error(field + ' must be an image: ' + name);
    }
    const contents = readFileSync(source);
    const hash = createHash('sha256').update(contents).digest('hex').slice(0, 16);
    const filename = field + '-' + hash + extension;
    writeFileSync(join(assets, filename), contents);
    return '/' + filename;
  }

  for (const name of ['header.js', 'preferences.js', 'theme.css']) {
    const present = root && existsSync(join(root, name));
    const fallback = name === 'theme.css' ? '' : 'export default null;';
    const contents = present
      ? bundle(name, readFileSync(localFile(root, name, name), 'utf8'))
      : fallback;
    if (name === 'theme.css' && profile.hasExtraThemes && !contents.trim()) {
      throw new Error('extraThemes requires a non-empty theme.css');
    }
    writeFileSync(join(output, name), contents);
  }

  const logo = image(profile.logo, 'logo');
  const favicon = image(profile.favicon, 'favicon');
  if (!favicon) writeFileSync(join(assets, 'favicon.svg'), readFileSync('public/favicon.svg'));
  return { ...profile, logo, favicon: favicon ?? '/favicon.svg' };
}
