import { defineConfig } from '@playwright/test';

const PORT = 4173;

export default defineConfig({
  testDir: './e2e',
  // One shared database, reset before each test — run serially.
  workers: 1,
  fullyParallel: false,
  retries: 0,
  reporter: [['list'], ['html', { open: 'never' }]],
  use: {
    baseURL: `http://localhost:${PORT}`,
    timezoneId: 'Asia/Kolkata',
    locale: 'en-IN',
    trace: 'retain-on-failure',
    screenshot: 'only-on-failure',
  },
  webServer: {
    command: 'npx vite build --logLevel warn && node server/index.ts',
    url: `http://localhost:${PORT}/api/health`,
    reuseExistingServer: false,
    timeout: 120_000,
    env: {
      PORT: String(PORT),
      DB_PATH: 'data/e2e.db',
      APP_SECRET: 'e2e-only-secret-e2e-only-secret-e2e-only',
      RESET_DB_ON_START: '1',
      E2E_TEST_HOOKS: '1',
    },
  },
  projects: [
    {
      name: 'phone',
      testIgnore: /recording\.spec\.ts/,
      use: { browserName: 'chromium', viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true, deviceScaleFactor: 2 },
    },
    {
      name: 'desktop',
      testIgnore: /recording\.spec\.ts/,
      use: { browserName: 'chromium', viewport: { width: 1366, height: 900 } },
    },
    {
      // `npm run record` — phone-width screen recordings for the submission.
      name: 'recording',
      testMatch: /recording\.spec\.ts/,
      use: {
        browserName: 'chromium',
        viewport: { width: 390, height: 844 },
        isMobile: true,
        hasTouch: true,
        deviceScaleFactor: 2,
        video: { mode: 'on', size: { width: 390, height: 844 } },
        launchOptions: { slowMo: 250 },
      },
    },
  ],
});
