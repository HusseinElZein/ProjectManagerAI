/**
 * The project store: reads and validates a project's six documents, keeps the
 * last valid snapshot in memory, and performs all writes.
 *
 * Rules implemented here:
 * - Every write is re-validated server-side against the core rules and applied
 *   to the latest on-disk content, under a per-project lock.
 * - A full replacement must carry the revision it was based on; a stale
 *   revision is rejected. Targeted operations are re-applied on the newest
 *   content when that is unambiguous, and rejected when their target is gone.
 * - An invalid file on disk is never written and never shown as an empty
 *   board; the last valid snapshot stays visible with an error state.
 */
import fs from 'node:fs/promises';
import path from 'node:path';
import { randomUUID } from 'node:crypto';
import { watch, type FSWatcher } from 'chokidar';
import type { FastifyBaseLogger } from 'fastify';
import {
  ALL_DOCUMENT_KINDS,
  DOCUMENT_FILES,
  DOCUMENT_TITLES,
  JSON_DOCUMENT_KINDS,
  MARKDOWN_DOCUMENT_KINDS,
  OperationError,
  appendArchiveContent,
  applyOperations,
  archiveSection,
  createArchiveContent,
  createDocumentTemplate,
  createMarkdownTemplate,
  deriveOverview,
  hasErrors,
  isJsonDocumentKind,
  validateEnvelope,
  validateJsonDocument,
  type DocumentKind,
  type Issue,
  type JsonDocument,
  type JsonDocumentKind,
  type Overview,
} from '@pm/core';
import { revisionOf, writeFileAtomic } from './atomic.js';
import { ApiError, badRequest, conflict, notFound } from './errors.js';
import { resolveFolder, type ProjectInfo } from './projects.js';
import { exists, resolveInside, toSegments } from './paths.js';
import { type PreferenceStore } from './prefs.js';
import type { Config } from './config.js';

export type DocumentStatus = 'ok' | 'invalid' | 'missing';

export interface DocumentState {
  kind: DocumentKind;
  /** Project-relative path of the file backing this document. */
  file: string;
  /** False when an alternative file was selected for this document type. */
  canonical: boolean;
  exists: boolean;
  /** Hash of the content currently on disk; null when the file is missing. */
  revision: string | null;
  status: DocumentStatus;
  /** Validation issues of the current on-disk content (errors only when `status` is `invalid`). */
  issues: Issue[];
  /** Read or parse failure that is not a validation issue. */
  error: string | null;
  /** Last valid structured document. Kept when the file on disk became invalid. */
  document: JsonDocument | null;
  /** Raw Markdown source of the last successful read. */
  content: string | null;
  /** True when the file on disk is invalid and an earlier valid version is being shown. */
  stale: boolean;
}

export interface ProjectSnapshot {
  project: string;
  name: string;
  files: Record<DocumentKind, DocumentState>;
  overview: Overview;
}

export type JsonChange =
  | { type: 'replace'; content: unknown; revision: string }
  | { type: 'ops'; operations: unknown[]; revision?: string };

export interface WriteResult {
  snapshot: ProjectSnapshot;
  written: DocumentKind[];
  failed: Array<{ document: DocumentKind; error: string }>;
  notes: string[];
}

export interface ArchiveResult {
  snapshot: ProjectSnapshot;
  written: DocumentKind[];
  failed: Array<{ document: DocumentKind; error: string }>;
  notes: string[];
  /** Pass this to undoArchive within the undo window. Null when the archive could not be written. */
  undoId: string | null;
}

/** How long an archive can be undone after the write succeeded. */
const UNDO_WINDOW_MS = 6000;

interface PendingArchiveUndo {
  id: string;
  expiresAt: number;
  /** State of the archive file right after the archive write. */
  archive: { file: string; revisionAfter: string | null; previousContent: string | null };
  /** Every JSON document the archive touched, with its pre-archive content. */
  documents: Array<{ kind: JsonDocumentKind; revisionAfter: string; documentBefore: JsonDocument }>;
}

interface DiskJson {
  kind: JsonDocumentKind;
  file: string;
  abs: string;
  exists: boolean;
  revision: string | null;
  raw: unknown;
  error: string | null;
  /** Envelope-valid parsed document, or null. */
  parsed: JsonDocument | null;
  issues: Issue[];
}

class TooLargeError extends Error {}

