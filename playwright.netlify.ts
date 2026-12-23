import { defineConfig } from '@playwright/test'
import { existsSync } from 'node:fs'

export default defineConfig({
  testDir: 'tests',
  testMatch: [
    'netlify.e2e.ts',
    'cockpit.spec.ts',
    'commercial.spec.ts',
    'portfolio.spec.ts',
    'dispatch-plan.spec.ts',
    'showcase.spec.ts',
    'wordbank.spec.ts',
    'production.spec.ts',
    'delivery.spec.ts',
    'workflow.spec.ts',
    'client.spec.ts',
    'operations.spec.ts',
    'renewal.spec.ts',
  ],
  timeout: 130000,
  outputDir: 'netlify-results',
  workers: 1,
  reporter: 'list',
  projects: [
    { name: 'desktop', use: { viewport: { width: 1440, height: 1000 } } },
    { name: 'mobile', use: { viewport: { width: 360, height: 800 }, isMobile: true, hasTouch: true } },
  ],
  use: {
    baseURL: 'http://127.0.0.1:37962',
    actionTimeout: 15000,
    screenshot: 'only-on-failure',
    launchOptions: {
      executablePath:
        process.env.CHROMIUM_PATH || (existsSync('/usr/bin/chromium') ? '/usr/bin/chromium' : undefined),
    },
  },
  expect: { timeout: 16000 },
  webServer: {
    command: 'node scripts/serve-netlify.mjs',
    url: 'http://127.0.0.1:37962/',
    timeout: 35000,
    reuseExistingServer: false,
  },
})
