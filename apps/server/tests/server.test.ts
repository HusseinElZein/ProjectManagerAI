import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import type { FastifyInstance } from 'fastify';
import { WebSocket } from 'ws';
import { buildApp } from '../src/app.js';
import { attachWebSocket } from '../src/ws.js';
import { loadConfig, type Config } from '../src/config.js';
import type { ProjectHub, HubEvent, ProjectSnapshot } from '../src/store.js';

const EMPTY = JSON.stringify({ enums: {}, fields: {}, items: [], view: {} });

let root: string;
let alpha: string;
let beta: string;
let app: FastifyInstance;
let hub: ProjectHub;

async function makeFolder(name: string): Promise<string> {
  const dir = path.join(root, name);
  await fs.mkdir(dir, { recursive: true });
  for (const entry of await fs.readdir(dir)) await fs.rm(path.join(dir, entry), { recursive: true, force: true });
  // The folder itself is kept, so OS-level watches stay valid between tests.
  await fs.mkdir(path.join(dir, 'docs'), { recursive: true });
  await fs.mkdir(path.join(dir, '.git'), { recursive: true });
  await fs.mkdir(path.join(dir, 'node_modules', 'dep'), { recursive: true });
  return dir;
}

async function call(method: 'GET' | 'POST' | 'PUT' | 'DELETE', url: string, payload?: unknown, headers: Record<string, string> = {}) {
  const response = await app.inject({ method, url, headers, payload: payload === undefined ? undefined : JSON.parse(JSON.stringify(payload)) });
  return { status: response.statusCode, body: response.json() as Record<string, any> };
}

const snapshot = async (project = 'alpha') => (await call('GET', `/api/project?project=${project}`)).body.snapshot as ProjectSnapshot;

async function waitFor<T>(probe: () => Promise<T | undefined | false>, timeoutMs = 8000): Promise<T> {
  const deadline = Date.now() + timeoutMs;
  for (;;) {
    const value = await probe();
    if (value) return value;
    if (Date.now() > deadline) throw new Error('Timed out waiting for condition');
    await new Promise((resolve) => setTimeout(resolve, 40));
  }
}

function config(prefsFile: string): Config {
  return { host: '127.0.0.1', port: 0, prefsFile, staticDir: null, allowedHosts: ['pm.local'], maxFileBytes: 64 * 1024, maxBodyBytes: 64 * 1024, debounceMs: 30, watchPollMs: 0 };
}

describe('configuration', () => {
  it('polls for missed file-change events by default and allows polling to be disabled', () => {
    expect(loadConfig({}).watchPollMs).toBe(1000);
    expect(loadConfig({ WATCH_POLL_MS: '0' }).watchPollMs).toBe(0);
  });
});

beforeAll(async () => {
  root = await fs.mkdtemp(path.join(os.tmpdir(), 'pmai-'));
  await fs.writeFile(path.join(root, 'secret.txt'), 'secret');
  const built = await buildApp({ config: config(path.join(root, 'data', 'prefs.json')), logger: false });
  app = built.app;
  hub = built.hub;
});

afterAll(async () => {
  await app.close();
  await new Promise((resolve) => setTimeout(resolve, 300));
  await fs.rm(root, { recursive: true, force: true, maxRetries: 10, retryDelay: 100 }).catch(() => undefined);
});

beforeEach(async () => {
  for (const linked of hub.list()) await hub.unlink(linked.id);
  alpha = await makeFolder('alpha');
  beta = await makeFolder('beta');
  await hub.link(alpha);
  await hub.link(beta);
});

