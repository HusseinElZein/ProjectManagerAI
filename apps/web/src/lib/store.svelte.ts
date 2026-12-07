/**
 * Client state for the active project. A WebSocket keeps the snapshot current;
 * reconnecting clients receive a fresh snapshot on connect.
 */
import { DOCUMENT_FILES, type DocumentKind, type JsonDocument, type JsonDocumentKind } from '@pm/core';
import { ApiError, api, errorMessage } from './api.js';
import { notifyError } from './toasts.svelte.js';
import type { ArchiveWriteResult, DocumentState, ProjectInfo, ProjectPreferences, ProjectSnapshot, WriteResult } from './types.js';

export type ConnectionState = 'connecting' | 'open' | 'closed';

class ProjectStore {
  projects = $state<ProjectInfo[]>([]);
  project = $state<string | null>(null);
  snapshot = $state<ProjectSnapshot | null>(null);
  preferences = $state<ProjectPreferences | null>(null);
  connection = $state<ConnectionState>('closed');
  /** Project-level failure (unknown project, server unreachable). */
  error = $state<string | null>(null);
  loading = $state(false);

  private socket: WebSocket | null = null;
  private reconnectTimer: ReturnType<typeof setTimeout> | null = null;
  private retries = 0;
  private loadToken = 0;

  async loadProjects(): Promise<void> {
    try {
      this.projects = (await api<{ projects: ProjectInfo[] }>('GET', '/api/projects')).projects;
    } catch (error) {
      notifyError(errorMessage(error));
    }
  }

  async open(project: string | null): Promise<void> {
    const token = ++this.loadToken;
    this.closeSocket();
    this.project = project;
    this.snapshot = null;
    this.error = null;
    this.connection = 'closed';
    if (project === null) return;
    this.loading = true;
    try {
      const data = await api<{ snapshot: ProjectSnapshot; preferences: ProjectPreferences }>('GET', `/api/project?project=${encodeURIComponent(project)}`);
      if (token !== this.loadToken) return;
      this.snapshot = data.snapshot;
      this.preferences = data.preferences;
      this.connect(data.snapshot.project);
    } catch (error) {
      if (token !== this.loadToken) return;
      this.error = errorMessage(error);
    } finally {
      if (token === this.loadToken) this.loading = false;
    }
  }

  private connect(project: string): void {
    const scheme = window.location.protocol === 'https:' ? 'wss' : 'ws';
    const socket = new WebSocket(`${scheme}://${window.location.host}/ws?project=${encodeURIComponent(project)}`);
    this.socket = socket;
    this.connection = 'connecting';
    socket.onopen = () => {
      if (this.socket !== socket) return;
      this.connection = 'open';
      this.retries = 0;
    };
    socket.onmessage = (event) => {
      if (this.socket !== socket) return;
      try {
        const message = JSON.parse(String(event.data)) as { type: string; snapshot?: ProjectSnapshot };
        if (message.type === 'snapshot' && message.snapshot) this.snapshot = message.snapshot;
        else if (message.type === 'removed') this.forget(project);
      } catch {
        // Ignore malformed frames; the next snapshot corrects the view.
      }
    };
    socket.onclose = () => {
      if (this.socket !== socket) return;
      this.socket = null;
      this.connection = 'closed';
      this.retries += 1;
      const delay = Math.min(500 * 2 ** Math.min(this.retries, 4), 8000);
      this.reconnectTimer = setTimeout(() => {
        if (this.project === project) this.connect(project);
      }, delay);
    };
  }

  /** The folder was unlinked elsewhere (or in another tab): drop it from the list. */
  private forget(project: string) {
    this.projects = this.projects.filter((entry) => entry.id !== project);
    this.closeSocket();
  }

  private closeSocket(): void {
    if (this.reconnectTimer) clearTimeout(this.reconnectTimer);
    this.reconnectTimer = null;
    const socket = this.socket;
    this.socket = null;
    socket?.close();
  }

  state(kind: DocumentKind): DocumentState | null {
    return this.snapshot?.files[kind] ?? null;
  }

  json(kind: JsonDocumentKind): JsonDocument | null {
    return this.snapshot?.files[kind]?.document ?? null;
  }

  items(kind: JsonDocumentKind) {
    return this.snapshot?.files[kind]?.document?.items ?? [];
  }

  get overview() {
    return this.snapshot?.overview ?? null;
  }

  /** Links a folder. Returns the new project id, or null on failure. */
  async link(path: string): Promise<string | null> {
    try {
      const result = await api<{ id: string; projects: ProjectInfo[] }>('POST', '/api/projects', { path });
      this.projects = result.projects;
      return result.id;
    } catch (error) {
      notifyError(errorMessage(error));
      return null;
    }
  }

  /** Forgets a linked folder. The folder and its files are not touched. */
  async unlink(id: string): Promise<void> {
    try {
      this.projects = (await api<{ projects: ProjectInfo[] }>('DELETE', `/api/projects?id=${encodeURIComponent(id)}`)).projects;
    } catch (error) {
      notifyError(errorMessage(error));
    }
  }

