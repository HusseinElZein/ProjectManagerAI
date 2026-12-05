import { test as setup } from '@playwright/test';
import fs from 'node:fs/promises';
import path from 'node:path';

/** Each run gets an empty folder of projects with one fresh copy of the sample project inside its ProjectManagerAi folder. */
setup('prepare project folders', async ({}, testInfo) => {
  const dir = testInfo.config.metadata.projectsDir as string;
  await fs.rm(dir, { recursive: true, force: true });
  await fs.mkdir(path.join(dir, 'sample', 'ProjectManagerAi'), { recursive: true });
  for (const file of await fs.readdir('examples/demo-project')) {
    await fs.copyFile(path.join('examples/demo-project', file), path.join(dir, 'sample', 'ProjectManagerAi', file));
  }
  // The compose file is told about this folder through PMAI_PROJECTS in the Playwright config.
});
