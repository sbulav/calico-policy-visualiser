import { defineConfig, devices } from '@playwright/test';

const PORT = process.env.DEPLOYMENT_PROFILE ? 4174 : 4173;

// On NixOS the browsers come from nixpkgs (see flake.nix) and are linked against its libraries.
// A host LD_LIBRARY_PATH can shadow them with incompatible builds, so the browser gets it empty.
const BROWSER_ENV = { LD_LIBRARY_PATH: '' };

// Browser tests run against the production build (`npm run build` first), so
// they see the same bundle and Content-Security-Policy that users get.
export default defineConfig({
  testDir: './e2e',
  fullyParallel: true,
  forbidOnly: Boolean(process.env.CI),
  retries: process.env.CI ? 1 : 0,
  reporter: process.env.CI ? [['list'], ['html', { open: 'never' }]] : 'list',
  use: {
    baseURL: `http://localhost:${PORT}`,
    trace: 'retain-on-failure',
    launchOptions: { env: BROWSER_ENV },
  },
  projects: [
    { name: 'chromium', use: { ...devices['Desktop Chrome'] } },
  ],
  webServer: {
    command: `npx vite preview --port ${PORT} --strictPort`,
    url: `http://localhost:${PORT}`,
    reuseExistingServer: !process.env.CI,
  },
});
