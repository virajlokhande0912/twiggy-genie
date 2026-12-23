import { defineConfig, devices } from '@playwright/test'
const origin = `http://127.0.0.1:${process.env.TWIGGY_TEST_PORT ?? '4183'}`
export default defineConfig({
  testDir: './tests', testMatch: 'browser.spec.ts', use: { baseURL: origin },
  projects: [
    { name: 'desktop', use: { ...devices['Desktop Chrome'] } },
    { name: 'mobile', use: { ...devices['Pixel 7'] } },
  ],
  webServer: {
    command: process.env.TWIGGY_LIVE_E2E === '1'
      ? 'node --env-file=.env --import tsx tests/browser-server.ts'
      : 'npx tsx tests/browser-server.ts',
    url: `${origin}/health`, timeout: 60000,
  },
})
