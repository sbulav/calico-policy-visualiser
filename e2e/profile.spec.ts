import { test, expect } from './fixtures';

const ocean = process.env.DEPLOYMENT_PROFILE === 'examples/ocean';

test.skip(!!process.env.DEPLOYMENT_PROFILE && !ocean, 'Only the example and standalone have known branding');

test('applies the selected profile before the application starts', async ({ page }) => {
  await page.emulateMedia({ colorScheme: 'dark' });
  let resume!: () => void;
  const gate = new Promise<void>(resolve => { resume = resolve; });
  await page.route(/\/assets\/index-[^/]+\.js$/, async route => {
    await gate;
    await route.continue();
  });
  const expected = ocean ? 'ocean' : 'midnight';
  try {
    await page.goto('/', { waitUntil: 'commit' });
    await expect(page.locator('html')).toHaveAttribute('data-theme', expected);
    await expect(page.locator('#root')).toBeEmpty();
    await expect(page.locator('script[src*="theme-init"]')).toHaveAttribute('src', /theme-init-[\w-]+\.js/);
  } finally {
    resume();
  }

  const title = ocean ? 'Example Policy Viewer' : 'Calico Network Policy Visualiser';
  await expect(page).toHaveTitle(title);
  await expect(page.locator('header h1')).toContainText(title);
  await expect(page.locator('header img')).toHaveCount(ocean ? 1 : 0);
  if (ocean) {
    await expect.poll(() => page.locator('header img').evaluate(img => (img as HTMLImageElement).naturalWidth)).toBeGreaterThan(0);
    await expect(page.locator('html')).toHaveCSS('--theme-canvas', '#071e30');
  }
  await expect(page.locator('link[rel="icon"]')).toHaveAttribute('href', ocean ? /favicon-.*\.svg/ : '/favicon.svg');
  await expect(page.getByRole('link', { name: 'Example portal' })).toHaveCount(ocean ? 1 : 0);
  await page.getByRole('button', { name: 'Settings' }).click();
  await expect(page.getByLabel('Theme', { exact: true })).toHaveValue(expected);
  await expect(page.getByRole('option')).toHaveCount(ocean ? 7 : 6);
});

test('keeps the header keyboard accessible at phone width', async ({ page }) => {
  await page.setViewportSize({ width: 320, height: 720 });
  await page.goto('/');
  const header = page.locator('header');
  await expect(header).toBeVisible();
  expect(await header.evaluate(el => el.scrollWidth <= el.clientWidth)).toBe(true);
  await page.keyboard.press('Tab');
  const first = ocean
    ? page.getByRole('link', { name: 'Example portal' })
    : page.getByRole('button', { name: 'Examples', exact: true });
  await expect(first).toBeFocused();
});

test('applies preference precedence and saves explicitly to both stores', async ({ page }) => {
  await page.addInitScript(() => {
    localStorage.setItem('calico-visualiser:theme', 'light');
    sessionStorage.setItem('example:theme', 'dracula');
  });
  await page.goto('/');
  await page.getByRole('button', { name: 'Settings' }).click();
  const select = page.getByLabel('Theme', { exact: true });
  await expect(select).toHaveValue(ocean ? 'dracula' : 'light');
  expect(await page.evaluate(() => localStorage.getItem('calico-visualiser:theme'))).toBe('light');
  await select.selectOption('nord');
  await expect(page.locator('html')).toHaveAttribute('data-theme', 'nord');
  expect(await page.evaluate(() => localStorage.getItem('calico-visualiser:theme'))).toBe('nord');
  expect(await page.evaluate(() => sessionStorage.getItem('example:theme'))).toBe(ocean ? 'nord' : 'dracula');
});

test('keeps the editor and theme picker usable when both stores throw', async ({ page }) => {
  await page.addInitScript(() => {
    for (const key of ['localStorage', 'sessionStorage']) {
      Object.defineProperty(window, key, { get() { throw new Error('Storage disabled'); } });
    }
  });
  await page.goto('/');
  await page.getByRole('button', { name: 'Settings' }).click();
  await page.getByLabel('Theme', { exact: true }).selectOption('ember');
  await expect(page.locator('html')).toHaveAttribute('data-theme', 'ember');
  await page.keyboard.press('Escape');
  await page.locator('.cm-content').click();
  await page.keyboard.type('# test');
  await expect(page.locator('.cm-content')).toContainText('# test');
});

test('development Strict Mode cleans up the header before remounting', async ({ page }) => {
  await page.emulateMedia({ colorScheme: 'dark' });
  // Replace only the distributor adapter. A leaked listener survives even if
  // the host clears all children on unmount.
  if (ocean) {
    await page.route('**/generated/profile/header.js*', route => route.fulfill({
      contentType: 'text/javascript',
      body: `
        export default {
          mountHeader(element) {
            const button = document.createElement('button');
            button.textContent = 'Check listeners';
            element.append(button);
            const record = () => document.title += '!';
            document.addEventListener('click', record);
            return () => document.removeEventListener('click', record);
          }
        };
      `,
    }));
  }
  const { createServer } = await import('vite');
  const server = await createServer({ server: { host: '127.0.0.1', port: 0 }, logLevel: 'error' });
  try {
    await server.listen();
    const [url] = server.resolvedUrls?.local ?? [];
    if (!url) throw new Error('No local development server');
    await page.goto(url);
    await expect(page.locator('html')).toHaveAttribute('data-theme', ocean ? 'ocean' : 'midnight');
    await expect(page.locator('header h1')).toBeVisible();
    if (ocean) {
      await page.getByRole('button', { name: 'Check listeners' }).click();
      await expect(page).toHaveTitle('Example Policy Viewer!');
    } else {
      await expect(page.locator('[data-deployment-header]')).toHaveCount(0);
    }
  } finally {
    await server.close();
  }
});
