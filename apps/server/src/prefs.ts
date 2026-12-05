/**
 * Application preferences: a single JSON file with no database. It remembers
 * the folders the user linked (like a desktop Git client remembers repositories)
 * and the optional alternative file chosen for a document type.
 */
import fs from 'node:fs/promises';
import path from 'node:path';
import type { DocumentKind } from '@pm/core';
import { writeFileAtomic } from './atomic.js';

export interface LinkedProject {
  /** Absolute real path of the folder on the machine running the server. */
  path: string;
  name: string;
  addedAt: string;
  /** Document kind → folder-relative path of the file backing it. */
  files: Partial<Record<DocumentKind, string>>;
}

export interface Preferences {
  version: 1;
  projects: Record<string, LinkedProject>;
}

export class PreferenceStore {
  private data: Preferences = { version: 1, projects: {} };
  private writable = true;
  /** Serialized writes; the file reflects the latest state once a mutation's promise resolves. */
  private writes: Promise<unknown> = Promise.resolve();

  constructor(
    private readonly file: string,
    private readonly log: { warn: (obj: unknown, message?: string) => void },
  ) {}

  list(): Array<{ id: string } & LinkedProject> {
    return Object.entries(this.data.projects).map(([id, project]) => ({ id, ...project }));
  }

  get(projectId: string): (LinkedProject & { id: string }) | undefined {
    const project = this.data.projects[projectId];
    return project ? { id: projectId, ...project } : undefined;
  }

  fileFor(projectId: string, kind: DocumentKind): string | undefined {
    return this.data.projects[projectId]?.files[kind];
  }

  add(id: string, project: Omit<LinkedProject, 'addedAt'>): Promise<void> {
    this.data = { ...this.data, projects: { ...this.data.projects, [id]: { ...project, addedAt: new Date().toISOString() } } };
    return this.persist();
  }

  async remove(projectId: string): Promise<boolean> {
    if (!this.data.projects[projectId]) return false;
    const { [projectId]: _removed, ...projects } = this.data.projects;
    this.data = { ...this.data, projects };
    await this.persist();
    return true;
  }

  /** Returns true when the mapping changed. The file is verified by the caller. */
  async setFile(projectId: string, kind: DocumentKind, relativePath: string | null): Promise<boolean> {
    const project = this.data.projects[projectId];
    if (!project) return false;
    if ((project.files[kind] ?? null) === relativePath) return false;
    const files = { ...(project.files ?? {}) };
    if (relativePath === null) delete files[kind];
    else files[kind] = relativePath;
    this.data = {
      ...this.data,
      projects: { ...this.data.projects, [projectId]: { ...project, files } },
    };
    await this.persist();
    return true;
  }

  async load(): Promise<void> {
    try {
      const parsed: unknown = JSON.parse(await fs.readFile(this.file, 'utf8'));
      if (typeof parsed === 'object' && parsed !== null && typeof (parsed as Preferences).projects === 'object' && (parsed as Preferences).projects !== null) {
        this.data = parsed as Preferences;
      } else {
        this.log.warn({ file: this.file }, 'Preferences file has an unexpected shape; starting empty');
      }
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code !== 'ENOENT') {
        this.log.warn({ err: error }, 'Preferences could not be read; starting empty');
      }
    }
  }

  private persist(): Promise<void> {
    const contents = `${JSON.stringify(this.data, null, 2)}\n`;
    this.writes = this.writes.then(() => this.writeFile(contents));
    return this.writes.then(() => undefined);
  }

  private async writeFile(contents: string): Promise<void> {
    if (!this.writable) return;
    try {
      await fs.mkdir(path.dirname(this.file), { recursive: true });
      await writeFileAtomic(this.file, contents);
    } catch (error) {
      this.writable = false;
      this.log.warn({ err: error }, 'Preferences cannot be written; changes are kept in memory until the process restarts');
    }
  }
}
