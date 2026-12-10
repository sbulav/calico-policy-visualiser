import { test as base, expect } from '@playwright/test';

export type CspViolation = {
  directive: string;
  blockedURI: string;
  sourceFile: string;
};

declare global {
  interface Window {
    __cspViolations: CspViolation[];
  }
}

type Fixtures = {
  /** Content-Security-Policy violations the page reported so far. */
  cspViolations: () => Promise<CspViolation[]>;
};

/**
 * Every test records `securitypolicyviolation` events from before the first
 * script runs, in every page of its browser context, and fails if any page
 * reported one.
 */
export const test = base.extend<Fixtures>({
  cspViolations: [async ({ context, page }, use) => {
    await context.addInitScript(() => {
      window.__cspViolations = [];
      document.addEventListener('securitypolicyviolation', (e) => {
        window.__cspViolations.push({
          directive: e.effectiveDirective,
          blockedURI: e.blockedURI,
          sourceFile: e.sourceFile,
        });
      });
    });
    await use(() => page.evaluate(() => window.__cspViolations ?? []));
    for (const open of context.pages()) {
      if (open.isClosed() || !open.url().startsWith('http')) continue;
      const violations = await open.evaluate(() => window.__cspViolations ?? []);
      expect(violations, `Content-Security-Policy violations on ${open.url()}`).toEqual([]);
    }
  }, { auto: true }],
});

export { expect };
