import { resolve } from 'node:path'
import { defineConfig, devices } from '@playwright/test'
import { fixedDate, household, storageState } from './visual/target.mjs'

const app = resolve(import.meta.dirname, process.env.VISUAL_APP ?? '..')
const output = resolve(import.meta.dirname, '.visual')
const data = output + '/data'
const port = 4350
const desktop = { ...devices['Desktop Chrome'], viewport: { width: 1366, height: 900 } }
const phone = { ...devices['Desktop Chrome'], viewport: { width: 390, height: 844 }, hasTouch: true }

export default defineConfig({
  testDir: './visual',
  fullyParallel: true,
  forbidOnly: true,
  retries: 1,
  outputDir: output + '/results',
  snapshotPathTemplate: output + '/baseline/{projectName}/{arg}{ext}',
  reporter: [['dot'], ['html', { open: 'never', outputFolder: output + '/report' }]],
  expect: { toHaveScreenshot: { threshold: 0.02 } },
  use: {
    baseURL: 'http://127.0.0.1:' + port,
    locale: 'en-US',
    timezoneId: 'UTC',
    contextOptions: { reducedMotion: 'reduce' },
  },
  projects: [
    { name: 'sign-in', testMatch: /sign-in\.setup\.ts/ },
    ...[{ size: 'desktop', use: desktop }, { size: 'phone', use: phone }].flatMap(({ size, use }) => ['light', 'dark'].map(theme => ({
      name: `${size}-${theme}`, use: { ...use, storageState }, metadata: { theme }, dependencies: ['sign-in'],
    }))),
  ],
  webServer: {
    command: [
      `rm -rf ${data} && mkdir -p ${data} && cp ${household}/* ${data}`,
      `npm --prefix ${app}/web run build && npm --prefix ${app}/server run build`,
      `exec node --import ./visual/fixed-date.mjs ${app}/server/dist/index.js`,
    ].join(' && '),
    env: {
      FIXED_DATE: fixedDate, TZ: 'UTC', HOST: '127.0.0.1', PORT: String(port), WEB_DIST: app + '/web/dist',
      AUTH_FILE: data + '/auth.json', DATA_FILE: data + '/database.yaml', DATA_POINTS_FILE: data + '/datapoints.csv', LOGS_DIR: data + '/logs',
    },
    port,
    reuseExistingServer: false,
    timeout: 120_000,
  },
})
