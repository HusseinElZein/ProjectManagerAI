import { expect, test, type Page } from '@playwright/test';
import fs from 'node:fs/promises';
import path from 'node:path';

/**
 * Drives the Dockerized app the way a person does. The linked folder is
 * `.e2e-projects/sample` on the host and `/projects/sample` inside the container;
 * tests read the files on disk to prove the files are what the UI writes.
 */
const hostDir = path.resolve('.e2e-projects', 'sample');
const containerPath = '/projects/sample';
const projectDir = path.join(hostDir, 'ProjectManagerAi');
const file = (name: string) => path.join(projectDir, name);

async function readJson(name: string): Promise<Record<string, any>> {
  return JSON.parse(await fs.readFile(file(name), 'utf8')) as Record<string, any>;
}

test.describe.configure({ mode: 'serial' });

test('linking a folder opens it and the folder is remembered after a reload', async ({ page }) => {
  await page.goto('/');
  await expect(page.getByRole('heading', { name: 'Link a folder to get started' })).toBeVisible();

  await page.getByRole('button', { name: 'Projects', exact: true }).click();
  const dialog = page.getByRole('dialog', { name: 'Projects' });
  await expect(dialog).toBeVisible();
  // Dialogs are centered once their opening animation has settled.
  const viewport = page.viewportSize()!;
  await expect
    .poll(async () => {
      const box = (await dialog.boundingBox())!;
      return Math.max(Math.abs(box.x + box.width / 2 - viewport.width / 2), Math.abs(box.y + box.height / 2 - viewport.height / 2));
    })
    .toBeLessThan(8);

  // Link through the folder picker instead of typing: browse from the roots down to the project.
  await dialog.getByRole('button', { name: 'Browse…' }).click();
  const picker = page.getByRole('dialog', { name: 'Choose a folder' });
  await expect(picker).toBeVisible();
  await picker.getByRole('button', { name: 'All drives / starting points' }).click();
  await picker.getByRole('button', { name: '/', exact: true }).click();
  await picker.getByRole('button', { name: 'projects' }).click();
  await picker.getByRole('button', { name: 'sample' }).click();
  await expect(picker.locator('code')).toHaveText('/projects/sample');
  await picker.getByRole('button', { name: 'Use this folder' }).click();
  await expect(dialog.getByRole('textbox', { name: 'Link a folder' })).toHaveValue(containerPath);
  await dialog.getByRole('button', { name: 'Link', exact: true }).click();

  await expect(page).toHaveURL(/\/p\/sample\/overview$/);
  await expect(page.getByRole('heading', { name: 'Overview', level: 1 })).toBeVisible();
  await expect(page.getByRole('button', { name: 'sample' })).toBeVisible();
  await expect(page.getByRole('status').filter({ hasText: 'Live' })).toBeVisible();
  await expect(page.getByText('has errors')).toHaveCount(0);

  // Linking only reads: the project folder still holds exactly the six project files.
  expect((await fs.readdir(projectDir)).sort()).toEqual(['AI_ARCHITECTURE_MAP.md', 'KANBAN.json', 'QA_BOARD.json', 'QA_RUNS.json', 'TECHNICAL_REPORT.md', 'TEST_CASES.json']);

  await page.reload();
  await expect(page).toHaveURL(/\/p\/sample\/overview$/);
  await expect(page.getByRole('button', { name: 'sample' })).toBeVisible();
});

// Every test after the first gets a fresh page, so they open the project by URL.
test('a task created on the board is written to KANBAN.json', async ({ page }) => {
  await page.goto('/#/p/sample/kanban');
  await expect(page.getByRole('button', { name: 'New task' })).toBeEnabled();

  await page.getByRole('button', { name: 'New task' }).click();
  const editor = page.getByRole('dialog', { name: /New item/ });
  await expect(editor).toBeVisible();
  await editor.getByLabel(/^ID/).fill('TASK-E2E');
  await editor.getByLabel(/^Title/).fill('Written by the end-to-end test');
  await editor.getByRole('button', { name: 'Create', exact: true }).click();
  await expect(editor).toBeHidden();

  await expect(page.getByRole('button', { name: 'TASK-E2E: Written by the end-to-end test' })).toBeVisible();
  const kanban = await readJson('KANBAN.json');
  expect(kanban.items.find((item: any) => item.id === 'TASK-E2E')?.title).toBe('Written by the end-to-end test');
});