describe('linked folders', () => {
  it('lists only the folders that were linked', async () => {
    const { body } = await call('GET', '/api/projects');
    expect(body.projects.map((project: { id: string }) => project.id).sort()).toEqual(['alpha', 'beta']);
    expect(body.projects[0]).toMatchObject({ name: expect.any(String), path: expect.any(String) });
  });

  it('links a folder and finds its document files, also below the root', async () => {
    const gamma = path.join(root, 'gamma');
    await fs.mkdir(path.join(gamma, 'docs', 'deep', 'deeper'), { recursive: true });
    await fs.mkdir(path.join(gamma, 'node_modules', 'dep'), { recursive: true });
    await fs.writeFile(path.join(gamma, 'docs', 'KANBAN.json'), EMPTY);
    await fs.writeFile(path.join(gamma, 'docs', 'deep', 'deeper', 'TECHNICAL_REPORT.md'), '# Report');
    await fs.writeFile(path.join(gamma, 'node_modules', 'dep', 'QA_BOARD.json'), '{}');
    const linked = await call('POST', '/api/projects', { path: gamma });
    expect(linked.status).toBe(201);
    expect(linked.body.id).toBe('gamma');
    expect(linked.body.snapshot.files.KANBAN).toMatchObject({ file: 'docs/KANBAN.json', status: 'ok' });
    expect(linked.body.snapshot.files.TECHNICAL_REPORT).toMatchObject({ file: 'docs/deep/deeper/TECHNICAL_REPORT.md', content: '# Report' });
    expect(linked.body.snapshot.files.QA_BOARD.status).toBe('missing');
    const stored = JSON.parse(await fs.readFile(path.join(root, 'data', 'prefs.json'), 'utf8'));
    expect(stored.projects.gamma.path).toBe(gamma);
    expect(stored.projects.gamma.files.KANBAN).toBe('docs/KANBAN.json');
  });

  it('finds files inside a ProjectManagerAi folder like any other, and the layout stays the user’s choice', async () => {
    // The setup prompt asks an AI to put the files in a ProjectManagerAi folder,
    // but the app does not care where they are: any subfolder works, and so does the root.
    const delta = path.join(root, 'delta');
    const nested = path.join(delta, 'ProjectManagerAi');
    await fs.mkdir(nested, { recursive: true });
    await fs.writeFile(path.join(nested, 'KANBAN.json'), EMPTY);
    const linked = await call('POST', '/api/projects', { path: delta });
    expect(linked.status).toBe(201);
    expect(linked.body.snapshot.files.KANBAN).toMatchObject({ file: 'ProjectManagerAi/KANBAN.json', status: 'ok', canonical: true });

    // A file created from the app lands at the folder root; "Use an existing file…" can choose any other location.
    const created = await call('POST', '/api/project/init?project=delta', { kind: 'QA_RUNS', confirm: true });
    expect(created.status).toBe(200);
    expect(created.body.snapshot.files.QA_RUNS).toMatchObject({ file: 'QA_RUNS.json', status: 'ok' });
    expect(JSON.parse(await fs.readFile(path.join(delta, 'QA_RUNS.json'), 'utf8')).items).toEqual([]);
  });

  it('links a relative path and gives same-named folders distinct ids', async () => {
    await makeFolder('svc');
    await fs.mkdir(path.join(root, 'other', 'svc'), { recursive: true });
    process.chdir(root);
    const first = await call('POST', '/api/projects', { path: 'svc' });
    const second = await call('POST', '/api/projects', { path: path.join('other', 'svc') });
    expect(first.body.id).toBe('svc');
    expect(second.body.id).toBe('svc-2');
    const again = await call('POST', '/api/projects', { path: path.join(root, 'svc') });
    expect(again.status).toBe(409);
    expect(again.body.error.code).toBe('ALREADY_LINKED');
  });

  it('refuses paths that are not folders', async () => {
    expect((await call('POST', '/api/projects', { path: path.join(root, 'does-not-exist') })).status).toBe(404);
    expect((await call('POST', '/api/projects', { path: path.join(root, 'secret.txt') })).status).toBe(400);
    expect((await call('POST', '/api/projects', {})).status).toBe(400);
    expect((await call('POST', '/api/projects', { path: '   ' })).status).toBe(400);
  });

  it('forgets a folder without touching its files', async () => {
    await fs.writeFile(path.join(beta, 'KANBAN.json'), EMPTY);
    const removed = await call('DELETE', '/api/projects?id=beta');
    expect(removed.body.projects.map((project: { id: string }) => project.id)).toEqual(['alpha']);
    expect((await call('GET', '/api/project?project=beta')).status).toBe(404);
    expect(await fs.readFile(path.join(beta, 'KANBAN.json'), 'utf8')).toBe(EMPTY);
    expect((await call('DELETE', '/api/projects?id=beta')).status).toBe(404);
  });

  it('rejects unknown projects and never leaks data between projects', async () => {
    expect((await call('GET', '/api/project?project=nope')).status).toBe(404);
    expect((await call('GET', '/api/project?project=..%2F..%2F')).status).toBe(404);
    await call('POST', '/api/project/init?project=alpha', { kind: 'KANBAN', confirm: true });
    await call('POST', '/api/project/ops?project=alpha', { kind: 'KANBAN', operations: [{ op: 'createItem', item: { id: 'TASK-1', title: 'Only in alpha' } }] });
    expect((await snapshot('alpha')).files.KANBAN.document?.items.map((item) => item.title)).toEqual(['Only in alpha']);
    expect((await snapshot('beta')).files.KANBAN.status).toBe('missing');
    await expect(fs.access(path.join(beta, 'KANBAN.json'))).rejects.toThrow();
  });

  it('lists directories for the folder picker, without exposing files', async () => {
    await fs.mkdir(path.join(alpha, 'sub', 'deeper'), { recursive: true });
    await fs.writeFile(path.join(alpha, 'sub', 'KANBAN.json'), EMPTY);
    await fs.writeFile(path.join(alpha, 'notes.txt'), 'secret');

    // Without a path the listing starts in the user's home folder; ?roots=1 lists the drives.
    const start = await call('GET', '/api/fs');
    expect(start.status).toBe(200);
    expect(start.body.path.replace(/\\/g, '/').toLowerCase()).toBe((await fs.realpath(os.homedir())).replace(/\\/g, '/').toLowerCase());

    const roots = await call('GET', '/api/fs?roots=1');
    expect(roots.status).toBe(200);
    expect(roots.body.path).toBeNull();
    expect(roots.body.entries.length).toBeGreaterThan(0);

    const listed = await call('GET', `/api/fs?path=${encodeURIComponent(alpha)}`);
    expect(listed.status).toBe(200);
    expect(listed.body.path.replace(/\\/g, '/')).toBe(alpha.replace(/\\/g, '/'));
    expect(listed.body.parent).toBeTruthy();
    const names = listed.body.entries.map((entry: { name: string }) => entry.name);
    expect(names).toContain('sub');
    expect(names).not.toContain('notes.txt');

    const deeper = await call('GET', `/api/fs?path=${encodeURIComponent(path.join(alpha, 'sub'))}`);
    expect(deeper.body.entries.map((entry: { name: string }) => entry.name)).toEqual(['deeper']);

    expect((await call('GET', `/api/fs?path=${encodeURIComponent(path.join(alpha, 'notes.txt'))}`)).status).toBe(400);
    expect((await call('GET', '/api/fs?path=%2Fdefinitely%2Fmissing')).status).toBe(404);
  });

  it('handles traversal, encoded paths, spaces and huge folders when browsing', async () => {
    // Traversal is resolved to the real folder, not treated as an escape.
    const viaParent = await call('GET', `/api/fs?path=${encodeURIComponent(path.join(alpha, 'sub', '..', '.'))}`);
    expect(viaParent.status).toBe(200);
    expect(viaParent.body.path.replace(/\\/g, '/')).toBe(alpha.replace(/\\/g, '/'));

    // Folder names with spaces and dots round-trip.
    const spaced = path.join(alpha, 'with space & dots...');
    await fs.mkdir(spaced, { recursive: true });
    const listed = await call('GET', `/api/fs?path=${encodeURIComponent(alpha)}`);
    expect(listed.body.entries.map((entry: { name: string }) => entry.name)).toContain('with space & dots...');
    const inside = await call('GET', `/api/fs?path=${encodeURIComponent(spaced)}`);
    expect(inside.status).toBe(200);
    expect(inside.body.entries).toEqual([]);

    // The entry cap protects the browser from a giant folder.
    const huge = path.join(root, 'huge');
    await fs.mkdir(huge, { recursive: true });
    const total = 2100;
    for (let batch = 0; batch < total; batch += 200) {
      await Promise.all(
        Array.from({ length: Math.min(200, total - batch) }, (_, index) =>
          fs.mkdir(path.join(huge, `d${String(batch + index).padStart(5, '0')}`), { recursive: true }),
        ),
      );
    }
    const capped = await call('GET', `/api/fs?path=${encodeURIComponent(huge)}`);
    expect(capped.body.entries).toHaveLength(2000);

    // A symlinked folder is listed and resolves to its target (skipped on Windows, where it needs admin rights).
    if (process.platform !== 'win32') {
      await fs.symlink(path.join(alpha, 'sub'), path.join(alpha, 'linked'), 'dir');
      const withLink = await call('GET', `/api/fs?path=${encodeURIComponent(alpha)}`);
      expect(withLink.body.entries.map((entry: { name: string }) => entry.name)).toContain('linked');
    }

    // Blank and repeated separators do not confuse the endpoint.
    expect((await call('GET', '/api/fs?path=')).status).toBe(200);
    expect((await call('GET', `/api/fs?path=${encodeURIComponent(alpha + path.sep)}`)).status).toBe(200);
    expect((await call('GET', '/api/fs?path=..')).status).toBe(200);
  }, 30000);
});

