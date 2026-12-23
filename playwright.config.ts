import { defineConfig } from '@playwright/test'
import { existsSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
const baseURL = 'http://127.0.0.1:39791'
export default defineConfig({
  testDir: 'tests',
  testMatch: '*.spec.ts',
  timeout: 90000,
  workers: 1,
  reporter: 'list',
  projects: [
    { name: 'desktop', use: { viewport: { width: 1440, height: 1000 } } },
    { name: 'mobile', use: { viewport: { width: 360, height: 800 }, isMobile: true, hasTouch: true } },
  ],
  use: {
    baseURL,
    screenshot: 'only-on-failure',
    actionTimeout: 8000,
    launchOptions: {
      executablePath:
        process.env.CHROMIUM_PATH || (existsSync('/usr/bin/chromium') ? '/usr/bin/chromium' : undefined),
    },
  },
  webServer: {
    command: 'node scripts/run.mjs',
    env: {
      PORT: '39791',
      HOST: '127.0.0.1',
      DATA_DIR: join(tmpdir(), 'jl-geo-e2e-' + process.pid),
      ENABLE_DEMO: 'true',
      PUBLIC_ORIGIN: '',
      SECURE_COOKIE: 'false',
      ALLOW_DETECTION: 'false',
      ALLOW_GENERATION: 'false',
      ALLOW_RESEARCH: 'false',
    },
    url: baseURL + '/api/health',
    reuseExistingServer: false,
    timeout: 90000,
  },
})
