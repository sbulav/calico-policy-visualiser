import type { Locator, Page } from '@playwright/test';

import { test, expect } from './fixtures';

type Step = { key: string; size: number };

async function expectKeyboardResize(
  page: Page,
  separatorName: string,
  panel: Locator,
  dimension: 'width' | 'height',
  steps: Step[],
) {
  const separator = page.getByRole('separator', { name: separatorName });
  await separator.focus();
  for (const { key, size } of steps) {
    await page.keyboard.press(key);
    await expect(separator, `${key} on "${separatorName}"`).toHaveAttribute('aria-valuenow', String(size));
    await expect.poll(async () => Math.round((await panel.boundingBox())?.[dimension] ?? 0), {
      message: `${dimension} of the panel after ${key} on "${separatorName}"`,
    }).toBe(size);
  }
}

test.beforeEach(async ({ page }) => {
  await page.goto('/');
  await expect(page.getByRole('heading', { name: 'Explanation', exact: true })).toBeVisible();
});

test('the editor panel resizes from the keyboard', async ({ page }) => {
  await expectKeyboardResize(page, 'Resize editor panel', page.locator('#yaml-editor-panel'), 'width', [
    { key: 'ArrowRight', size: 360 },
    { key: 'ArrowLeft', size: 350 },
    { key: 'Shift+ArrowLeft', size: 300 },
    { key: 'Home', size: 250 },
    { key: 'End', size: 600 },
  ]);
});

test('the explanation panel resizes from the keyboard', async ({ page }) => {
  // The divider sits above the panel, so moving it up grows the panel.
  // The maximum is two thirds of the 720 px viewport.
  await expectKeyboardResize(page, 'Resize explanation panel', page.getByRole('region', { name: 'Explanation', exact: true }), 'height', [
    { key: 'ArrowUp', size: 218 },
    { key: 'ArrowDown', size: 208 },
    { key: 'Home', size: 80 },
    { key: 'End', size: 480 },
  ]);
});

test('the access tester panel resizes from the keyboard', async ({ page }) => {
  await page.getByRole('button', { name: 'Test Access' }).click();
  // The divider sits left of the panel, so moving it left grows the panel.
  await expectKeyboardResize(page, 'Resize access tester panel', page.locator('#access-tester-panel'), 'width', [
    { key: 'ArrowLeft', size: 330 },
    { key: 'ArrowRight', size: 320 },
    { key: 'Home', size: 260 },
    { key: 'End', size: 500 },
  ]);
});
