import type { Page } from '@playwright/test';
import AxeBuilder from '@axe-core/playwright';

import { test, expect } from './fixtures';

/**
 * Rules or elements excluded from the scan. Each entry needs a reason and a
 * removal deadline; none are needed today.
 */
const EXCLUSIONS: { selector: string; reason: string; removeBy: string }[] = [];

async function expectNoSeriousViolations(page: Page) {
  let builder = new AxeBuilder({ page }).withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa']);
  for (const { selector } of EXCLUSIONS) builder = builder.exclude(selector);
  const { violations } = await builder.analyze();
  const serious = violations
    .filter((v) => v.impact === 'serious' || v.impact === 'critical')
    .map((v) => ({ id: v.id, impact: v.impact, help: v.help, nodes: v.nodes.map((n) => `${n.target.join(' ')} ${n.html.slice(0, 160)} ${n.failureSummary ?? ''}`) }));
  expect(serious).toEqual([]);
}

// With no saved theme the OS colour scheme picks midnight (dark) or light, so
// both themes that users get without choosing are scanned.
for (const colorScheme of ['dark', 'light'] as const) {
  test.describe(`${colorScheme} colour scheme`, () => {
    test.use({ colorScheme });

    test.beforeEach(async ({ page }) => {
      await page.goto('/');
      await expect(page.getByRole('heading', { name: 'Explanation', exact: true })).toBeVisible();
    });

    test('startup has no serious accessibility violations', async ({ page }) => {
      await expectNoSeriousViolations(page);
    });

    test('a loaded graph has no serious accessibility violations', async ({ page }) => {
      await page.getByRole('button', { name: 'Examples', exact: true }).click();
      await page
        .getByRole('dialog', { name: 'Policy Examples' })
        .getByRole('button', { name: 'allow-cross-namespace-by-label' })
        .click();
      await expect(page.locator('.react-flow__node').nth(2)).toBeVisible();
      await expectNoSeriousViolations(page);
    });

    for (const { opener, title } of [
      { opener: 'Examples', title: 'Policy Examples' },
      { opener: 'URL / Share', title: 'Load or Share Policy' },
    ]) {
      test(`the ${title} dialog has no serious accessibility violations`, async ({ page }) => {
        await page.getByRole('button', { name: opener, exact: true }).click();
        await expect(page.getByRole('dialog', { name: title })).toBeVisible();
        await expectNoSeriousViolations(page);
      });
    }

    test('the access tester has no serious accessibility violations', async ({ page }) => {
      await page.getByRole('button', { name: 'Test Access', exact: true }).click();
      const tester = page.locator('#access-tester-panel');
      await tester.getByRole('button', { name: 'Check Access' }).click();
      await expect(tester.getByRole('status')).not.toHaveText('');
      await expectNoSeriousViolations(page);
    });
  });
}
