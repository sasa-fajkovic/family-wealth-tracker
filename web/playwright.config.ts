import { defineConfig, devices } from '@playwright/test'
import { E2E_CREDENTIALS, E2E_STORAGE_STATE, resolveE2ETarget } from './e2e-target.mjs'

/**
 * Runs against the production Hono server serving built web assets, so tests cover
 * both the SPA and API without needing a separate manually-started backend.
 * BASE_URL requires a disposable loopback instance and E2E_ALLOW_SYNTHETIC_DATA=1.
 * Its sign-in defaults to E2E_CREDENTIALS; override with E2E_USERNAME and E2E_PASSWORD.
 */
const target = resolveE2ETarget(process.env)

export default defineConfig({
  testDir: './e2e',
  timeout: 30_000,
  retries: 0,
  workers: 1,
  use: {
    baseURL: target.baseURL,
    trace: 'on-first-retry',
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
      testIgnore: /auth\.spec\.ts/,
    },
    {
      name: 'signed-out',
      use: { ...devices['Desktop Chrome'] },
      testMatch: /auth\.spec\.ts/,
    },
  ],
  // Start the production server with isolated local test data.
  webServer: target.startServer ? {
    command: [
      'rm -rf .playwright-data && mkdir -p .playwright-data && npm run build && npm --prefix ../server run build',
      `printf '%s\\n%s\\n' '${E2E_CREDENTIALS.username}' '${E2E_CREDENTIALS.password}' | AUTH_FILE=$PWD/.playwright-data/auth.json node ../server/dist/cli/setPassword.js`,
      'AUTH_FILE=$PWD/.playwright-data/auth.json DATA_FILE=$PWD/.playwright-data/database.yaml DATA_POINTS_FILE=$PWD/.playwright-data/datapoints.csv LOGS_DIR=$PWD/.playwright-data/logs WEB_DIST=$PWD/dist HOST=127.0.0.1 PORT=4173 npm --prefix ../server run start',
    ].join(' && '),
    port: 4173,
    reuseExistingServer: false,
    timeout: 120_000,
  } : undefined,
})
