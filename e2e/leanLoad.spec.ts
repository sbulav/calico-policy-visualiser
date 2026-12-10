import type { Page } from '@playwright/test';

import { test, expect } from './fixtures';

// An example that exists only in the catalog, never in the startup policy.
const CATALOG_ONLY_ID = 'gnp-lock-down-control-plane';

/** Collects the bodies of every script the page downloads from now on. */
function recordScripts(page: Page): () => Promise<string[]> {
  const bodies: Promise<string>[] = [];
  page.on('response', (response) => {
    if (response.request().resourceType() === 'script') bodies.push(response.text());
  });
  return () => Promise.all(bodies);
}

test('startup shows the default policy without downloading the example catalog', async ({ page }) => {
  const scripts = recordScripts(page);
  await page.goto('/');
  await expect(page.locator('.cm-content')).toContainText('name: default-deny-all');
  await page.waitForLoadState('networkidle');

  expect((await scripts()).some((body) => body.includes(CATALOG_ONLY_ID))).toBe(false);

  await page.getByRole('button', { name: 'Examples', exact: true }).click();
  await expect(page.getByRole('dialog', { name: 'Policy Examples' }).getByRole('button', { name: CATALOG_ONLY_ID })).toBeVisible();
  expect((await scripts()).some((body) => body.includes(CATALOG_ONLY_ID))).toBe(true);
});

test('a #policy= share link opens its policy instead of the default', async ({ page }) => {
  await page.goto('/');
  await page.getByRole('button', { name: 'Examples', exact: true }).click();
  await page
    .getByRole('dialog', { name: 'Policy Examples' })
    .getByRole('button', { name: 'allow-app-to-app-same-namespace' })
    .click();
  await page.getByRole('button', { name: 'URL / Share', exact: true }).click();
  const shareLink = await page.getByRole('textbox', { name: 'Share link' }).inputValue();

  const fresh = await page.context().newPage();
  await fresh.goto(shareLink);
  await expect(fresh.locator('.cm-content')).toContainText('name: allow-app-to-app-same-namespace');
  await expect(fresh.locator('.cm-content')).not.toContainText('default-deny-all');
});
