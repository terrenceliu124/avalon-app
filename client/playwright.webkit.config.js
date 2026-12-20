import { defineConfig, devices } from '@playwright/test';

const api = 'http://127.0.0.1:3197';
const baseURL = 'http://127.0.0.1:5197';
export default defineConfig({
  testDir: './e2e', testMatch: ['**/phone.e2e.js','**/table.e2e.js','**/device.e2e.js','**/kick.e2e.js','**/nextRoom.e2e.js'],
  grepInvert: /three slow reconnects/, // Chrome DevTools network throttling
  workers: 1, timeout: 60000, outputDir: 'test-results/webkit',
  use: { ...devices['iPhone 13'], browserName: 'webkit', baseURL, actionTimeout: 8000 },
  webServer: [
    { command: 'node ../server/server.js', env:{PORT:'3197',AVALON_DATA_DIR:''}, url:api+'/health' },
    { command:'npm run dev -- --host 127.0.0.1 --port 5197 --strictPort', env:{SOCKET_PROXY_TARGET:api}, url:baseURL },
  ],
});