async function readText(file: string, maxBytes: number): Promise<{ text: string; revision: string } | null> {
  let handle;
  try {
    handle = await fs.open(file, 'r');
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === 'ENOENT') return null;
    throw error;
  }
  try {
    const stat = await handle.stat();
    if (!stat.isFile()) throw new Error('The path is not a regular file');
    if (stat.size > maxBytes) throw new TooLargeError(`File is larger than the ${Math.round(maxBytes / 1024 / 1024)} MiB limit`);
    const text = await handle.readFile('utf8');
    return { text, revision: revisionOf(text) };
  } finally {
    await handle.close();
  }
}

function messageOf(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

function emptyState(kind: DocumentKind, file: string, canonical: boolean): DocumentState {
  return { kind, file, canonical, exists: false, revision: null, status: 'missing', issues: [], error: null, document: null, content: null, stale: false };
}

/** Uses the indentation of the existing file so an edit does not reformat the whole document. */
function serialize(document: JsonDocument, previous: string | null): string {
  const match = previous ? /\n([ \t]+)"/.exec(previous) : null;
  const indent = match?.[1] && match[1].length <= 4 ? match[1] : '  ';
  return `${JSON.stringify(document, null, indent)}\n`;
}

export function mapOperationError(error: OperationError): ApiError {
  if (error.code === 'invalid-operation') return badRequest(error.message);
  if (error.code === 'not-found') return conflict(error.message, 'TARGET_MISSING');
  return conflict(error.message, 'CONFLICT');
}

/** The state of one document. The snapshot always has an entry for every document type. */
export function stateOf(snapshot: ProjectSnapshot, kind: DocumentKind): DocumentState {
  return snapshot.files[kind] as DocumentState;
}

export class ProjectStore {
  readonly project: ProjectInfo;
  private states: Record<DocumentKind, DocumentState>;
  private overview: Overview = deriveOverview({});
  private fingerprint = '';
  private lock: Promise<unknown> = Promise.resolve();
  private pendingUndo: PendingArchiveUndo | null = null;

  constructor(project: ProjectInfo, private readonly prefs: PreferenceStore, private readonly maxFileBytes: number) {
    this.project = project;
    this.states = Object.fromEntries(
      ALL_DOCUMENT_KINDS.map((kind) => [kind, emptyState(kind, this.fileFor(kind), this.isCanonical(this.fileFor(kind), kind))]),
    ) as Record<DocumentKind, DocumentState>;
  }

  /** The file this document uses: an explicitly found or chosen file, else the canonical name at the folder root. */
  fileFor(kind: DocumentKind): string {
    return this.prefs.fileFor(this.project.id, kind) ?? DOCUMENT_FILES[kind];
  }

  /** A file with the canonical name is that document, wherever it sits; anything else is an alternative. */
  private isCanonical(file: string, kind: DocumentKind): boolean {
    return path.posix.basename(file) === DOCUMENT_FILES[kind];
  }

  absoluteFor(kind: DocumentKind): Promise<string> {
    return resolveInside(this.project.dir, this.fileFor(kind));
  }

  /** Directories that hold this project's documents; the hub watches them. */
  async directories(): Promise<string[]> {
    const dirs = new Set<string>();
    for (const kind of ALL_DOCUMENT_KINDS) {
      try {
        dirs.add(path.dirname(await this.absoluteFor(kind)));
      } catch {
        // An unusable mapping surfaces as a document error state.
      }
    }
    return [...dirs];
  }

  snapshot(): ProjectSnapshot {
    return { project: this.project.id, name: this.project.name, files: this.states, overview: this.overview };
  }

  /** Runs `task` after every earlier write to this project has finished. */
  serialized<T>(task: () => Promise<T>): Promise<T> {
    const run = this.lock.then(task, task);
    this.lock = run.catch(() => undefined);
    return run;
  }

  /** Re-reads all documents. Returns true when the published snapshot changed. */
  async refresh(): Promise<boolean> {
    const disk = await this.readJsonSet();
    const next = { ...this.states } as Record<DocumentKind, DocumentState>;
    for (const kind of JSON_DOCUMENT_KINDS) {
      next[kind] = this.jsonState(kind, disk.get(kind)!, next[kind]);
    }
    for (const kind of MARKDOWN_DOCUMENT_KINDS) {
      next[kind] = await this.markdownState(kind, next[kind]);
    }
    this.states = next;
    this.overview = deriveOverview({
      KANBAN: next.KANBAN.document,
      QA_BOARD: next.QA_BOARD.document,
      TEST_CASES: next.TEST_CASES.document,
      QA_RUNS: next.QA_RUNS.document,
    });
    const fingerprint = JSON.stringify([
      this.overview,
      ...ALL_DOCUMENT_KINDS.map((kind) => {
        const { kind: _kind, ...rest } = next[kind];
        return rest;
      }),
    ]);
    if (fingerprint === this.fingerprint) return false;
    this.fingerprint = fingerprint;
    return true;
  }

  private async readJsonSet(): Promise<Map<JsonDocumentKind, DiskJson>> {
    const result = new Map<JsonDocumentKind, DiskJson>();
    for (const kind of JSON_DOCUMENT_KINDS) {
      const file = this.fileFor(kind);
      const entry: DiskJson = { kind, file, abs: '', exists: false, revision: null, raw: undefined, error: null, parsed: null, issues: [] };
      result.set(kind, entry);
      try {
        entry.abs = await this.absoluteFor(kind);
        const read = await readText(entry.abs, this.maxFileBytes);
        if (!read) continue;
        entry.exists = true;
        entry.revision = read.revision;
        try {
          entry.raw = JSON.parse(read.text.replace(/^\uFEFF/, ''));
        } catch (error) {
          entry.error = `Invalid JSON: ${messageOf(error)}`;
          continue;
        }
        const envelope = validateEnvelope(entry.raw);
        if (envelope.length > 0) entry.issues = envelope.map((issue) => ({ severity: 'error', ...issue }));
        else entry.parsed = entry.raw as JsonDocument;
      } catch (error) {
        // A file that exists but cannot be read (too large, wrong type, permissions) is invalid, not missing.
        entry.exists = await exists(entry.abs).catch(() => false);
        entry.error = messageOf(error);
      }
    }
    // Semantic validation needs the other documents: run it once every file has been read.
    for (const entry of result.values()) {
      if (!entry.parsed) continue;
      const siblings = Object.fromEntries(
        [...result.keys()].filter((kind) => kind !== entry.kind).map((kind) => [kind, result.get(kind)!.parsed]),
      );
      entry.issues = validateJsonDocument(entry.kind, entry.parsed, { documents: siblings }).issues;
    }
    return result;
  }

  private jsonState(kind: JsonDocumentKind, disk: DiskJson, previous: DocumentState): DocumentState {
    const canonical = this.isCanonical(disk.file, kind);
    if (!disk.exists) {
      return { ...previous, file: disk.file, canonical, exists: false, revision: null, status: 'missing', issues: [], error: null, document: null, stale: false };
    }
    const base: DocumentState = { ...previous, file: disk.file, canonical, exists: true, revision: disk.revision, stale: previous.document !== null };
    if (disk.error) return { ...base, status: 'invalid', issues: [], error: disk.error };
    const issues = disk.issues;
    if (hasErrors(issues) || !disk.parsed) return { ...base, status: 'invalid', issues, error: null };
    return { ...base, status: 'ok', issues, error: null, document: disk.parsed, stale: false };
  }

  private async markdownState(kind: (typeof MARKDOWN_DOCUMENT_KINDS)[number], previous: DocumentState): Promise<DocumentState> {
    const file = this.fileFor(kind);
    const canonical = this.isCanonical(file, kind);
    try {
      const abs = await this.absoluteFor(kind);
      const read = await readText(abs, this.maxFileBytes);
      if (!read) return { ...previous, file, canonical, exists: false, revision: null, status: 'missing', issues: [], error: null, content: null, stale: false };
      return { ...previous, file, canonical, exists: true, revision: read.revision, status: 'ok', issues: [], error: null, content: read.text, stale: false };
    } catch (error) {
      // A file that exists but cannot be read is invalid, not missing.
      const present = await exists(await this.absoluteFor(kind).catch(() => '')).catch(() => false);
      return { ...previous, file, canonical, exists: present, status: 'invalid', issues: [], error: messageOf(error), stale: previous.content !== null };
    }
  }

  private async currentRevision(kind: DocumentKind): Promise<string | null> {
    try {
      const read = await readText(await this.absoluteFor(kind), this.maxFileBytes);
      return read?.revision ?? null;
    } catch {
      return null;
    }
  }

  private validSiblings(disk: Map<JsonDocumentKind, DiskJson>, except: JsonDocumentKind, overrides: Partial<Record<JsonDocumentKind, JsonDocument>> = {}) {
    return Object.fromEntries(
      JSON_DOCUMENT_KINDS.filter((kind) => kind !== except).map((kind) => [kind, overrides[kind] ?? disk.get(kind)!.parsed]),
    );
  }

  private rejectInvalid(disk: Map<JsonDocumentKind, DiskJson>, kind: JsonDocumentKind): asserts disk is Map<JsonDocumentKind, DiskJson> {
    const entry = disk.get(kind)!;
    if (!entry.exists) throw notFound(`${entry.file} does not exist in this project. Create it first.`);
    if (entry.error || !entry.parsed || hasErrors(entry.issues)) {
      throw conflict(
        `${entry.file} on disk is invalid, so the application refuses to edit it. Fix the file (see issues) and it will recover automatically.`,
        'DOCUMENT_INVALID',
        { issues: entry.error ? [{ severity: 'error', path: '/', message: entry.error }] : entry.issues },
      );
    }
  }

  async applyChange(kind: JsonDocumentKind, change: JsonChange): Promise<WriteResult> {
    if (!isJsonDocumentKind(kind)) throw notFound(`Unknown document type "${String(kind)}"`);
    return this.serialized(async () => {
      for (let attempt = 0; attempt < 3; attempt++) {
        const disk = await this.readJsonSet();
        this.rejectInvalid(disk, kind);
        const target = disk.get(kind)!;

        let next: JsonDocument;
        let effects: ReturnType<typeof applyOperations>['effects'] = [];
        let notes: string[] = [];
        if (change.type === 'replace') {
          if (change.revision !== target.revision) {
            throw conflict(
              `${target.file} changed on disk after it was read. Reload it and apply your changes again; nothing was written.`,
              'STALE_REVISION',
              { currentRevision: target.revision },
            );
          }
          next = structuredClone(change.content) as JsonDocument;
        } else {
          let applied;
          try {
            applied = applyOperations(kind, target.parsed!, change.operations, { documents: this.validSiblings(disk, kind) });
          } catch (error) {
            if (error instanceof OperationError) throw mapOperationError(error);
            throw error;
          }
          next = applied.document;
          effects = applied.effects;
          notes = applied.notes;
        }

        const pending = new Map<JsonDocumentKind, JsonDocument>([[kind, next]]);
        const validate = (documentKind: JsonDocumentKind, document: JsonDocument) => {
          const issues = validateJsonDocument(documentKind, document, { documents: this.validSiblings(disk, documentKind, Object.fromEntries(pending)) }).issues;
          if (hasErrors(issues)) throw badRequest(`The change would make ${this.fileFor(documentKind)} invalid. Nothing was written.`, { issues });
        };
        validate(kind, next);

        // Reference updates in other documents are prepared and validated before anything is written.
        for (const effect of effects) {
          const base = pending.get(effect.document) ?? disk.get(effect.document)!.parsed;
          if (!base) throw conflict(`Cannot update references: ${this.fileFor(effect.document)} is missing or invalid. Nothing was written.`, 'DOCUMENT_INVALID');
          let applied;
          try {
            applied = applyOperations(effect.document, base, [effect.op]);
          } catch (error) {
            if (error instanceof OperationError) throw mapOperationError(error);
            throw error;
          }
          validate(effect.document, applied.document);
          pending.set(effect.document, applied.document);
        }

        // Last check for an external write that landed while this change was being prepared.
        if ((await this.currentRevision(kind)) !== target.revision) {
          if (change.type === 'replace') {
            throw conflict(`${target.file} changed on disk while the request was being processed. Nothing was written.`, 'STALE_REVISION');
          }
          continue;
        }

        const written: DocumentKind[] = [];
        const failed: WriteResult['failed'] = [];
        for (const [documentKind, document] of pending) {
          const entry = disk.get(documentKind)!;
          try {
            const previous = await readText(entry.abs, this.maxFileBytes);
            await writeFileAtomic(entry.abs, serialize(document, previous?.text ?? null));
            written.push(documentKind);
          } catch (error) {
            failed.push({ document: documentKind, error: messageOf(error) });
          }
        }
        await this.refresh();
        return { snapshot: this.snapshot(), written, failed, notes };
      }
      throw conflict(`${this.fileFor(kind)} keeps changing on disk. Wait for the other editor to finish and try again.`);
    });
  }

  async replaceMarkdown(kind: (typeof MARKDOWN_DOCUMENT_KINDS)[number], content: string, revision: string | null): Promise<ProjectSnapshot> {
    return this.serialized(async () => {
      const abs = await this.absoluteFor(kind);
      const current = await readText(abs, this.maxFileBytes);
      if ((current?.revision ?? null) !== revision) {
        throw conflict(
          `${this.fileFor(kind)} changed on disk after it was loaded. Your edits have not been saved; compare them with the current content and try again.`,
          'STALE_REVISION',
          { currentRevision: current?.revision ?? null },
        );
      }
      if (Buffer.byteLength(content, 'utf8') > this.maxFileBytes) throw badRequest('The document exceeds the file size limit');
      await writeFileAtomic(abs, content);
      await this.refresh();
      return this.snapshot();
    });
  }

  /**
   * Archives items: removes them from their document, clearing inbound
   * references, and appends readable Markdown sections to the archive file,
   * creating it beside the other documents when it does not exist. Returns an
   * undo id valid for a short window.
   */
  async archiveItems(kind: JsonDocumentKind, ids: string[]): Promise<ArchiveResult> {
    if (!isJsonDocumentKind(kind)) throw notFound(`Unknown document type "${String(kind)}"`);
    const unique = [...new Set(ids)];
    if (unique.length === 0) throw badRequest('Select at least one item to archive');
    return this.serialized(async () => {
      const disk = await this.readJsonSet();
      this.rejectInvalid(disk, kind);
      const entry = disk.get(kind)!;
      const doc = entry.parsed!;
      const missing = unique.filter((id) => !doc.items.some((item) => item.id === id));
      if (missing.length > 0) {
        throw conflict(`These items do not exist in ${entry.file}: ${missing.join(', ')}. Nothing was archived.`, 'TARGET_MISSING');
      }

      // Capture before anything changes: the sections to append and the pre-archive documents for undo.
      const captured = doc.items.filter((item) => unique.includes(item.id));
      const sections = captured.map((item) => archiveSection(kind, item, doc.fields ?? {}));
      const documentBefore = structuredClone(doc);

      const archiveFile = this.fileFor('ARCHIVE');
      const archiveAbs = await resolveInside(this.project.dir, archiveFile);
      const archiveBefore = await readText(archiveAbs, this.maxFileBytes);
      const archiveAfter = archiveBefore === null ? createArchiveContent(sections) : appendArchiveContent(archiveBefore.text, sections);
      if (Buffer.byteLength(archiveAfter, 'utf8') > this.maxFileBytes) {
        throw badRequest(`${archiveFile} would exceed the ${Math.round(this.maxFileBytes / 1024 / 1024)} MiB file size limit. Nothing was written.`);
      }

      // Remove the items like deleteItem does, clearing references from every document.
      let applied;
      try {
        applied = applyOperations(
          kind,
          doc,
          unique.map((id) => ({ op: 'deleteItem', id, removeReferences: true })),
          { documents: this.validSiblings(disk, kind) },
        );
      } catch (error) {
        if (error instanceof OperationError) throw mapOperationError(error);
        throw error;
      }
      const next = applied.document;

      const pending = new Map<JsonDocumentKind, JsonDocument>([[kind, next]]);
      const validate = (documentKind: JsonDocumentKind, document: JsonDocument) => {
        const issues = validateJsonDocument(documentKind, document, { documents: this.validSiblings(disk, documentKind, Object.fromEntries(pending)) }).issues;
        if (hasErrors(issues)) throw badRequest(`Archiving would make ${this.fileFor(documentKind)} invalid. Nothing was written.`, { issues });
      };
      validate(kind, next);
      for (const effect of applied.effects) {
        const base = pending.get(effect.document) ?? disk.get(effect.document)!.parsed;
        if (!base) throw conflict(`Cannot clear references: ${this.fileFor(effect.document)} is missing or invalid. Nothing was archived.`, 'DOCUMENT_INVALID');
        let appliedEffect;
        try {
          appliedEffect = applyOperations(effect.document, base, [effect.op]);
        } catch (error) {
          if (error instanceof OperationError) throw mapOperationError(error);
          throw error;
        }
        validate(effect.document, appliedEffect.document);
        pending.set(effect.document, appliedEffect.document);
      }

      if ((await this.currentRevision(kind)) !== entry.revision) {
        throw conflict(`${entry.file} changed on disk while the archive was being prepared. Nothing was written. Try again.`);
      }

      const written: DocumentKind[] = [];
      const failed: WriteResult['failed'] = [];
      for (const [documentKind, document] of pending) {
        const fileEntry = disk.get(documentKind)!;
        try {
          const previous = await readText(fileEntry.abs, this.maxFileBytes);
          await writeFileAtomic(fileEntry.abs, serialize(document, previous?.text ?? null));
          written.push(documentKind);
        } catch (error) {
          failed.push({ document: documentKind, error: messageOf(error) });
        }
      }

      // The items are only considered archived once they are out of their document and in the file.
      let undoId: string | null = null;
      if (written.includes(kind)) {
        try {
          await fs.mkdir(path.dirname(archiveAbs), { recursive: true });
          await writeFileAtomic(archiveAbs, archiveAfter);
          await this.refresh();
          const revisionAfter = this.states.ARCHIVE.revision;
          const documents = [...pending.keys()]
            .map((documentKind) => ({ kind: documentKind, revisionAfter: this.states[documentKind].revision, documentBefore: documentKind === kind ? documentBefore : structuredClone(disk.get(documentKind)!.parsed!) }))
            .filter((part): part is { kind: JsonDocumentKind; revisionAfter: string; documentBefore: JsonDocument } => part.revisionAfter !== null);
          undoId = randomUUID();
          this.pendingUndo = { id: undoId, expiresAt: Date.now() + UNDO_WINDOW_MS, archive: { file: archiveFile, revisionAfter, previousContent: archiveBefore?.text ?? null }, documents };
        } catch (error) {
          failed.push({ document: 'ARCHIVE', error: messageOf(error) });
          undoId = null;
        }
      }
      await this.refresh();
      return { snapshot: this.snapshot(), written, failed, notes: applied.notes, undoId };
    });
  }

  /** Restores the most recent archive: items return to their documents and the archive file goes back to its previous content. */
  async undoArchive(undoId: string): Promise<ProjectSnapshot> {
    return this.serialized(async () => {
      const pending = this.pendingUndo;
      if (!pending || pending.id !== undoId) {
        throw conflict('There is nothing to undo, or the archived items changed again since. Undo is no longer available.', 'UNDO_UNAVAILABLE');
      }
      if (Date.now() > pending.expiresAt) {
        this.pendingUndo = null;
        throw conflict('The undo window has passed. Items stay archived; they can be found in the archive file.', 'UNDO_UNAVAILABLE');
      }

      // Undo only when nothing has touched the files since the archive write.
      const archiveAbs = await resolveInside(this.project.dir, pending.archive.file);
      const archiveNow = await readText(archiveAbs, this.maxFileBytes);
      if ((archiveNow?.revision ?? null) !== pending.archive.revisionAfter) {
        this.pendingUndo = null;
        throw conflict(`${pending.archive.file} changed after the archive. Undo is no longer available.`, 'UNDO_UNAVAILABLE');
      }
      for (const part of pending.documents) {
        if ((await this.currentRevision(part.kind)) !== part.revisionAfter) {
          this.pendingUndo = null;
          throw conflict(`${this.fileFor(part.kind)} changed after the archive. Undo is no longer available.`, 'UNDO_UNAVAILABLE');
        }
      }

      if (pending.archive.previousContent === null) {
        if (archiveNow !== null) await fs.rm(archiveAbs, { force: true });
      } else {
        await writeFileAtomic(archiveAbs, pending.archive.previousContent);
      }
      for (const part of pending.documents) {
        const abs = await this.absoluteFor(part.kind);
        const current = await readText(abs, this.maxFileBytes);
        await writeFileAtomic(abs, serialize(part.documentBefore, current?.text ?? null));
      }
      this.pendingUndo = null;
      await this.refresh();
      return this.snapshot();
    });
  }

  /** Creates a missing document from its template. Existing files are never overwritten. */
  async initialize(kind: DocumentKind): Promise<ProjectSnapshot> {
    return this.serialized(async () => {
      const abs = await this.absoluteFor(kind);
      const file = this.fileFor(kind);
      if (await exists(abs)) throw conflict(`${file} already exists. Existing files are never overwritten.`, 'FILE_EXISTS');
      const content = isJsonDocumentKind(kind)
        ? serialize(createDocumentTemplate(kind), null)
        : createMarkdownTemplate(DOCUMENT_TITLES[kind]);
      await fs.mkdir(path.dirname(abs), { recursive: true });
      await writeFileAtomic(abs, content);
      await this.refresh();
      return this.snapshot();
    });
  }

  /** Resolves a project file for serving, confined to the project directory. */
  async resolveFile(relativePath: string): Promise<{ abs: string; size: number }> {
    const segments = toSegments(relativePath);
    if (segments.some((segment) => segment === '.git' || segment.startsWith('.env'))) {
      throw notFound('This path cannot be served');
    }
    const abs = await resolveInside(this.project.dir, relativePath);
    let stat;
    try {
      stat = await fs.stat(abs);
    } catch {
      throw notFound('File not found');
    }
    if (!stat.isFile()) throw notFound('File not found');
    if (stat.size > this.maxFileBytes) throw new ApiError(413, 'FILE_TOO_LARGE', 'File is too large to be served');
    return { abs, size: stat.size };
  }
}

export type HubEvent = { type: 'snapshot'; snapshot: ProjectSnapshot } | { type: 'removed' };

/** Owns one store per linked folder, the file watcher and the subscribers. */
export class ProjectHub {
  private readonly stores = new Map<string, ProjectStore>();
  private readonly listeners = new Map<string, Set<(event: HubEvent) => void>>();
  private readonly watchedDirs = new Map<string, Set<string>>();
  private readonly dirty = new Set<string>();
  private readonly rearming = new Set<string>();
  private watcher: FSWatcher | null = null;
  private timer: NodeJS.Timeout | null = null;
  private stopping = false;

  constructor(
    private readonly config: Config,
    readonly prefs: PreferenceStore,
    private readonly log: FastifyBaseLogger,
  ) {}

  async start(): Promise<void> {
    this.watcher = watch([], {
      depth: 0,
      ignoreInitial: true,
      followSymlinks: false,
      atomic: true,
      ignorePermissionErrors: true,
      // Some environments never deliver change events, for example a Windows or macOS host folder
      // mounted into a Linux container. There the files are polled instead.
      ...(this.config.watchPollMs > 0 ? { usePolling: true, interval: this.config.watchPollMs } : {}),
    });
    this.watcher.on('all', (event, changed) => this.onFileEvent(String(event), String(changed)));
    this.watcher.on('error', (error) => this.log.warn({ err: error }, 'File watcher error'));
    for (const store of this.stores.values()) await this.watchStore(store);
  }

  async stop(): Promise<void> {
    if (this.timer) clearTimeout(this.timer);
    this.timer = null;
    this.stopping = true;
    await this.watcher?.close();
    this.watcher = null;
    this.stopping = false;
  }

  private async watchStore(store: ProjectStore): Promise<void> {
    if (!this.watcher) return;
    for (const dir of new Set([path.resolve(store.project.dir), ...(await store.directories())])) {
      let projects = this.watchedDirs.get(dir);
      if (!projects) {
        projects = new Set();
        this.watchedDirs.set(dir, projects);
        this.watcher.add(dir);
      }
      projects.add(store.project.id);
    }
  }

  /**
   * A folder that is deleted and recreated loses its OS-level watch. Wait for
   * it to come back and watch it again, so live updates resume without a restart.
   */
  private async rearm(dir: string): Promise<void> {
    if (this.rearming.has(dir)) return;
    this.rearming.add(dir);
    try {
      for (let attempt = 0; attempt < 600 && !this.stopping; attempt++) {
        await new Promise((resolve) => setTimeout(resolve, 500));
        if (this.stopping) return;
        if (!(await exists(dir))) continue;
        try {
          this.watcher?.unwatch(dir);
          this.watcher?.add(dir);
        } catch (error) {
          this.log.warn({ err: error, dir }, 'Could not resume watching a folder');
        }
        for (const id of this.watchedDirs.get(dir) ?? []) this.dirty.add(id);
        void this.flush();
        return;
      }
    } finally {
      this.rearming.delete(dir);
    }
  }

  private onFileEvent(event: string, changed: string): void {
    if (event === 'unlinkDir' && this.watchedDirs.has(changed)) {
      void this.rearm(changed);
      return;
    }
    const projects = this.watchedDirs.get(path.dirname(changed));
    if (!projects || projects.size === 0) return;
    for (const id of projects) this.dirty.add(id);
    if (this.timer) clearTimeout(this.timer);
    this.timer = setTimeout(() => {
      this.timer = null;
      void this.flush();
    }, this.config.debounceMs);
  }

  /** Re-reads every project with pending file events and publishes changed snapshots. */
  async flush(): Promise<void> {
    const ids = [...this.dirty];
    this.dirty.clear();
    for (const id of ids) await this.flushProject(id);
  }

  /** Re-reads one project and publishes a new snapshot when it changed. */
  async flushProject(id: string): Promise<void> {
    this.dirty.delete(id);
    const store = this.stores.get(id);
    if (!store) return;
    try {
      if (await store.refresh()) this.broadcast(id, { type: 'snapshot', snapshot: store.snapshot() });
      // The project folder may have appeared since the last read; watch anything new inside it.
      await this.watchStore(store);
    } catch (error) {
      this.log.warn({ err: error, project: id }, 'Could not refresh project');
    }
  }

  /** Every linked project with its id and folder name. */
  list(): Array<{ id: string; name: string; path: string }> {
    return this.prefs.list().map((project) => ({ id: project.id, name: project.name, path: project.path }));
  }

  /** Returns the store for a linked project, creating it on first use. */
  async project(id: string): Promise<ProjectStore> {
    const linked = this.prefs.get(id);
    if (!linked) throw new ApiError(404, 'PROJECT_NOT_FOUND', 'This project is not linked');
    let store = this.stores.get(id);
    if (!store || store.project.dir !== linked.path) {
      store = new ProjectStore({ id, name: linked.name, dir: linked.path }, this.prefs, this.config.maxFileBytes);
      this.stores.set(id, store);
      await this.watchStore(store);
    }
    return store;
  }

  /** Links a folder. The folder's files are never modified; only the preferences file is written. */
  async link(rawPath: string): Promise<{ id: string; snapshot: ProjectSnapshot }> {
    const linked = await resolveFolder(rawPath, (id) => this.prefs.get(id)?.path);
    await this.prefs.add(linked.id, { path: linked.info.dir, name: linked.info.name, files: linked.files });
    const store = await this.project(linked.id);
    const snapshot = await store.refresh().then(() => store.snapshot());
    return { id: linked.id, snapshot };
  }

  /** Forgets a linked folder. Nothing in the folder is touched. */
  async unlink(id: string): Promise<boolean> {
    const store = this.stores.get(id);
    if (store && this.watcher) {
      for (const [dir, projects] of this.watchedDirs) {
        projects.delete(id);
        if (projects.size === 0) {
          this.watchedDirs.delete(dir);
          try {
            this.watcher.unwatch(dir);
          } catch {
            // Not watched.
          }
        }
      }
    }
    this.stores.delete(id);
    if (!(await this.prefs.remove(id))) return false;
    this.broadcast(id, { type: 'removed' });
    return true;
  }

  /** Current snapshot, re-read from disk. */
  async snapshot(id: string): Promise<ProjectSnapshot> {
    const store = await this.project(id);
    await store.refresh();
    return store.snapshot();
  }

  async write(id: string, kind: JsonDocumentKind, change: JsonChange): Promise<WriteResult> {
    const store = await this.project(id);
    const result = await store.applyChange(kind, change);
    this.broadcast(id, { type: 'snapshot', snapshot: result.snapshot });
    return result;
  }

  async writeMarkdown(id: string, kind: (typeof MARKDOWN_DOCUMENT_KINDS)[number], content: string, revision: string | null): Promise<ProjectSnapshot> {
    const store = await this.project(id);
    const snapshot = await store.replaceMarkdown(kind, content, revision);
    this.broadcast(id, { type: 'snapshot', snapshot });
    return snapshot;
  }

  async archive(id: string, kind: JsonDocumentKind, ids: string[]): Promise<ArchiveResult> {
    const store = await this.project(id);
    const result = await store.archiveItems(kind, ids);
    this.broadcast(id, { type: 'snapshot', snapshot: result.snapshot });
    return result;
  }

  async undoArchive(id: string, undoId: string): Promise<ProjectSnapshot> {
    const store = await this.project(id);
    const snapshot = await store.undoArchive(undoId);
    this.broadcast(id, { type: 'snapshot', snapshot });
    return snapshot;
  }

  async initialize(id: string, kind: DocumentKind): Promise<ProjectSnapshot> {
    const store = await this.project(id);
    const snapshot = await store.initialize(kind);
    await this.watchStore(store);
    this.broadcast(id, { type: 'snapshot', snapshot });
    return snapshot;
  }

  /** Selects an alternative file for a document type. The file must exist inside the folder. */
  async mapFile(id: string, kind: DocumentKind, relativePath: string | null): Promise<ProjectSnapshot> {
    const store = await this.project(id);
    if (relativePath !== null) {
      await store.resolveFile(relativePath);
      const expected = isJsonDocumentKind(kind) ? '.json' : '.md';
      if (path.extname(relativePath).toLowerCase() !== expected) {
        throw badRequest(`A ${DOCUMENT_FILES[kind]} document must be stored in a ${expected} file`);
      }
    }
    const changed = await this.prefs.setFile(store.project.id, kind, relativePath);
    if (!changed) return this.snapshot(id);
    await this.watchStore(store);
    const snapshot = await this.snapshot(id);
    this.broadcast(id, { type: 'snapshot', snapshot });
    return snapshot;
  }

  async resolveFile(id: string, relativePath: string): Promise<{ abs: string; size: number }> {
    const store = await this.project(id);
    return store.resolveFile(relativePath);
  }

  subscribe(id: string, listener: (event: HubEvent) => void): () => void {
    let set = this.listeners.get(id);
    if (!set) {
      set = new Set();
      this.listeners.set(id, set);
    }
    set.add(listener);
    return () => {
      set!.delete(listener);
    };
  }

  broadcast(id: string, event: HubEvent): void {
    for (const listener of this.listeners.get(id) ?? []) {
      try {
        listener(event);
      } catch (error) {
        this.log.warn({ err: error }, 'Subscriber failed');
      }
    }
  }
}
