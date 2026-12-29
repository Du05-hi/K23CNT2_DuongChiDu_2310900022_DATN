import { defineConfig, devices } from '@playwright/test';

export default defineConfig({
  testDir: './e2e',
  outputDir: './e2e/artifacts',
  timeout: 30_000,
  webServer: [
    {
      command: 'npx dotenv -e .env.test -- npm run dev',
      cwd: '../server',
      url: 'http://127.0.0.1:5000/health',
      timeout: 120_000,
      reuseExistingServer: true,
    },
    {
      command: 'npx vite --host 127.0.0.1 --port 5173',
      cwd: '.',
      url: 'http://127.0.0.1:5173',
      timeout: 120_000,
      reuseExistingServer: true,
    },
  ],
  use: {
    baseURL: 'http://127.0.0.1:5173',
    trace: 'retain-on-failure',
  },
  projects: [
    { name: 'desktop', use: { ...devices['Desktop Chrome'] } },
    { name: 'mobile', use: { ...devices['Desktop Chrome'], viewport: { width: 375, height: 812 } } },
  ],
});
