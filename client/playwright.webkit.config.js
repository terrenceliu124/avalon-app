import { defineConfig, devices } from '@playwright/test';

const uiPort = process.env.TEST_UI_PORT || '5197';
const apiPort = process.env.TEST_API_PORT || '3197';
const api = 'http://127.0.0.1:' + apiPort;
const baseURL = 'http://127.0.0.1:' + uiPort;
export default defineConfig({
  testDir: './e2e',
  testMatch: [
    '**/absence.e2e.js', '**/phone.e2e.js', '**/table.e2e.js', '**/device.e2e.js', '**/kick.e2e.js',
    '**/nextRoom.e2e.js', '**/sprint6.e2e.js', '**/multiplayer.e2e.js',
    '**/table-privacy.e2e.js',
    '**/table-invite.e2e.js', '**/table-speaking.e2e.js', '**/table-incomplete.e2e.js',
  ],
  grepInvert: /three slow reconnects/, // Chrome DevTools network throttling
  workers: 1, timeout: 60000, outputDir: 'test-results/webkit',
  use: { ...devices['iPhone 13'], browserName: 'webkit', baseURL, actionTimeout: 8000 },
  webServer: [
    { command: 'node ../server/server.js', env:{PORT:apiPort,AVALON_DATA_DIR:''}, url:api+'/health' },
    { command:'npm run dev -- --host 127.0.0.1 --port ' + uiPort + ' --strictPort', env:{SOCKET_PROXY_TARGET:api}, url:baseURL },
  ],
});