describe('initialization', () => {
  it('creates a missing document only on explicit request and never overwrites', async () => {
    expect((await snapshot()).files.KANBAN.status).toBe('missing');
    expect((await call('POST', '/api/project/init?project=alpha', { kind: 'KANBAN' })).status).toBe(400);
    const created = await call('POST', '/api/project/init?project=alpha', { kind: 'KANBAN', confirm: true });
    expect(created.status).toBe(200);
    expect(created.body.snapshot.files.KANBAN.document?.items).toEqual([]);
    expect(JSON.parse(await fs.readFile(path.join(alpha, 'KANBAN.json'), 'utf8')).view.groupBy).toBe('status');
    expect((await call('POST', '/api/project/init?project=alpha', { kind: 'KANBAN', confirm: true })).status).toBe(409);
  });

  it('leaves an existing user file untouched and refuses to overwrite it', async () => {
    const existing = { enums: {}, fields: {}, items: [{ id: 'X-1', title: 'Mine' }], view: {} };
    await fs.writeFile(path.join(alpha, 'KANBAN.json'), JSON.stringify(existing));
    expect((await snapshot()).files.KANBAN.document?.items[0].title).toBe('Mine');
    expect((await call('POST', '/api/project/init?project=alpha', { kind: 'KANBAN', confirm: true })).status).toBe(409);
    expect(JSON.parse(await fs.readFile(path.join(alpha, 'KANBAN.json'), 'utf8'))).toEqual(existing);
  });

  it('creates every document type with valid templates', async () => {
    for (const kind of ['KANBAN', 'QA_BOARD', 'TEST_CASES', 'QA_RUNS', 'AI_ARCHITECTURE_MAP', 'TECHNICAL_REPORT', 'ARCHIVE']) {
      expect((await call('POST', '/api/project/init?project=alpha', { kind, confirm: true })).status).toBe(200);
    }
    for (const state of Object.values((await snapshot()).files)) expect(state.status).toBe('ok');
    expect(await fs.readFile(path.join(alpha, 'AI_ARCHITECTURE_MAP.md'), 'utf8')).toContain('# AI Architecture Map');
    expect(await fs.readFile(path.join(alpha, 'archive.md'), 'utf8')).toContain('# Archives');
  });
});