test('a dialog stays open on backdrop clicks and shows each toast only once', async ({ page }) => {
  await page.goto('/#/p/sample/kanban');
  await page.getByRole('button', { name: 'New task' }).click();
  const editor = page.getByRole('dialog', { name: /New item/ });
  await expect(editor).toBeVisible();

  await page.mouse.click(10, 450);
  await expect(editor).toBeVisible();

  await editor.getByLabel(/^ID/).fill('TASK-TOAST');
  await editor.getByLabel(/^Title/).fill('Toast placement test');
  await editor.getByRole('button', { name: 'Create', exact: true }).click();
  const toast = page.getByRole('status').filter({ hasText: 'TASK-TOAST created' });
  await expect(toast).toBeVisible();

  await page.getByRole('button', { name: 'New task' }).click();
  const nextEditor = page.getByRole('dialog', { name: /New item/ });
  await expect(nextEditor.getByRole('status').filter({ hasText: 'TASK-TOAST created' })).toBeVisible();
  await expect(toast).toHaveCount(1);
  await nextEditor.getByRole('button', { name: 'Close dialog' }).click();

  await page.getByRole('button', { name: 'TASK-TOAST: Toast placement test' }).click();
  const view = page.getByRole('dialog', { name: 'TASK-TOAST · Toast placement test' });
  await view.getByRole('button', { name: 'Delete' }).click();
  const confirm = page.getByRole('dialog', { name: 'Delete TASK-TOAST?' });
  await confirm.getByRole('button', { name: 'Delete', exact: true }).click();
  await expect(view).toBeHidden();
  await expect(page.getByRole('button', { name: 'TASK-TOAST: Toast placement test' })).toHaveCount(0);
});

test('editing a task changes the file', async ({ page }) => {
  await page.goto('/#/p/sample/kanban');
  await page.getByRole('button', { name: 'Edit TASK-E2E' }).click({ force: true });
  const editor = page.getByRole('dialog', { name: 'Edit TASK-E2E' });
  await editor.getByLabel(/^Title/).fill('Renamed by the test');
  await editor.getByRole('button', { name: 'Save', exact: true }).click();
  await expect(editor).toBeHidden();
  await expect(page.getByRole('button', { name: 'TASK-E2E: Renamed by the test' })).toBeVisible();
  const kanban = await readJson('KANBAN.json');
  expect(kanban.items.find((item: any) => item.id === 'TASK-E2E')?.title).toBe('Renamed by the test');
});

