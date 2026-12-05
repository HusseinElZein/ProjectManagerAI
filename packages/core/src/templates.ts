/**
 * Starting content for a missing structured document. Templates only provide
 * a sensible schema; they contain no items. Everything in them is ordinary
 * data that AI and human editors may change or delete.
 */
import type { JsonDocument, JsonDocumentKind } from './types.js';

const PRIORITY = [
  { value: 'low', label: 'Low', color: 'slate' },
  { value: 'medium', label: 'Medium', color: 'sky' },
  { value: 'high', label: 'High', color: 'amber' },
];

const TEMPLATES: Record<JsonDocumentKind, JsonDocument> = {
  KANBAN: {
    enums: {
      status: [
        { value: 'todo', label: 'To do', color: 'slate', semantic: 'active' },
        { value: 'doing', label: 'In progress', color: 'blue', semantic: 'active' },
        { value: 'blocked', label: 'Blocked', color: 'rose', semantic: 'blocked' },
        { value: 'done', label: 'Done', color: 'emerald', semantic: 'completed' },
      ],
      priority: PRIORITY,
    },
    fields: {
      status: { type: 'enum', enum: 'status', label: 'Status' },
      priority: { type: 'enum', enum: 'priority', label: 'Priority' },
      description: { type: 'text', markdown: true, label: 'Description' },
      qa: { type: 'reference', label: 'QA record' },
    },
    items: [],
    view: {
      groupBy: 'status',
      cardFields: ['priority'],
    },
  },
  QA_BOARD: {
    enums: {
      status: [
        { value: 'open', label: 'Open', color: 'rose', semantic: 'active' },
        { value: 'investigating', label: 'Investigating', color: 'amber', semantic: 'active' },
        { value: 'waiting', label: 'Waiting', color: 'orange', semantic: 'blocked' },
        { value: 'fixed', label: 'Fixed', color: 'sky', semantic: 'active' },
        { value: 'verified', label: 'Verified', color: 'emerald', semantic: 'completed' },
      ],
      severity: [
        { value: 'low', label: 'Low', color: 'slate' },
        { value: 'minor', label: 'Minor', color: 'sky' },
        { value: 'major', label: 'Major', color: 'amber' },
        { value: 'critical', label: 'Critical', color: 'rose' },
      ],
      category: [
        { value: 'functional', label: 'Functional', color: 'violet' },
        { value: 'regression', label: 'Regression', color: 'cyan' },
        { value: 'performance', label: 'Performance', color: 'indigo' },
        { value: 'usability', label: 'Usability', color: 'pink' },
      ],
      priority: PRIORITY,
    },
    fields: {
      status: { type: 'enum', enum: 'status', label: 'Status' },
      severity: { type: 'enum', enum: 'severity', label: 'Severity' },
      category: { type: 'enum', enum: 'category', label: 'Category' },
      summary: { type: 'text', markdown: true, label: 'Summary' },
      testCase: { type: 'reference', document: 'TEST_CASES', label: 'Test case' },
      run: { type: 'reference', document: 'QA_RUNS', label: 'Run' },
      task: { type: 'reference', document: 'KANBAN', label: 'Task' },
    },
    items: [],
    view: {
      groupBy: 'status',
      cardFields: ['severity', 'category'],
    },
  },
  TEST_CASES: {
    enums: {
      category: [
        { value: 'functional', label: 'Functional', color: 'violet' },
        { value: 'regression', label: 'Regression', color: 'cyan' },
        { value: 'performance', label: 'Performance', color: 'indigo' },
        { value: 'usability', label: 'Usability', color: 'pink' },
      ],
    },
    fields: {
      expectedResult: { type: 'text', markdown: true, label: 'Expected result', required: true },
      preconditions: { type: 'text', markdown: true, label: 'Preconditions' },
      steps: { type: 'text', markdown: true, label: 'Steps' },
      environment: { type: 'text', label: 'Environment' },
      category: { type: 'enum', enum: 'category', label: 'Category' },
      priority: { type: 'enum', enum: 'QA_BOARD.json#priority', label: 'Priority' },
      task: { type: 'reference', document: 'KANBAN', label: 'Task' },
    },
    items: [],
    view: {},
  },
  QA_RUNS: {
    enums: {
      status: [
        { value: 'passed', label: 'Passed', color: 'emerald', semantic: 'passed' },
        { value: 'failed', label: 'Failed', color: 'rose', semantic: 'failed' },
        { value: 'blocked', label: 'Blocked', color: 'orange', semantic: 'blocked' },
        { value: 'skipped', label: 'Skipped', color: 'slate' },
      ],
    },
    fields: {
      timestamp: { type: 'date', label: 'Timestamp', required: true },
      status: { type: 'enum', enum: 'status', label: 'Status', required: true },
      notes: { type: 'text', markdown: true, label: 'Notes' },
      actualResult: { type: 'text', markdown: true, label: 'Actual result' },
      errors: { type: 'text', markdown: true, label: 'Errors' },
      environment: { type: 'text', label: 'Environment' },
      testCase: { type: 'reference', document: 'TEST_CASES', label: 'Test case' },
      task: { type: 'reference', document: 'KANBAN', label: 'Task' },
    },
    items: [],
    view: {},
  },
};

/** A fresh copy of the starting document for a kind. */
export function createDocumentTemplate(kind: JsonDocumentKind): JsonDocument {
  return structuredClone(TEMPLATES[kind]);
}

export const ID_PREFIXES: Record<JsonDocumentKind, string> = {
  KANBAN: 'TASK',
  QA_BOARD: 'QA',
  TEST_CASES: 'TC',
  QA_RUNS: 'RUN',
} as const;

/** The next unused human-readable ID such as `TASK-7`. */
export function nextItemId(kind: JsonDocumentKind, items: ReadonlyArray<{ id: string }>): string {
  const prefix = `${ID_PREFIXES[kind]}-`;
  let highest = 0;
  for (const item of items) {
    const match = /^(\d+)$/.exec(item.id.slice(prefix.length));
    if (item.id.startsWith(prefix) && match) highest = Math.max(highest, Number(match[1]));
  }
  return `${prefix}${highest + 1}`;
}

/** Empty Markdown document shown as the source when initializing a narrative document. */
export function createMarkdownTemplate(title: string): string {
  return `# ${title}\n\n`;
}