describe('validated writes', () => {
  beforeEach(async () => {
    await call('POST', '/api/project/init?project=alpha', { kind: 'KANBAN', confirm: true });
    await call('POST', '/api/project/init?project=alpha', { kind: 'QA_BOARD', confirm: true });
  });

  it('persists operations to disk and reports the new snapshot', async () => {
    const result = await call('POST', '/api/project/ops?project=alpha', {
      kind: 'KANBAN',
      operations: [{ op: 'createItem', item: { id: 'TASK-1', title: 'Ship it', status: 'todo' } }, { op: 'setItem', id: 'TASK-1', values: { priority: 'high' } }],
    });
    expect(result.status).toBe(200);
    expect(result.body.snapshot.files.KANBAN.document?.items[0]).toMatchObject({ id: 'TASK-1', title: 'Ship it', status: 'todo', priority: 'high' });
    expect(JSON.parse(await fs.readFile(path.join(alpha, 'KANBAN.json'), 'utf8')).items[0].priority).toBe('high');
  });

  it('validates every write and writes nothing when the result would be invalid', async () => {
    const before = await fs.readFile(path.join(alpha, 'KANBAN.json'), 'utf8');
    const invalid = await call('POST', '/api/project/ops?project=alpha', { kind: 'KANBAN', operations: [{ op: 'createItem', item: { id: 'TASK-1', title: 'Bad', status: 'someday' } }] });
    expect(invalid.status).toBe(400);
    expect(invalid.body.error.details.issues[0].message).toContain('"someday" is not a value of enum "status"');
    const replaced = await call('PUT', '/api/project/document?project=alpha', {
      kind: 'KANBAN',
      content: { enums: {}, fields: {}, items: [{ id: 'TASK-1', title: 'Bad', mystery: 1 }], view: {} },
      revision: (await snapshot()).files.KANBAN.revision,
    });
    expect(replaced.status).toBe(400);
    expect(replaced.body.error.details.issues[0].path).toBe('/items/0/mystery');
    expect(await fs.readFile(path.join(alpha, 'KANBAN.json'), 'utf8')).toBe(before);
  });

  it('rejects unknown fields and duplicate IDs with precise messages', async () => {
    const unknown = await call('POST', '/api/project/ops?project=alpha', { kind: 'KANBAN', operations: [{ op: 'setItem', id: 'a', values: { nope: 1 } }] });
    expect(unknown.status).toBe(409);
    await call('POST', '/api/project/ops?project=alpha', { kind: 'KANBAN', operations: [{ op: 'createItem', item: { id: 'TASK-1', title: 'One' } }] });
    const duplicate = await call('POST', '/api/project/ops?project=alpha', { kind: 'KANBAN', operations: [{ op: 'createItem', item: { id: 'TASK-1', title: 'Two' } }] });
    expect(duplicate.status).toBe(409);
    expect(duplicate.body.error.message).toContain('already exist');
  });

  it('updates references across files and keeps both files valid', async () => {
    await call('POST', '/api/project/ops?project=alpha', { kind: 'KANBAN', operations: [{ op: 'createItem', item: { id: 'TASK-1', title: 'Fix login' } }] });
    await call('POST', '/api/project/ops?project=alpha', { kind: 'QA_BOARD', operations: [{ op: 'createItem', item: { id: 'QA-1', title: 'Login fails', task: { document: 'KANBAN', id: 'TASK-1' } } }] });
    const renamed = await call('POST', '/api/project/ops?project=alpha', { kind: 'KANBAN', operations: [{ op: 'renameItemId', from: 'TASK-1', to: 'TASK-42' }] });
    expect(renamed.status).toBe(200);
    expect(renamed.body.written.sort()).toEqual(['KANBAN', 'QA_BOARD']);
    expect(JSON.parse(await fs.readFile(path.join(alpha, 'QA_BOARD.json'), 'utf8')).items[0].task).toEqual({ document: 'KANBAN', id: 'TASK-42' });
  });

  it('propagates a shared enum rename to the dependent document', async () => {
    await call('POST', '/api/project/init?project=alpha', { kind: 'TEST_CASES', confirm: true });
    await call('POST', '/api/project/ops?project=alpha', { kind: 'TEST_CASES', operations: [{ op: 'createItem', item: { id: 'TC-1', title: 'Login', expectedResult: 'Dashboard', priority: 'high' } }] });
    const result = await call('POST', '/api/project/ops?project=alpha', { kind: 'QA_BOARD', operations: [{ op: 'renameEnumValue', enum: 'priority', from: 'high', to: 'urgent' }] });
    expect(result.status).toBe(200);
    expect(JSON.parse(await fs.readFile(path.join(alpha, 'TEST_CASES.json'), 'utf8')).items[0].priority).toBe('urgent');
  });
});