test('a task opens as a read-only view first and can be deleted from it', async ({ page }) => {
  await page.goto('/#/p/sample/kanban');

  // Card click opens the view, not the form.
  await page.getByRole('button', { name: 'TASK-4: Fix stale cart after a failed authorization' }).click();
  const view = page.getByRole('dialog', { name: 'TASK-4 · Fix stale cart after a failed authorization' });
  await expect(view).toBeVisible();
  await expect(view.getByRole('button', { name: 'Edit' })).toBeVisible();
  await expect(view.locator('form')).toHaveCount(0);
  // The header "x" is the only way to close a view; there is no second Close button.
  await expect(view.getByRole('button', { name: 'Close', exact: true })).toHaveCount(0);
  await view.getByRole('button', { name: 'Close dialog' }).click();
  await expect(view).toBeHidden();

  // Create a short-lived item and delete it again from its view.
  await page.getByRole('button', { name: 'New task' }).click();
  const editor = page.getByRole('dialog', { name: /New item/ });
  await editor.getByLabel(/^ID/).fill('TASK-DEL');
  await editor.getByLabel(/^Title/).fill('Short-lived task');
  await editor.getByRole('button', { name: 'Create', exact: true }).click();
  await expect(editor).toBeHidden();
  await page.getByRole('button', { name: 'TASK-DEL: Short-lived task' }).click();
  const taskView = page.getByRole('dialog', { name: 'TASK-DEL · Short-lived task' });
  await expect(taskView).toBeVisible();
  await taskView.getByRole('button', { name: 'Delete' }).click();
  const confirm = page.getByRole('dialog', { name: 'Delete TASK-DEL?' });
  await expect(confirm).toBeVisible();
  await confirm.getByRole('button', { name: 'Delete', exact: true }).click();
  await expect(taskView).toBeHidden();
  await expect(page.getByRole('button', { name: 'TASK-DEL: Short-lived task' })).toHaveCount(0);
  const kanban = await readJson('KANBAN.json');
  expect(kanban.items.some((item: any) => item.id === 'TASK-DEL')).toBe(false);

  // The deletion offers Undo for about 4 seconds, then the offer disappears.
  const undo = page.getByRole('button', { name: 'Undo deletion' });
  await expect(undo).toBeVisible();
  await expect(undo).toBeHidden({ timeout: 6_000 });
});

test('Undo deletion puts the item back in the same place', async ({ page }) => {
  await page.goto('/#/p/sample/kanban');
  const before = (await readJson('KANBAN.json')).items.map((item: any) => item.id);
  const target = before[1] as string;
  await page.getByRole('button', { name: new RegExp(`^${target}:`) }).click();
  const view = page.getByRole('dialog', { name: new RegExp(`^${target} ·`) });
  await view.getByRole('button', { name: 'Delete' }).click();
  const confirm = page.getByRole('dialog', { name: `Delete ${target}?` });
  const removeRefs = confirm.getByRole('checkbox');
  if (await removeRefs.count()) await removeRefs.check();
  await confirm.getByRole('button', { name: 'Delete', exact: true }).click();
  await expect(view).toBeHidden();
  await expect(async () => expect((await readJson('KANBAN.json')).items.map((item: any) => item.id)).not.toContain(target)).toPass({ timeout: 10_000 });

  await page.getByRole('button', { name: 'Undo deletion' }).click();
  await expect(async () => expect((await readJson('KANBAN.json')).items.map((item: any) => item.id)).toEqual(before)).toPass({ timeout: 20_000 });
});

test('a test case opens only as an overlay, with no side panel next to the list', async ({ page }) => {
  await page.goto('/#/p/sample/cases');
  await page.getByRole('row', { name: /TC-1/ }).click();
  const view = page.getByRole('dialog', { name: /^TC-1 ·/ });
  await expect(view).toBeVisible();
  await expect(page.getByLabel('Details')).toHaveCount(0);
  await view.getByRole('button', { name: 'Close dialog' }).click();
  await expect(view).toBeHidden();
  await expect(page.getByLabel('Details')).toHaveCount(0);
});

test('the overview groups each card independently of the board view', async ({ page }) => {
  const viewBefore = (await readJson('KANBAN.json')).view;
  await page.goto('/#/p/sample/overview');
  const card = page.getByRole('region', { name: 'Tasks summary' });
  const select = card.getByLabel('Group Tasks by');
  const options = await select.locator('option').allTextContents();
  expect(options.length).toBeGreaterThan(2);
  const before = await card.innerText();
  await select.selectOption({ index: 2 });
  await expect(card).not.toHaveText(before);
  const after = await card.innerText();
  const chosen = await select.inputValue();

  // The board file is untouched and the choice survives a reload.
  expect((await readJson('KANBAN.json')).view).toEqual(viewBefore);
  await page.reload();
  await expect(page.getByRole('region', { name: 'Tasks summary' }).getByLabel('Group Tasks by')).toHaveValue(chosen);
  await expect(page.getByRole('region', { name: 'Tasks summary' })).toContainText(after.split('\n').find((line) => line.startsWith('Urgent')) ?? 'Urgent');
});

