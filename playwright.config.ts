import { defineConfig, devices } from '@playwright/test';

export default defineConfig({
  testDir: './tests/e2e',
  fullyParallel: true,
  forbidOnly: !!process.env.CI,
  retries: process.env.CI ? 2 : 0,
  workers: process.env.CI ? 4 : undefined,
  reporter: 'html',
  use: {
    trace: 'on-first-retry',
    baseURL: 'http://127.0.0.1:3000',
  },

  projects: [
    {
      name: 'chromium',
      use: { ...devices['Desktop Chrome'] },
    },
  ],

  webServer: [
    {
      command: 'uv run uvicorn backend.main:app --port 8080',
      cwd: 'backend',
      url: 'http://127.0.0.1:8080',
      env: { DATABASE_URL: '' },
      timeout: 120_000,
      reuseExistingServer: false,
    },
    {
      // Browser workflows do not use generated social preview images.
      command: 'npm run dev --ignore-scripts -- --hostname 127.0.0.1 --port 3000',
      cwd: 'webapp',
      url: 'http://127.0.0.1:3000',
      env: {
        NEXT_PUBLIC_CLERK_ENABLED: 'false',
        BACKEND_URL: 'http://127.0.0.1:8080',
        NEXT_PUBLIC_POSTHOG_PROJECT_TOKEN: '',
        NEXT_PUBLIC_POSTHOG_KEY: '',
        POSTHOG_PERSONAL_API_KEY: '',
        POSTHOG_PROJECT_ID: '',
      },
      timeout: 120_000,
      reuseExistingServer: false,
    },
  ],
});