describe('archive', () => {
  beforeEach(async () => {
    await call('POST', '/api/project/init?project=alpha', { kind: 'KANBAN', confirm: true });
    await call('POST', '/api/project/init?project=alpha', { kind: 'QA_BOARD', confirm: true });
    await call('POST', '/api/project/ops?project=alpha', { kind: 'KANBAN', operations: [{ op: 'createItem', item: { id: 'TASK-1', title: 'Fix login', status: 'todo', priority: 'high' } }] });
  });

  it('removes the item, creates archive.md with a readable section, and returns an undo id', async () => {
    const result = await call('POST', '/api/project/archive?project=alpha', { kind: 'KANBAN', ids: ['TASK-1'] });
    expect(result.status).toBe(200);
    expect(result.body.undoId).toEqual(expect.any(String));
    expect(JSON.parse(await fs.readFile(path.join(alpha, 'KANBAN.json'), 'utf8')).items).toEqual([]);
    const archive = await fs.readFile(path.join(alpha, 'archive.md'), 'utf8');
    expect(archive).toContain('# Archive');
    expect(archive).toContain('## TASK-1 — Fix login');
    expect(archive).toContain('- Archived: 20');
    expect(archive).toContain('- Source: KANBAN.json');
    expect(archive).toContain('- Status: todo');
    expect(archive).toContain('- Priority: high');
    expect(result.body.snapshot.files.ARCHIVE).toMatchObject({ status: 'ok', file: 'archive.md' });
  });

  it('appends to an existing archive file without touching its earlier content', async () => {
    const existing = '# Archive\n\n## TASK-0 — Old\n';
    await fs.writeFile(path.join(alpha, 'archive.md'), existing);
    await call('POST', '/api/project/archive?project=alpha', { kind: 'KANBAN', ids: ['TASK-1'] });
    const archive = await fs.readFile(path.join(alpha, 'archive.md'), 'utf8');
    expect(archive.startsWith(existing)).toBe(true);
    expect(archive.indexOf('## TASK-0 — Old')).toBeLessThan(archive.indexOf('## TASK-1'));
  });

  it('undoes an archive: the item returns and a freshly created archive file is removed', async () => {
    const archived = await call('POST', '/api/project/archive?project=alpha', { kind: 'KANBAN', ids: ['TASK-1'] });
    const undone = await call('POST', '/api/project/archive-undo?project=alpha', { undoId: archived.body.undoId });
    expect(undone.status).toBe(200);
    expect(JSON.parse(await fs.readFile(path.join(alpha, 'KANBAN.json'), 'utf8')).items[0]).toMatchObject({ id: 'TASK-1', status: 'todo', priority: 'high' });
    await expect(fs.access(path.join(alpha, 'archive.md'))).rejects.toThrow();
  });

  it('undo restores a pre-existing archive file to its exact previous content', async () => {
    const existing = '# Archive\n\n## TASK-0 — Old\n';
    await fs.writeFile(path.join(alpha, 'archive.md'), existing);
    const archived = await call('POST', '/api/project/archive?project=alpha', { kind: 'KANBAN', ids: ['TASK-1'] });
    const undone = await call('POST', '/api/project/archive-undo?project=alpha', { undoId: archived.body.undoId });
    expect(undone.status).toBe(200);
    expect(await fs.readFile(path.join(alpha, 'archive.md'), 'utf8')).toBe(existing);
    expect(JSON.parse(await fs.readFile(path.join(alpha, 'KANBAN.json'), 'utf8')).items[0].id).toBe('TASK-1');
  });

  it('clears inbound references in other documents and restores them on undo', async () => {
    await call('POST', '/api/project/ops?project=alpha', { kind: 'QA_BOARD', operations: [{ op: 'createItem', item: { id: 'QA-1', title: 'Login fails', task: { document: 'KANBAN', id: 'TASK-1' } } }] });
    const archived = await call('POST', '/api/project/archive?project=alpha', { kind: 'KANBAN', ids: ['TASK-1'] });
    expect(archived.status).toBe(200);
    expect(JSON.parse(await fs.readFile(path.join(alpha, 'QA_BOARD.json'), 'utf8')).items[0].task).toBeUndefined();
    const undone = await call('POST', '/api/project/archive-undo?project=alpha', { undoId: archived.body.undoId });
    expect(undone.status).toBe(200);
    expect(JSON.parse(await fs.readFile(path.join(alpha, 'QA_BOARD.json'), 'utf8')).items[0].task).toEqual({ document: 'KANBAN', id: 'TASK-1' });
  });

  it('refuses unknown items and a second use of the same undo id', async () => {
    const missing = await call('POST', '/api/project/archive?project=alpha', { kind: 'KANBAN', ids: ['TASK-99'] });
    expect(missing.status).toBe(409);
    const first = await call('POST', '/api/project/archive?project=alpha', { kind: 'KANBAN', ids: ['TASK-1'] });
    const reused = await call('POST', '/api/project/archive-undo?project=alpha', { undoId: first.body.undoId });
    expect(reused.status).toBe(200);
    const again = await call('POST', '/api/project/archive-undo?project=alpha', { undoId: first.body.undoId });
    expect(again.status).toBe(409);
    expect(again.body.error.code).toBe('UNDO_UNAVAILABLE');
  });

  it('refuses to undo after the files changed since the archive', async () => {
    const archived = await call('POST', '/api/project/archive?project=alpha', { kind: 'KANBAN', ids: ['TASK-1'] });
    await fs.appendFile(path.join(alpha, 'KANBAN.json'), '\n');
    const undone = await call('POST', '/api/project/archive-undo?project=alpha', { undoId: archived.body.undoId });
    expect(undone.status).toBe(409);
    expect(undone.body.error.code).toBe('UNDO_UNAVAILABLE');
    // Nothing was restored.
    expect(JSON.parse(await fs.readFile(path.join(alpha, 'KANBAN.json'), 'utf8')).items).toEqual([]);
  });
});

