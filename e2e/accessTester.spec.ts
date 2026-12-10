import { test, expect } from './fixtures';

test('the access tester announces the verdict and clears it when the policy changes', async ({ page }) => {
  await page.goto('/');
  await page.getByRole('button', { name: 'Test Access', exact: true }).click();
  const tester = page.locator('#access-tester-panel');
  const status = tester.getByRole('status');
  await expect(status).toHaveText('');

  await tester.getByRole('button', { name: 'Check Access' }).click();
  // default-deny-all denies everything
  await expect(status).toHaveText(/^Verdict: denied\. \S/);

  await page.getByRole('button', { name: 'Examples', exact: true }).click();
  await page
    .getByRole('dialog', { name: 'Policy Examples' })
    .getByRole('button', { name: 'allow-app-to-app-same-namespace' })
    .click();
  await expect(status).toHaveText('');
});
