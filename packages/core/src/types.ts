/**
 * Shared domain types. Everything the server validates and the UI renders is
 * expressed with these types.
 */

export const JSON_DOCUMENT_KINDS = ['KANBAN', 'QA_BOARD', 'TEST_CASES', 'QA_RUNS'] as const;
export type JsonDocumentKind = (typeof JSON_DOCUMENT_KINDS)[number];

export const MARKDOWN_DOCUMENT_KINDS = ['AI_ARCHITECTURE_MAP', 'TECHNICAL_REPORT', 'ARCHIVE'] as const;
export type MarkdownDocumentKind = (typeof MARKDOWN_DOCUMENT_KINDS)[number];

export type DocumentKind = JsonDocumentKind | MarkdownDocumentKind;

export const ALL_DOCUMENT_KINDS: readonly DocumentKind[] = [
  ...JSON_DOCUMENT_KINDS,
  ...MARKDOWN_DOCUMENT_KINDS,
];

/** Canonical filenames. The filename doubles as the document identity used in shared enum references. */
export const DOCUMENT_FILES: Record<DocumentKind, string> = {
  KANBAN: 'KANBAN.json',
  QA_BOARD: 'QA_BOARD.json',
  TEST_CASES: 'TEST_CASES.json',
  QA_RUNS: 'QA_RUNS.json',
  AI_ARCHITECTURE_MAP: 'AI_ARCHITECTURE_MAP.md',
  TECHNICAL_REPORT: 'TECHNICAL_REPORT.md',
  ARCHIVE: 'archive.md',
};

export const DOCUMENT_TITLES: Record<DocumentKind, string> = {
  KANBAN: 'Kanban',
  QA_BOARD: 'QA Board',
  TEST_CASES: 'Test Cases',
  QA_RUNS: 'QA Runs',
  AI_ARCHITECTURE_MAP: 'AI Architecture Map',
  TECHNICAL_REPORT: 'Technical Report',
  ARCHIVE: 'Archives',
};

export const DOCUMENT_DESCRIPTIONS: Record<DocumentKind, string> = {
  KANBAN: 'Development tasks and workflow',
  QA_BOARD: 'QA work and quality overview',
  TEST_CASES: 'Test definitions and expected results',
  QA_RUNS: 'Test executions and actual results',
  AI_ARCHITECTURE_MAP: 'Architecture and dependencies',
  TECHNICAL_REPORT: 'Technical decisions, complexity and debt',
  ARCHIVE: 'Items removed from the boards through archiving',
};

export function isJsonDocumentKind(value: unknown): value is JsonDocumentKind {
  return (JSON_DOCUMENT_KINDS as readonly unknown[]).includes(value);
}

export function isDocumentKind(value: unknown): value is DocumentKind {
  return (ALL_DOCUMENT_KINDS as readonly unknown[]).includes(value);
}

/** Looks up a JSON document kind by its canonical filename (case-sensitive). */
export function kindForFile(file: string): JsonDocumentKind | undefined {
  return JSON_DOCUMENT_KINDS.find((kind) => DOCUMENT_FILES[kind] === file);
}

export const FIELD_TYPES = ['text', 'number', 'date', 'enum', 'reference'] as const;
export type FieldType = (typeof FIELD_TYPES)[number];

/**
 * Machine-readable hints for dashboards. They describe what an enum value
 * means; they never imply a workflow.
 */
export const SEMANTICS = ['completed', 'active', 'blocked', 'passed', 'failed'] as const;
export type Semantic = (typeof SEMANTICS)[number];

export interface EnumValue {
  /** Stable machine value. Items store this. */
  value: string;
  /** Display label. Defaults to the value. */
  label?: string;
  /** Palette name used for badges and columns. */
  color?: string;
  description?: string;
  semantic?: Semantic;
}

export interface FieldDef {
  type: FieldType;
  /** Enum name. Local (`priority`) or document-qualified (`QA_BOARD.json#priority`). Required for enum fields. */
  enum?: string;
  /** Restrict a reference field to one document kind. Any JSON document when omitted. */
  document?: JsonDocumentKind;
  label?: string;
  description?: string;
  required?: boolean;
  /** Text fields only: value is Markdown. */
  markdown?: boolean;
}

export interface ViewSettings {
  /** Name of an enum field. Board columns are its values. */
  groupBy?: string;
  /** Fields shown on cards. */
  cardFields?: string[];
  /** How a board is rendered: kanban columns (default) or a list per category. */
  layout?: 'kanban' | 'list';
}

/** Links to an item by document kind and ID. */
export interface Reference {
  document: JsonDocumentKind;
  id: string;
}

export interface Item {
  id: string;
  title: string;
  [field: string]: unknown;
}

export interface JsonDocument {
  enums?: Record<string, EnumValue[]>;
  fields?: Record<string, FieldDef>;
  items: Item[];
  view?: ViewSettings;
}

/** Item properties that every document has and that `fields` cannot redefine. */
export const BUILT_IN_ITEM_FIELDS = ['id', 'title'] as const;

export const ID_PATTERN = /^[A-Za-z0-9][A-Za-z0-9_.-]{0,63}$/;
export const NAME_PATTERN = /^[A-Za-z][A-Za-z0-9_]{0,63}$/;
export const ENUM_VALUE_PATTERN = /^[A-Za-z0-9][A-Za-z0-9_.-]{0,63}$/;

export function isJsonObject(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}