describe('concurrency', () => {
  it('refuses a stale full replacement instead of overwriting a newer external edit', async () => {
    await call('POST', '/api/project/init?project=alpha', { kind: 'KANBAN', confirm: true });
    const revision = (await snapshot()).files.KANBAN.revision;
    await fs.writeFile(path.join(alpha, 'KANBAN.json'), JSON.stringify({ enums: {}, fields: {}, items: [{ id: 'TASK-7', title: 'External' }], view: {} }));
    const stale = await call('PUT', '/api/project/document?project=alpha', { kind: 'KANBAN', content: { enums: {}, fields: {}, items: [], view: {} }, revision });
    expect(stale.status).toBe(409);
    expect(stale.body.error.code).toBe('STALE_REVISION');
    expect(JSON.parse(await fs.readFile(path.join(alpha, 'KANBAN.json'), 'utf8')).items[0].title).toBe('External');
  });

  it('re-applies a targeted change on the newest content and rejects one whose target is gone', async () => {
    await call('POST', '/api/project/init?project=alpha', { kind: 'KANBAN', confirm: true });
    await call('POST', '/api/project/ops?project=alpha', { kind: 'KANBAN', operations: [{ op: 'createItem', item: { id: 'TASK-1', title: 'Mine' } }] });
    const stale = (await snapshot()).files.KANBAN.revision;
    await fs.appendFile(path.join(alpha, 'KANBAN.json'), '\n');
    const applied = await call('POST', '/api/project/ops?project=alpha', { kind: 'KANBAN', revision: stale, operations: [{ op: 'setItem', id: 'TASK-1', values: { title: 'Rebased' } }] });
    expect(applied.status).toBe(200);
    expect(applied.body.snapshot.files.KANBAN.document?.items[0].title).toBe('Rebased');
    const gone = await call('POST', '/api/project/ops?project=alpha', { kind: 'KANBAN', operations: [{ op: 'setItem', id: 'TASK-GONE', values: { title: 'x' } }] });
    expect(gone.status).toBe(409);
    expect(gone.body.error.code).toBe('TARGET_MISSING');
  });

  it('serializes concurrent writes so that none is lost', async () => {
    await call('POST', '/api/project/init?project=alpha', { kind: 'KANBAN', confirm: true });
    const results = await Promise.all(
      Array.from({ length: 8 }, (_, index) => call('POST', '/api/project/ops?project=alpha', { kind: 'KANBAN', operations: [{ op: 'createItem', item: { id: `TASK-${index + 1}`, title: `Item ${index}` } }] })),
    );
    expect(results.every((result) => result.status === 200)).toBe(true);
    expect((await snapshot()).files.KANBAN.document?.items).toHaveLength(8);
  });
});

