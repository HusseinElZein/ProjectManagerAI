/** Browser-side view of the server's data. Kept as plain types so the app bundle never imports server code. */
import type { DocumentKind, Issue, JsonDocument, Overview } from '@pm/core';

export interface ProjectInfo {
  id: string;
  name: string;
  /** Absolute path of the linked folder, as the server sees it. */
  path: string;
  /** Set when the folder cannot be read (moved or deleted). */
  unavailable?: string;
  documents: Partial<Record<DocumentKind, { file: string; status: string; exists: boolean }>>;
}

export interface DocumentState {
  kind: DocumentKind;
  file: string;
  canonical: boolean;
  exists: boolean;
  revision: string | null;
  status: 'ok' | 'invalid' | 'missing';
  issues: Issue[];
  error: string | null;
  document: JsonDocument | null;
  content: string | null;
  stale: boolean;
}

export interface ProjectSnapshot {
  project: string;
  name: string;
  files: Record<DocumentKind, DocumentState>;
  overview: Overview;
}

export interface ProjectPreferences {
  path: string;
  name: string;
  files: Partial<Record<DocumentKind, string>>;
}

export interface WriteResult {
  snapshot: ProjectSnapshot;
  written: DocumentKind[];
  failed: Array<{ document: DocumentKind; error: string }>;
  notes: string[];
}

export interface ArchiveWriteResult extends WriteResult {
  /** Valid for a short window after the archive; send it back to undo. */
  undoId: string | null;
}

