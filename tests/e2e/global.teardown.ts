import { spawnSync } from 'node:child_process';

/** Runs after every test run, failed or not, so the test stack never stays behind. */
export default async function (): Promise<void> {
  const result = spawnSync('docker', ['compose', 'down', '-v', '--remove-orphans'], {
    encoding: 'utf8',
    env: {
      ...process.env,
      COMPOSE_PROJECT_NAME: 'pmai-e2e',
      PORT: process.env.PMAI_PORT ?? '8190',
      PMAI_PROJECTS: process.env.PMAI_PROJECTS ?? '.e2e-projects',
    },
  });
  if (result.status !== 0) throw new Error(`docker compose down failed:\n${result.stderr}`);
}
