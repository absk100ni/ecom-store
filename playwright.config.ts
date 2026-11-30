import { defineConfig, devices } from '@playwright/test';

export default defineConfig({
  testDir: './tests/e2e',
  fullyParallel: false,
  retries: 0,
  reporter: [['list']],
  use: {
    baseURL: 'http://127.0.0.1:3000',
    trace: 'retain-on-failure',
    screenshot: 'only-on-failure',
  },
  projects: [
    { name: 'desktop-chromium', use: { ...devices['Desktop Chrome'] } },
    { name: 'mobile-chromium', use: { ...devices['Pixel 7'] } },
  ],
  webServer: {
    command: 'VITE_INSTAGRAM_URL=https://instagram.example/test VITE_INSTAGRAM_HANDLE=@lucubraelec VITE_YOUTUBE_URL=https://youtube.example/test VITE_YOUTUBE_HANDLE=LucubraElec VITE_FACEBOOK_URL=https://facebook.example/test VITE_FACEBOOK_HANDLE=LucubraElec npm run dev -- --host 127.0.0.1',
    url: 'http://127.0.0.1:3000',
    reuseExistingServer: false,
    timeout: 120_000,
  },
});