  /** Applies targeted operations. The server validates and applies them to the latest file content. */
  async ops(kind: JsonDocumentKind, operations: readonly unknown[], revision?: string | null): Promise<WriteResult | null> {
    if (this.project === null) return null;
    try {
      const result = await api<WriteResult>('POST', `/api/project/ops?project=${encodeURIComponent(this.project)}`, {
        kind,
        operations,
        ...(revision ? { revision } : {}),
      });
      this.snapshot = result.snapshot;
      for (const failure of result.failed) notifyError(`${DOCUMENT_FILES[failure.document as DocumentKind]} could not be written: ${failure.error}`);
      return result;
    } catch (error) {
      // Surface the first validation issue so a rejected write is never a mystery.
      const issue =
        error instanceof ApiError && error.details && typeof error.details === 'object' && 'issues' in error.details
          ? (error.details as { issues?: Array<{ message: string }> }).issues?.[0]?.message
          : undefined;
      notifyError(issue ? `${errorMessage(error)} First problem: ${issue}.` : errorMessage(error));
      return null;
    }
  }

  /** Archives items out of a structured document and into the archive file. */
  async archive(kind: JsonDocumentKind, ids: string[]): Promise<ArchiveWriteResult | null> {
    if (this.project === null) return null;
    try {
      const result = await api<ArchiveWriteResult>('POST', `/api/project/archive?project=${encodeURIComponent(this.project)}`, { kind, ids });
      this.snapshot = result.snapshot;
      for (const failure of result.failed) notifyError(`${DOCUMENT_FILES[failure.document as DocumentKind]} could not be written: ${failure.error}`);
      return result;
    } catch (error) {
      notifyError(errorMessage(error));
      return null;
    }
  }

  /** Undoes a recent archive. Returns false when the undo window has passed or the files changed since. */
  async undoArchive(undoId: string): Promise<boolean> {
    if (this.project === null) return false;
    try {
      const result = await api<{ snapshot: ProjectSnapshot }>('POST', `/api/project/archive-undo?project=${encodeURIComponent(this.project)}`, { undoId });
      this.snapshot = result.snapshot;
      return true;
    } catch (error) {
      notifyError(errorMessage(error));
      return false;
    }
  }

  /** Replaces a Markdown document. Throws on conflict so the caller can keep the unsaved text. */
  async saveMarkdown(kind: DocumentKind, content: string, revision: string | null): Promise<ProjectSnapshot> {
    if (this.project === null) throw new Error('No project selected');
    const result = await api<{ snapshot: ProjectSnapshot }>('PUT', `/api/project/document?project=${encodeURIComponent(this.project)}`, { kind, content, revision });
    this.snapshot = result.snapshot;
    return result.snapshot;
  }

  async initDocument(kind: DocumentKind): Promise<boolean> {
    if (this.project === null) return false;
    try {
      const result = await api<{ snapshot: ProjectSnapshot }>('POST', `/api/project/init?project=${encodeURIComponent(this.project)}`, { kind, confirm: true });
      this.snapshot = result.snapshot;
      await this.loadProjects();
      return true;
    } catch (error) {
      notifyError(errorMessage(error));
      return false;
    }
  }

  async mapFile(kind: DocumentKind, file: string | null): Promise<boolean> {
    if (this.project === null) return false;
    try {
      const result = await api<{ snapshot: ProjectSnapshot }>('PUT', `/api/project/file-map?project=${encodeURIComponent(this.project)}`, { kind, path: file });
      this.snapshot = result.snapshot;
      const data = await api<{ preferences: ProjectPreferences }>('GET', `/api/project?project=${encodeURIComponent(this.project)}`);
      this.preferences = data.preferences;
      return true;
    } catch (error) {
      notifyError(errorMessage(error));
      return false;
    }
  }

  async candidates(kind: DocumentKind): Promise<string[]> {
    if (this.project === null) return [];
    try {
      return (await api<{ files: string[] }>('GET', `/api/project/candidates?project=${encodeURIComponent(this.project)}&kind=${kind}`)).files;
    } catch (error) {
      notifyError(errorMessage(error));
      return [];
    }
  }

  /** URL of a project file for images and attachments, resolved relative to a document's directory. */
  fileUrl(relative: string): string {
    return `/api/project/file?project=${encodeURIComponent(this.project ?? '')}&path=${encodeURIComponent(relative)}`;
  }

  /** Resolves a folder-relative file path against the directory of a document. Returns null for escaping paths. */
  resolveRelative(documentFile: string, target: string): string | null {
    const clean = (target.split('#')[0] ?? '').split('?')[0] ?? '';
    if (!clean || /^[a-z][a-z0-9+.-]*:/i.test(clean) || clean.startsWith('/')) return null;
    const segments = documentFile.split('/').slice(0, -1);
    for (const part of clean.split(/[\\/]+/)) {
      if (part === '' || part === '.') continue;
      if (part === '..') {
        if (segments.length === 0) return null;
        segments.pop();
        continue;
      }
      segments.push(part);
    }
    return segments.join('/');
  }
}

export const store = new ProjectStore();