test('a change made outside the app appears without a reload', async ({ page }) => {
  await page.goto('/#/p/sample/kanban');
  await expect(page.getByRole('button', { name: 'TASK-E2E: Renamed by the test' })).toBeVisible();

  const kanban = await readJson('KANBAN.json');
  kanban.items.find((item: any) => item.id === 'TASK-E2E').title = 'Changed on disk behind the app';
  await fs.writeFile(file('KANBAN.json'), `${JSON.stringify(kanban, null, 2)}\n`);

  await expect(page.getByRole('button', { name: 'TASK-E2E: Changed on disk behind the app' })).toBeVisible({ timeout: 20_000 });
});

test('a file that becomes invalid is reported, keeps the last valid view and recovers', async ({ page }) => {
  await page.goto('/#/p/sample/kanban');
  const card = page.getByRole('button', { name: 'TASK-E2E: Changed on disk behind the app' });
  await expect(card).toBeVisible();

  const valid = await fs.readFile(file('KANBAN.json'), 'utf8');
  await fs.writeFile(file('KANBAN.json'), '{ "version": 1, "items": "not a list" }');
  const banner = page.getByRole('alert').filter({ hasText: 'KANBAN.json is not in the project file format' });
  await expect(banner).toBeVisible({ timeout: 20_000 });
  // The last valid version stays on screen while the file is broken.
  await expect(card).toBeVisible();
  await expect(page.getByRole('button', { name: 'New task' })).toBeDisabled();

  await fs.writeFile(file('KANBAN.json'), valid);
  await expect(banner).toBeHidden({ timeout: 20_000 });
  await expect(page.getByRole('button', { name: 'New task' })).toBeEnabled();
});

test('archiving removes a task into archive.md, shows it in Archives, and Undo brings it back', async ({ page }) => {
  await page.goto('/#/p/sample/kanban');
  const card = page.getByRole('button', { name: 'TASK-E2E: Changed on disk behind the app' });
  await expect(card).toBeVisible();

  await page.getByRole('button', { name: 'Archive TASK-E2E' }).click();
  await expect(card).toHaveCount(0);
  const undo = page.getByRole('button', { name: 'Undo', exact: true });
  await expect(undo).toBeVisible();

  // The same file is rendered by the Archives tab; this proves it was written before anything reads it from the host.
  await page.getByRole('link', { name: 'Archives' }).click();
  await expect(page.getByRole('heading', { name: 'TASK-E2E — Changed on disk behind the app' })).toBeVisible();

  await page.getByRole('link', { name: 'Kanban' }).click();
  await undo.click();
  await expect(card).toBeVisible({ timeout: 20_000 });

  // The freshly created archive file is gone again and the task is back in KANBAN.json.
  // Polled because a Docker Desktop bind mount can lag a moment behind the container's writes.
  await expect(async () => {
    await expect(fs.access(file('archive.md'))).rejects.toThrow();
    expect((await readJson('KANBAN.json')).items.some((item: any) => item.id === 'TASK-E2E')).toBe(true);
  }).toPass({ timeout: 20_000 });
});

test('the Markdown editor saves the source and renders it in read mode', async ({ page }) => {
  await page.goto('/#/p/sample/report');
  await expect(page.getByRole('button', { name: 'Edit', exact: true })).toBeEnabled();

  await page.getByRole('button', { name: 'Edit', exact: true }).click();
  const source = page.getByLabel('TECHNICAL_REPORT Markdown source');
  const marker = `## Added by the test ${Date.now()}`;
  await source.fill(`${(await source.inputValue()).trimEnd()}\n\n${marker}\n`);
  await page.getByRole('button', { name: 'Save', exact: true }).click();
  await expect(page.getByText('All changes saved')).toBeVisible();
  expect(await fs.readFile(file('TECHNICAL_REPORT.md'), 'utf8')).toContain(marker);

  await page.getByRole('button', { name: 'Read', exact: true }).click();
  await expect(page.getByRole('heading', { name: marker.replace('## ', '') })).toBeVisible();
});

