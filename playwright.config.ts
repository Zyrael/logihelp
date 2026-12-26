import { defineConfig } from '@playwright/test';

export default defineConfig({
  testDir: 'e2e',
  use: { baseURL: 'http://127.0.0.1:3199', locale: 'ru-RU' },
  webServer: {
    command: 'npm run build && sh e2e/server.sh',
    url: 'http://127.0.0.1:3199',
    reuseExistingServer: false,
    timeout: 120_000,
  },
});
