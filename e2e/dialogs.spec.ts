import type { Locator, Page } from '@playwright/test';

import { test, expect } from './fixtures';

const FOCUSABLE = 'button:not([disabled]), input:not([disabled]), a[href], [tabindex]:not([tabindex="-1"])';

/** Where keyboard focus is: inside the dialog, on the page behind it, or outside the page (browser UI). */
function focusLocation(dialog: Locator) {
  return dialog.evaluate((element) => {
    const active = document.activeElement;
    if (active === null || active === document.body) return 'outside-page';
    return element.contains(active) ? 'dialog' : 'page-behind';
  });
}

async function expectTabStaysInDialog(page: Page, dialog: Locator, key: 'Tab' | 'Shift+Tab') {
  // One full cycle plus a wrap: focus may step out to the browser UI, never onto the page behind.
  const presses = (await dialog.locator(FOCUSABLE).count()) + 2;
  const seen = new Set<string>();
  for (let i = 0; i < presses; i++) {
    await page.keyboard.press(key);
    const location = await focusLocation(dialog);
    expect(location, `focus after ${key} #${i + 1}`).not.toBe('page-behind');
    seen.add(location);
  }
  expect(seen.has('dialog')).toBe(true);
}

const DIALOGS = [
  { opener: 'Examples', title: 'Policy Examples' },
  { opener: 'URL / Share', title: 'Load or Share Policy' },
];

for (const { opener, title } of DIALOGS) {
  test(`the ${title} dialog keeps focus inside and returns it on Escape`, async ({ page }) => {
    await page.goto('/');
    const openerButton = page.getByRole('button', { name: opener, exact: true });
    await openerButton.click();
    const dialog = page.getByRole('dialog', { name: title });
    await expect(dialog).toBeVisible();

    await expectTabStaysInDialog(page, dialog, 'Tab');
    await expectTabStaysInDialog(page, dialog, 'Shift+Tab');

    await page.keyboard.press('Escape');
    await expect(dialog).toBeHidden();
    await expect(openerButton).toBeFocused();
  });
}
