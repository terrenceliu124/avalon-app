import { defineConfig, devices } from '@playwright/test';

const port = Number(process.env.RESTART_VITE_PORT || 5196);
const baseURL = 'http://127.0.0.1:' + port;
export default defineConfig({
  testDir: './e2e', testMatch: '**/restart.pw.js', timeout: 90000,
  use: process.env.RESTART_WEBKIT ? { ...devices['iPhone 13'], browserName:'webkit', baseURL, actionTimeout:8000 } : { baseURL, channel: process.env.E2E_CHANNEL || 'chrome', viewport: {width:390,height:844}, hasTouch:true, isMobile:true, actionTimeout:8000 },
  webServer: {
    command: 'npm run dev -- --host 127.0.0.1 --strictPort --port ' + port,
    env: { SOCKET_PROXY_TARGET: 'http://127.0.0.1:' + Number(process.env.RESTART_API_PORT || 3196) },
    url: baseURL
  },
});
