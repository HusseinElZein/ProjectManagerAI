import { defineConfig } from '@playwright/test';

/**
 * The end-to-end suite runs against the Dockerized app in its own Compose
 * project (pmai-e2e) on port 8190, so it never touches a running instance of
 * the app. Playwright starts the stack, waits for the health endpoint, and a
 * global teardown removes it again after every run, passed or failed.
 */
const projectsDir = process.env.PMAI_PROJECTS ?? '.e2e-projects';
const port = process.env.PMAI_PORT ?? '8190';
const baseURL = process.env.PMAI_URL ?? `http://127.0.0.1:${port}`;
const composeEnv = { ...process.env, COMPOSE_PROJECT_NAME: 'pmai-e2e', PORT: port, PMAI_PROJECTS: projectsDir };

export default defineConfig({
  testDir: './tests/e2e',
  fullyParallel: false,
  workers: 1,
  timeout: 45_000,
  expect: { timeout: 8_000 },
  retries: 0,
  reporter: [['list']],
  use: {
    baseURL,
    viewport: { width: 1440, height: 900 },
    trace: 'retain-on-failure',
  },
  webServer: {
    // Start from a clean slate: a previous run's prefs volume would look like remembered projects.
    command: 'docker compose down -v --remove-orphans && docker compose up -d --build --wait',
    env: composeEnv,
    url: `${baseURL}/api/health`,
    stdout: 'pipe',
    stderr: 'pipe',
    timeout: 600_000,
    // Never reuse: an app already listening may not be the container under test.
    reuseExistingServer: false,
  },
  globalTeardown: './tests/e2e/global.teardown.ts',
  projects: [
    { name: 'setup', testMatch: /global\.setup\.ts/ },
    { name: 'e2e', dependencies: ['setup'], testIgnore: /global\.(setup|teardown)\.ts/ },
  ],
  metadata: { projectsDir },
});
