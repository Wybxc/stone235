import { defineConfig } from '@playwright/test'
import { existsSync } from 'node:fs'
export default defineConfig({
  testDir: 'tests/browser',
  timeout: 90000,
  use: {
    channel: existsSync('/Applications/Google Chrome.app') ? 'chrome' : undefined,
    viewport: { width: 390, height: 844 },
    offline: !process.env.STONE_URL,
  },
})