describe('externally edited files', () => {
  beforeEach(async () => {
    await call('POST', '/api/project/init?project=alpha', { kind: 'KANBAN', confirm: true });
    await call('POST', '/api/project/ops?project=alpha', { kind: 'KANBAN', operations: [{ op: 'createItem', item: { id: 'TASK-1', title: 'Keep me' } }] });
  });

  it('keeps the last valid snapshot through invalid edits, blocks writes and recovers automatically', async () => {
    const file = path.join(alpha, 'KANBAN.json');
    const valid = await fs.readFile(file, 'utf8');

    await fs.writeFile(file, '{ this is not json');
    const broken = await snapshot();
    expect(broken.files.KANBAN.status).toBe('invalid');
    expect(broken.files.KANBAN.stale).toBe(true);
    expect(broken.files.KANBAN.document?.items[0].title).toBe('Keep me');
    expect(broken.files.KANBAN.error).toContain('Invalid JSON');
    const blocked = await call('POST', '/api/project/ops?project=alpha', { kind: 'KANBAN', operations: [{ op: 'setItem', id: 'TASK-1', values: { title: 'Nope' } }] });
    expect(blocked.status).toBe(409);
    expect(await fs.readFile(file, 'utf8')).toBe('{ this is not json');

    await fs.writeFile(file, JSON.stringify({ enums: { stage: [{ value: 'seed' }] }, fields: { status: { type: 'enum', enum: 'stage' } }, items: [{ id: 'TASK-1', title: 'Semantic error', status: 'nope' }], view: {} }));
    const semantic = await snapshot();
    expect(semantic.files.KANBAN.status).toBe('invalid');
    expect(semantic.files.KANBAN.issues[0].path).toBe('/items/0/status');

    await fs.writeFile(file, valid);
    const recovered = await snapshot();
    expect(recovered.files.KANBAN.status).toBe('ok');
    expect(recovered.files.KANBAN.stale).toBe(false);
  });

  it('shows an error and a recovery path when the first version of a file is invalid', async () => {
    const file = path.join(alpha, 'QA_BOARD.json');
    await fs.writeFile(file, '{"items": [{"id": "QA-1" }]}');
    const state = (await snapshot()).files.QA_BOARD;
    expect(state.status).toBe('invalid');
    expect(state.document).toBeNull();
    expect(state.issues.map((issue) => issue.message)).toEqual(['missing required "title"']);
    await fs.writeFile(file, EMPTY);
    expect((await snapshot()).files.QA_BOARD.status).toBe('ok');
  });

  it('publishes new snapshots over WebSocket without a browser refresh', async () => {
    // A separate server instance keeps the shared app's watcher alive for the other tests.
    const wsRoot = await fs.mkdtemp(path.join(os.tmpdir(), 'pmai-ws-'));
    const wsFolder = path.join(wsRoot, 'repo');
    await fs.mkdir(wsFolder, { recursive: true });
    const wsApp = await buildApp({ logger: false, config: config(path.join(wsRoot, 'prefs.json')) });
    attachWebSocket(wsApp.app.server, wsApp.hub, [], wsApp.app.log);
    await wsApp.app.listen({ host: '127.0.0.1', port: 0 });
    try {
      await wsApp.hub.link(wsFolder);
      await wsApp.app.inject({ method: 'POST', url: `/api/project/init?project=repo`, payload: { kind: 'KANBAN', confirm: true } });
      await wsApp.app.inject({ method: 'POST', url: `/api/project/ops?project=repo`, payload: { kind: 'KANBAN', operations: [{ op: 'createItem', item: { id: 'TASK-1', title: 'Keep me' } }] } });
      const port = (wsApp.app.server.address() as { port: number }).port;
      const client = new WebSocket(`ws://127.0.0.1:${port}/ws?project=repo`);
      const messages: Array<{ type: string; snapshot?: ProjectSnapshot }> = [];
      client.on('message', (data) => messages.push(JSON.parse(String(data))));
      await new Promise<void>((resolve, reject) => {
        client.once('message', () => resolve());
        client.once('error', reject);
      });
      expect(messages[0].type).toBe('snapshot');
      expect(messages[0].snapshot?.files.KANBAN.document?.items[0].title).toBe('Keep me');

      await wsApp.app.inject({ method: 'POST', url: '/api/project/ops?project=repo', payload: { kind: 'KANBAN', operations: [{ op: 'setItem', id: 'TASK-1', values: { title: 'Pushed' } }] } });
      await waitFor(() => messages.some((message) => message.snapshot?.files.KANBAN.document?.items[0].title === 'Pushed'));
      const count = messages.length;

      await fs.writeFile(path.join(wsFolder, 'KANBAN.json'), JSON.stringify({ enums: {}, fields: {}, items: [{ id: 'TASK-9', title: 'External' }], view: {} }));
      await waitFor(() => messages.slice(count).some((message) => message.snapshot?.files.KANBAN.document?.items[0].id === 'TASK-9'));

      const count2 = messages.length;
      await fs.writeFile(path.join(wsFolder, 'KANBAN.json'), '{ broken');
      await waitFor(() => messages.slice(count2).some((message) => message.snapshot?.files.KANBAN.status === 'invalid' && message.snapshot.files.KANBAN.stale));
      client.close();

      const rejected = new WebSocket(`ws://127.0.0.1:${port}/ws?project=missing`);
      const closed = await new Promise<number>((resolve) => rejected.once('close', (code) => resolve(code)));
      expect(closed).toBe(4404);
    } finally {
      await wsApp.app.close();
      await fs.rm(wsRoot, { recursive: true, force: true });
    }
  }, 20000);

  it('notifies hub subscribers when a watched file changes externally', async () => {
    const events: HubEvent[] = [];
    const unsubscribe = hub.subscribe('alpha', (event) => events.push(event));
    await fs.writeFile(
      path.join(alpha, 'QA_RUNS.json'),
      JSON.stringify({ enums: { status: [{ value: 'passed', semantic: 'passed' }] }, fields: { timestamp: { type: 'date' }, status: { type: 'enum', enum: 'status' } }, items: [], view: {} }),
    );
    await waitFor(() => events.some((event) => event.type === 'snapshot' && event.snapshot.files.QA_RUNS.status === 'ok'));
    unsubscribe();
  }, 15000);

  it('resumes watching a folder that was deleted and recreated', async () => {
    const events: HubEvent[] = [];
    const unsubscribe = hub.subscribe('alpha', (event) => events.push(event));
    await hub.snapshot('alpha');
    await fs.rm(alpha, { recursive: true, force: true });
    await new Promise((resolve) => setTimeout(resolve, 1200));
    await makeFolder('alpha');
    await waitFor(async () => {
      await fs.writeFile(path.join(alpha, 'QA_BOARD.json'), JSON.stringify({ enums: {}, fields: {}, items: [{ id: 'QA-1', title: 'Back' }], view: {} }));
      return events.some((event) => event.type === 'snapshot' && event.snapshot.files.QA_BOARD.document?.items[0]?.title === 'Back');
    }, 20000);
    unsubscribe();
  }, 30000);

  it('detects external edits by polling when polling is enabled', async () => {
    // For environments that never deliver change events, such as mounted Docker folders.
    const pollRoot = await fs.mkdtemp(path.join(os.tmpdir(), 'pmai-poll-'));
    const pollFolder = path.join(pollRoot, 'repo');
    await fs.mkdir(pollFolder, { recursive: true });
    const pollApp = await buildApp({ logger: false, config: { ...config(path.join(pollRoot, 'prefs.json')), watchPollMs: 60 } });
    try {
      await pollApp.hub.link(pollFolder);
      await pollApp.app.inject({ method: 'POST', url: '/api/project/init?project=repo', payload: { kind: 'KANBAN', confirm: true } });
      const events: HubEvent[] = [];
      const unsubscribe = pollApp.hub.subscribe('repo', (event) => events.push(event));
      await fs.writeFile(path.join(pollFolder, 'KANBAN.json'), JSON.stringify({ enums: {}, fields: {}, items: [{ id: 'TASK-POLL', title: 'Seen by polling' }], view: {} }));
      await waitFor(() => events.some((event) => event.type === 'snapshot' && event.snapshot.files.KANBAN.document?.items[0]?.id === 'TASK-POLL'), 15000);
      unsubscribe();
    } finally {
      await pollApp.app.close();
      await fs.rm(pollRoot, { recursive: true, force: true });
    }
  }, 20000);
});

