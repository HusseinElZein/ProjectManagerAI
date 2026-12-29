/**
 * Project overview derived from the structured documents. Only counts and
 * distributions that the data supports are produced: a completion figure or a
 * semantic tally is absent unless enum values declare the relevant semantics.
 */
import type { EnumValue, Item, JsonDocument, JsonDocumentKind, Semantic } from './types.js';
import { DOCUMENT_FILES } from './types.js';
import { enumForField, type SiblingDocuments } from './validate.js';

export interface ItemLink {
  document: JsonDocumentKind;
  id: string;
  title: string;
}

export interface OverviewGroup {
  value: string;
  label: string;
  color: string | null;
  semantic: Semantic | null;
  count: number;
}

export interface BoardSummary {
  document: JsonDocumentKind;
  total: number;
  /** True when `view.groupBy` names an enum field with a resolvable definition. */
  grouped: boolean;
  /** Enum field the board is grouped by, when valid. */
  groupBy: string | null;
  groups: OverviewGroup[];
  /** Items without a value for the grouping field. */
  unassigned: number;
  completed: number | null;
  active: number | null;
  blocked: number | null;
  passed: number | null;
  failed: number | null;
}

export interface Overview {
  tasks: BoardSummary;
  qa: BoardSummary;
  testCases: BoardSummary;
  runs: BoardSummary & { latestTimestamp: string | null };
  /** Items whose grouping value has the `blocked` semantic. */
  blocked: { tasks: ItemLink[]; qa: ItemLink[]; runs: ItemLink[] };
  /** True when at least one enum value anywhere declares a semantic; false means only raw counts are available. */
  semanticsAvailable: boolean;
}

function tally(values: EnumValue[] | undefined, semantic: Semantic, items: Item[], field: string): number | null {
  if (!values || !values.some((entry) => entry.semantic === semantic)) return null;
  return items.filter((item) => {
    const value = item[field];
    return typeof value === 'string' && values.some((entry) => entry.value === value && entry.semantic === semantic);
  }).length;
}

export function summarizeBoard(
  kind: JsonDocumentKind,
  doc: JsonDocument | null | undefined,
  siblings: SiblingDocuments,
): BoardSummary {
  const empty: BoardSummary = {
    document: kind,
    total: 0,
    grouped: false,
    groupBy: null,
    groups: [],
    unassigned: 0,
    completed: null,
    active: null,
    blocked: null,
    passed: null,
    failed: null,
  };
  if (!doc) return empty;
  const total = doc.items.length;
  const result: BoardSummary = { ...empty, total };
  const groupBy = doc.view?.groupBy;
  if (!groupBy) return result;
  const resolved = enumForField(kind, doc, groupBy, { documents: siblings });
  const values = resolved?.values ?? null;
  if (!resolved || !values) return result;
  result.grouped = true;
  result.groupBy = groupBy;
  result.groups = values.map((entry) => ({
    value: entry.value,
    label: entry.label ?? entry.value,
    color: entry.color ?? null,
    semantic: entry.semantic ?? null,
    count: doc.items.filter((item) => item[groupBy] === entry.value).length,
  }));
  result.unassigned = doc.items.filter((item) => !values.some((entry) => entry.value === item[groupBy])).length;
  result.completed = tally(values, 'completed', doc.items, groupBy);
  result.active = tally(values, 'active', doc.items, groupBy);
  result.blocked = tally(values, 'blocked', doc.items, groupBy);
  result.passed = tally(values, 'passed', doc.items, groupBy);
  result.failed = tally(values, 'failed', doc.items, groupBy);
  return result;
}

function blockedLinks(kind: JsonDocumentKind, doc: JsonDocument | null | undefined, siblings: SiblingDocuments): ItemLink[] {
  const groupBy = doc?.view?.groupBy;
  if (!doc || !groupBy) return [];
  const values = enumForField(kind, doc, groupBy, { documents: siblings })?.values;
  if (!values) return [];
  const blocked = new Set(values.filter((entry) => entry.semantic === 'blocked').map((entry) => entry.value));
  return doc.items
    .filter((item) => typeof item[groupBy] === 'string' && blocked.has(item[groupBy] as string))
    .map((item) => ({ document: kind, id: item.id, title: item.title }));
}

export function deriveOverview(documents: Partial<Record<JsonDocumentKind, JsonDocument | null>>): Overview {
  const tasks = summarizeBoard('KANBAN', documents.KANBAN ?? null, documents);
  const qa = summarizeBoard('QA_BOARD', documents.QA_BOARD ?? null, documents);
  const runsDoc = documents.QA_RUNS ?? null;
  const runs = summarizeBoard('QA_RUNS', runsDoc, documents);
  const timestamps = (runsDoc?.items ?? [])
    .map((item) => item.timestamp)
    .filter((value): value is string => typeof value === 'string' && !Number.isNaN(Date.parse(value)))
    .sort((a, b) => Date.parse(b) - Date.parse(a));
  let semanticsAvailable = false;
  for (const doc of Object.values(documents)) {
    for (const values of Object.values(doc?.enums ?? {})) {
      if (values.some((entry) => entry.semantic)) semanticsAvailable = true;
    }
  }
  return {
    tasks,
    qa,
    testCases: summarizeBoard('TEST_CASES', documents.TEST_CASES ?? null, documents),
    runs: { ...runs, latestTimestamp: timestamps[0] ?? null },
    blocked: {
      tasks: blockedLinks('KANBAN', documents.KANBAN ?? null, documents),
      qa: blockedLinks('QA_BOARD', documents.QA_BOARD ?? null, documents),
      runs: blockedLinks('QA_RUNS', runsDoc, documents),
    },
    semanticsAvailable,
  };
}

/** File label used by the overview to link back to source documents. */
export function documentFile(kind: JsonDocumentKind): string {
  return DOCUMENT_FILES[kind];
}
