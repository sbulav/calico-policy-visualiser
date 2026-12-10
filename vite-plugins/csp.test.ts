import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

import { build, createServer, type Rollup } from 'vite';
import { afterAll, describe, expect, it } from 'vitest';

const ROOT = fileURLToPath(new URL('..', import.meta.url));
const SOURCE_HTML = readFileSync(new URL('../index.html', import.meta.url), 'utf8');
const CSP_META = /<meta http-equiv="Content-Security-Policy" content="([^"]+)">/;

async function buildIndexHtml(): Promise<string> {
  const output = await build({ root: ROOT, logLevel: 'silent', build: { write: false } });
  const bundles = (Array.isArray(output) ? output : [output]) as Rollup.RollupOutput[];
  const page = bundles.flatMap((bundle) => bundle.output).find((file) => file.fileName === 'index.html');
  if (!page || page.type !== 'asset') throw new Error('The build produced no index.html');
  return String(page.source);
}

describe('Content-Security-Policy meta tag', () => {
  let builtHtml: Promise<string> | undefined;
  const builtIndexHtml = () => (builtHtml ??= buildIndexHtml());

  it('is in the production build, on one line, before any script or stylesheet', async () => {
    const html = await builtIndexHtml();
    const line = html.split('\n').find((l) => CSP_META.test(l));
    expect(line, 'one line holds the whole meta tag').toBeDefined();
    const metaAt = html.search(CSP_META);
    for (const tag of ['<script', '<link rel="stylesheet"', '<link rel="modulepreload"']) {
      const at = html.indexOf(tag);
      if (at !== -1) expect(metaAt, `CSP meta before ${tag}`).toBeLessThan(at);
    }
  }, 60_000);

  it('allows only same-origin scripts and requires Trusted Types', async () => {
    const policy = CSP_META.exec(await builtIndexHtml())?.[1] ?? '';
    const directives = new Map(policy.split(';').map((d) => {
      const [name, ...values] = d.trim().split(/\s+/);
      return [name, values] as const;
    }));
    expect(directives.get('script-src')).toEqual(["'self'"]);
    expect(directives.get('object-src')).toEqual(["'none'"]);
    expect(directives.get('base-uri')).toEqual(["'self'"]);
    expect(directives.get('require-trusted-types-for')).toEqual(["'script'"]);
    // `?url=` links fetch YAML from any http(s) host the user confirms.
    expect(directives.get('connect-src')).toEqual(["'self'", 'https:', 'http:']);
  }, 60_000);

  describe('in the dev server', () => {
    const server = createServer({ root: ROOT, logLevel: 'silent', server: { middlewareMode: true }, appType: 'custom' });
    afterAll(async () => (await server).close());

    it('is absent, because React Refresh injects an inline script', async () => {
      const html = await (await server).transformIndexHtml('/', SOURCE_HTML);
      expect(html).toContain('/@react-refresh');
      expect(html).not.toContain('Content-Security-Policy');
    });
  });
});
