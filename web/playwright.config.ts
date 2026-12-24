import { defineConfig, devices } from '@playwright/test'
import { E2E_STORAGE_STATE, resolveE2ETarget } from './e2e-target.mjs'

/**
 * Runs against the production Hono server serving built web assets, so tests cover
 * both the SPA and API without needing a separate manually-started backend.
 * BASE_URL requires a disposable loopback instance and E2E_ALLOW_SYNTHETIC_DATA=1.
 * The sign-in project creates the account on a fresh instance, or signs in with
 * E2E_USERNAME and E2E_PASSWORD (defaults in e2e-target.mjs).
 */
const target = resolveE2ETarget(process.env)

export default defineConfig({
  testDir: './e2e',
  timeout: 30_000,
  retries: 0,
  workers: 1,
  use: {
    baseURL: target.baseURL,
    trace: 'retain-on-failure',
  },
  projects: [
    {
      name: 'sign-in',
      testMatch: /auth\.setup\.ts/,
    },
    {
      name: 'chromium',
      use: { ...devices['Desktop Chrome'], storageState: E2E_STORAGE_STATE },
      dependencies: ['sign-in'],
      testIgnore: /(auth|account)\.spec\.ts/,
    },
    {
      name: 'signed-out',
      use: { ...devices['Desktop Chrome'] },
      dependencies: ['sign-in'],
      testMatch: /auth\.spec\.ts/,
    },
    {
      name: 'account',
      use: { ...devices['Desktop Chrome'], storageState: E2E_STORAGE_STATE },
      dependencies: ['chromium', 'signed-out'],
      testMatch: /account\.spec\.ts/,
    },
  ],
  // Start the production server with isolated local test data.
  webServer: target.startServer ? {
    command: [
      'rm -rf .playwright-data && mkdir -p .playwright-data && npm run build && npm --prefix ../server run build',
      'AUTH_FILE=$PWD/.playwright-data/auth.json DATA_FILE=$PWD/.playwright-data/database.yaml DATA_POINTS_FILE=$PWD/.playwright-data/datapoints.csv LOGS_DIR=$PWD/.playwright-data/logs WEB_DIST=$PWD/dist HOST=127.0.0.1 PORT=4173 npm --prefix ../server run start',
    ].join(' && '),
    port: 4173,
    reuseExistingServer: false,
    timeout: 120_000,
  } : undefined,
})