describe('Markdown documents and file mappings', () => {
  it('saves Markdown only with a matching revision', async () => {
    await call('POST', '/api/project/init?project=alpha', { kind: 'TECHNICAL_REPORT', confirm: true });
    const revision = (await snapshot()).files.TECHNICAL_REPORT.revision;
    const stale = await call('PUT', '/api/project/document?project=alpha', { kind: 'TECHNICAL_REPORT', content: '# Changed\n', revision: `${revision}x` });
    expect(stale.status).toBe(409);
    const saved = await call('PUT', '/api/project/document?project=alpha', { kind: 'TECHNICAL_REPORT', content: '# Changed\n', revision });
    expect(saved.status).toBe(200);
    expect(saved.body.snapshot.files.TECHNICAL_REPORT.content).toBe('# Changed\n');
    expect(await fs.readFile(path.join(alpha, 'TECHNICAL_REPORT.md'), 'utf8')).toBe('# Changed\n');
  });

  it('maps a document to an alternative file inside the folder', async () => {
    await fs.writeFile(path.join(alpha, 'docs', 'architecture.md'), '# From docs\n');
    const mapped = await call('PUT', '/api/project/file-map?project=alpha', { kind: 'AI_ARCHITECTURE_MAP', path: 'docs/architecture.md' });
    expect(mapped.status).toBe(200);
    expect(mapped.body.snapshot.files.AI_ARCHITECTURE_MAP).toMatchObject({ file: 'docs/architecture.md', canonical: false, content: '# From docs\n' });
    expect(JSON.parse(await fs.readFile(path.join(root, 'data', 'prefs.json'), 'utf8')).projects.alpha.files).toEqual({ AI_ARCHITECTURE_MAP: 'docs/architecture.md' });
    expect((await call('PUT', '/api/project/file-map?project=alpha', { kind: 'KANBAN', path: 'docs/architecture.md' })).status).toBe(400);
    expect((await call('PUT', '/api/project/file-map?project=alpha', { kind: 'AI_ARCHITECTURE_MAP', path: '../secret.md' })).status).toBe(400);
    const reset = await call('PUT', '/api/project/file-map?project=alpha', { kind: 'AI_ARCHITECTURE_MAP', path: null });
    expect(reset.body.snapshot.files.AI_ARCHITECTURE_MAP.file).toBe('AI_ARCHITECTURE_MAP.md');
  });

  it('lists candidate files for the mapping dialog', async () => {
    await fs.writeFile(path.join(alpha, 'docs', 'notes.md'), 'x');
    await fs.writeFile(path.join(alpha, 'node_modules', 'dep', 'hidden.md'), 'x');
    const { body } = await call('GET', '/api/project/candidates?project=alpha&kind=AI_ARCHITECTURE_MAP');
    expect(body.files).toEqual(['docs/notes.md']);
  });
});

describe('request hardening', () => {
  it('rejects unexpected Host headers and cross-origin writes', async () => {
    expect((await call('GET', '/api/health', undefined, { host: 'evil.example:8080' })).status).toBe(403);
    expect((await call('GET', '/api/health', undefined, { host: 'pm.local:8080' })).status).toBe(200);
    expect((await call('GET', '/api/health', undefined, { host: 'localhost:80', origin: 'http://evil.example' })).status).toBe(403);
    expect((await call('GET', '/api/health', undefined, { host: 'localhost:80', origin: 'http://localhost:80' })).status).toBe(200);
    expect((await call('GET', '/api/health', undefined, { host: 'localhost:80' })).status).toBe(200);
  });

  it('refuses path traversal and sensitive paths', async () => {
    await fs.writeFile(path.join(alpha, 'diagram.png'), Buffer.from([0x89, 0x50, 0x4e, 0x47]));
    for (const target of ['../secret.txt', '..%2F..%2Fsecret.txt', 'C:/Windows/win.ini', '/etc/passwd', '.git/config', '.env']) {
      const response = await call('GET', `/api/project/file?project=alpha&path=${encodeURIComponent(target)}`);
      expect([400, 404], `${target} → ${response.status}`).toContain(response.status);
    }
    const image = await app.inject({ method: 'GET', url: '/api/project/file?project=alpha&path=diagram.png' });
    expect(image.statusCode).toBe(200);
    expect(image.headers['content-type']).toBe('image/png');
    expect((await call('GET', '/api/project/file?project=alpha&path=.git')).status).toBe(404);
    expect((await call('GET', '/api/project/file?project=alpha&path=package.json')).status).not.toBe(200);
  });

  it('does not follow symbolic links out of the folder', async () => {
    const link = path.join(alpha, 'leak.txt');
    try {
      await fs.symlink(path.join(root, 'secret.txt'), link, 'file');
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code === 'EPERM') return;
      throw error;
    }
    expect((await call('GET', '/api/project/file?project=alpha&path=leak.txt')).status).toBe(400);
  });

  it('limits request bodies and file sizes', async () => {
    const big = 'x'.repeat(70 * 1024);
    expect((await call('PUT', '/api/project/document?project=alpha', { kind: 'TECHNICAL_REPORT', content: big, revision: null })).status).toBe(413);
    await fs.writeFile(path.join(alpha, 'KANBAN.json'), `${EMPTY.slice(0, -1)}, "pad": "${'y'.repeat(70 * 1024)}"}`);
    const state = (await snapshot()).files.KANBAN;
    expect(state.status).toBe('invalid');
    expect(state.error).toContain('larger than');
  });
});
