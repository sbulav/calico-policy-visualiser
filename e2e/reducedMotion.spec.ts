import type { Page } from '@playwright/test';

import { test, expect } from './fixtures';

// The startup policy denies everything, so none of its edges carry traffic.
// This example has allow rules, whose edges animate when motion is allowed.
async function openExampleWithTraffic(page: Page) {
  await page.goto('/');
  await page.getByRole('button', { name: 'Examples', exact: true }).click();
  await page
    .getByRole('dialog', { name: 'Policy Examples' })
    .getByRole('button', { name: 'allow-cross-namespace-by-label' })
    .click();
  await expect(page.locator('.react-flow__edge')).toHaveCount(6);
}

test.describe('with no motion preference', () => {
  test.use({ contextOptions: { reducedMotion: 'no-preference' } });

  test('traffic edges animate', async ({ page }) => {
    await openExampleWithTraffic(page);
    await expect(page.locator('.react-flow__edge.animated').first()).toBeAttached();
  });

  test('edges stop animating as soon as the user turns on reduced motion', async ({ page }) => {
    await openExampleWithTraffic(page);
    await page.emulateMedia({ reducedMotion: 'reduce' });
    await expect(page.locator('.react-flow__edge.animated')).toHaveCount(0);
  });
});

test.describe('with reduced motion', () => {
  test.use({ contextOptions: { reducedMotion: 'reduce' } });

  test('no edge animates', async ({ page }) => {
    await openExampleWithTraffic(page);
    await expect(page.locator('.react-flow__edge.animated')).toHaveCount(0);
  });
});