test('the schema dialog opens and closes', async ({ page }) => {
  await page.goto('/#/p/sample/kanban');
  await page.getByRole('button', { name: 'Schema' }).click();
  const dialog = page.getByRole('dialog', { name: 'Fields and board settings' });
  await expect(dialog).toBeVisible();
  await expect(dialog.getByRole('tab', { name: 'Columns & lists' })).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(dialog).toBeHidden();
});

test('removing a project forgets the folder and leaves its files alone', async ({ page }) => {
  await page.goto('/');
  await page.getByRole('button', { name: 'Projects', exact: true }).click();
  const dialog = page.getByRole('dialog', { name: 'Projects' });
  await expect(dialog.getByText(containerPath)).toBeVisible();
  await dialog.getByRole('button', { name: 'Remove sample from the list' }).click();
  const confirm = page.getByRole('dialog', { name: 'Remove sample?' });
  await confirm.getByRole('button', { name: 'Remove', exact: true }).click();
  await expect(dialog.getByText('No projects linked yet.')).toBeVisible();
  await expect(page.getByRole('heading', { name: 'Link a folder to get started' })).toBeVisible();

  expect((await fs.readdir(projectDir)).sort()).toEqual(['AI_ARCHITECTURE_MAP.md', 'KANBAN.json', 'QA_BOARD.json', 'QA_RUNS.json', 'TECHNICAL_REPORT.md', 'TEST_CASES.json']);
  const kanban = await readJson('KANBAN.json');
  expect(kanban.items.some((item: any) => item.id === 'TASK-E2E')).toBe(true);
});

test('the folder picker survives a folder deleted behind it and navigates up', async ({ page }) => {
  const ghost = path.join(hostDir, 'ghost');
  await fs.mkdir(ghost, { recursive: true });
  await page.goto('/');
  await page.getByRole('button', { name: 'Projects', exact: true }).click();
  const dialog = page.getByRole('dialog', { name: 'Projects' });
  await dialog.getByRole('button', { name: 'Browse…' }).click();
  const picker = page.getByRole('dialog', { name: 'Choose a folder' });
  await expect(picker).toBeVisible();

  // An empty folder says so.
  await picker.getByRole('button', { name: 'All drives / starting points' }).click();
  await picker.getByRole('button', { name: '/', exact: true }).click();
  await picker.getByRole('button', { name: 'projects' }).click();
  await picker.getByRole('button', { name: 'sample' }).click();
  // The listing shows ghost; it vanishes on disk while the list is on screen.
  await expect(picker.getByRole('button', { name: 'ghost' })).toBeVisible();
  await fs.rm(ghost, { recursive: true, force: true });
  // Clicking the stale entry reports the problem instead of crashing…
  await picker.getByRole('button', { name: 'ghost' }).click();
  const alert = picker.getByRole('alert');
  await expect(alert).toContainText('No folder was found');
  await alert.getByRole('button', { name: 'Go up one level' }).click();
  // …and re-lists the parent, where ghost is gone and the real folders remain.
  await expect(picker.getByRole('button', { name: 'ProjectManagerAi' })).toBeVisible();
  await expect(picker.getByRole('button', { name: 'ghost' })).toHaveCount(0);

  // Up navigation lands on the parent, and Cancel closes without choosing.
  await picker.getByRole('button', { name: 'Up one level' }).click();
  await expect(picker.locator('code')).toHaveText('/projects');
  await picker.getByRole('button', { name: 'Cancel' }).click();
  await expect(picker).toBeHidden();
});

test('an unknown project in the URL falls back to the start screen', async ({ page }) => {
  await page.goto('/#/p/does-not-exist/kanban');
  await expect(page.getByRole('heading', { name: 'Link a folder to get started' })).toBeVisible();
  await expect(page).toHaveURL(/#\/p?\/?$/);
});
