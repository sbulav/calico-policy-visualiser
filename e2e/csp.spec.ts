import { test, expect } from './fixtures';

// Every test here also fails on any Content-Security-Policy violation (see fixtures.ts).

const REMOTE_POLICY_URL = 'https://policies.example.test/csp-fixture.yaml';
const REMOTE_POLICY_YAML = `apiVersion: projectcalico.org/v3
kind: NetworkPolicy
metadata:
  name: csp-remote-fixture
  namespace: default
spec:
  selector: app == 'web'
  types:
    - Ingress
  ingress:
    - action: Allow
      source:
        selector: app == 'frontend'
`;

// A 1x1 transparent PNG, served for the disallowed host so only the policy can stop it loading.
const PIXEL_PNG = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNkYAAAAAYAAjCB0C8AAAAASUVORK5CYII=', 'base64');
const BLOCKED_IMAGE_URL = 'https://blocked.example.test/pixel.png';

test('the policy really blocks a resource it does not allow', async ({ page, cspViolations }) => {
  await page.route(BLOCKED_IMAGE_URL, (route) => route.fulfill({ contentType: 'image/png', body: PIXEL_PNG }));
  await page.goto('/');

  const outcome = await page.evaluate((src) => new Promise<string>((resolve) => {
    const img = document.createElement('img');
    img.onload = () => resolve('loaded');
    img.onerror = () => resolve('blocked');
    img.src = src;
    document.body.append(img);
  }), BLOCKED_IMAGE_URL);

  expect(outcome).toBe('blocked');
  await expect.poll(cspViolations).toContainEqual(expect.objectContaining({
    directive: 'img-src',
    blockedURI: BLOCKED_IMAGE_URL,
  }));
  // This violation was the point of the test; clear it so the fixture's check passes.
  await page.evaluate(() => { window.__cspViolations = []; });
});

test('Trusted Types rejects HTML strings written into the DOM', async ({ page, cspViolations }) => {
  await page.goto('/');

  const outcome = await page.evaluate(() => {
    try {
      document.createElement('div').innerHTML = '<img src=x>';
      return 'accepted';
    } catch (error) {
      return error instanceof TypeError ? 'rejected' : String(error);
    }
  });

  expect(outcome).toBe('rejected');
  await expect.poll(cspViolations).toContainEqual(expect.objectContaining({ directive: 'require-trusted-types-for' }));
  await page.evaluate(() => { window.__cspViolations = []; });
});

test('editing YAML and opening the lazy panels cause no violations', async ({ page }) => {
  await page.goto('/');
  const editor = page.locator('.cm-content');
  await editor.click();
  await page.keyboard.press('ControlOrMeta+End');
  await page.keyboard.type('\n# edited in the browser test');
  await expect(editor).toContainText('# edited in the browser test');

  await page.getByRole('button', { name: 'Test Access', exact: true }).click();
  await expect(page.locator('#access-tester-panel').getByRole('button', { name: 'Check Access' })).toBeVisible();

  for (const [opener, title] of [['Examples', 'Policy Examples'], ['URL / Share', 'Load or Share Policy']]) {
    await page.getByRole('button', { name: opener, exact: true }).click();
    const dialog = page.getByRole('dialog', { name: title });
    await expect(dialog).toBeVisible();
    await page.keyboard.press('Escape');
    await expect(dialog).toBeHidden();
  }
});

test('a #policy= share link loads without violations', async ({ page }) => {
  await page.goto('/');
  await page.getByRole('button', { name: 'Examples', exact: true }).click();
  await page
    .getByRole('dialog', { name: 'Policy Examples' })
    .getByRole('button', { name: 'allow-app-to-app-same-namespace' })
    .click();
  await page.getByRole('button', { name: 'URL / Share', exact: true }).click();
  const shareLink = await page.getByRole('textbox', { name: 'Share link' }).inputValue();
  expect(shareLink).toContain('#policy=');

  const fresh = await page.context().newPage();
  await fresh.goto(shareLink);
  await expect(fresh.locator('.cm-content')).toContainText('name: allow-app-to-app-same-namespace');
});

test('a confirmed ?url= link fetches and loads the policy without violations', async ({ page }) => {
  await page.route(REMOTE_POLICY_URL, (route) => route.fulfill({
    status: 200,
    contentType: 'text/yaml',
    headers: { 'Access-Control-Allow-Origin': '*' },
    body: REMOTE_POLICY_YAML,
  }));

  await page.goto(`/?url=${encodeURIComponent(REMOTE_POLICY_URL)}`);
  const dialog = page.getByRole('dialog', { name: 'Load or Share Policy' });
  await expect(dialog).toContainText('policies.example.test');
  await dialog.getByRole('button', { name: 'Fetch YAML' }).click();

  await expect(page.locator('.cm-content')).toContainText('name: csp-remote-fixture');
});
