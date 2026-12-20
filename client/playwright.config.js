import { randomUUID } from 'node:crypto';
import { defineConfig } from '@playwright/test';

// Only the isolated test backend and its workers use this disposable value.
process.env.AVALON_E2E_KEY ??= randomUUID();
const baseURL = 'http://127.0.0.1:5179';
const api = 'http://127.0.0.1:3109';
export default defineConfig({
  testDir: './e2e', testMatch: '**/*.e2e.js',
  timeout: 60000,
  workers: 1,
  use: {
    baseURL, channel: process.env.E2E_CHANNEL || 'chrome',
    viewport: { width: 390, height: 844 },
    hasTouch: true, isMobile: true,
    trace: 'retain-on-failure',
    actionTimeout: 8000,
  },
  webServer: [
    { command: 'node ../server/server.js', env: { PORT: '3109', BOT_GRACE_MS: '1000', HOST_GRACE_MS: process.env.REAL_GRACE ? '' : '5000', DEV_PASSKEY: process.env.AVALON_E2E_KEY }, url: api + '/health' },
    { command: 'npm run dev -- --host 127.0.0.1 --port 5179 --strictPort',
      env: { SOCKET_PROXY_TARGET: api }, url: baseURL },
  ],
});
