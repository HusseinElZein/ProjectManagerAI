import { describe, expect, it } from 'vitest';
import {
  validateJsonDocument,
  parseEnumReference,
  deriveOverview,
  createDocumentTemplate,
  nextItemId,
  applyOperations,
  OperationError,
  type JsonDocument,
} from '../src/index.js';

/** Nonstandard statuses and custom fields: nothing about the workflow is assumed. */
const board: JsonDocument = {
  enums: {
    stage: [
      { value: 'seed', label: 'Seedling', color: 'lime', semantic: 'active' },
      { value: 'sun', label: 'In the sun', semantic: 'completed' },
      { value: 'external', label: 'Waiting for supplier', color: 'amber', description: 'External dependency', semantic: 'blocked' },
    ],
    priority: [
      { value: 'low', label: 'Low' },
      { value: 'high', label: 'High' },
    ],
  },
  fields: {
    stage: { type: 'enum', enum: 'stage' },
    priority: { type: 'enum', enum: 'priority' },
    description: { type: 'text', markdown: true },
    estimate: { type: 'number' },
    qa: { type: 'reference' },
  },
  items: [
    { id: 'TASK-1', title: 'Review integration', stage: 'external', description: 'Waiting for **API access**.', estimate: 3 },
    { id: 'TASK-2', title: 'Ship', stage: 'sun', qa: { document: 'QA_BOARD', id: 'QA-1' } },
  ],
  view: { groupBy: 'stage', cardFields: ['priority'] },
};

const qaBoard = {
  enums: { priority: [{ value: 'low' }, { value: 'high' }] },
  fields: {},
  items: [{ id: 'QA-1', title: 'Login fails' }],
} satisfies JsonDocument;

const errors = (result: ReturnType<typeof validateJsonDocument>) =>
  result.issues.filter((issue) => issue.severity === 'error').map((issue) => `${issue.path}: ${issue.message}`);

describe('validateJsonDocument', () => {
  it('accepts a document with nonstandard statuses and custom fields', () => {
    const result = validateJsonDocument('KANBAN', board, { documents: { QA_BOARD: qaBoard } });
    expect(result.document).toEqual(board);
    expect(result.issues).toEqual([]);
  });

  it('reports unknown item fields with a precise path', () => {
    const doc = { ...board, items: [{ id: 'TASK-3', title: 'x', mystery: 1 }] };
    const messages = errors(validateJsonDocument('KANBAN', doc));
    expect(messages).toEqual([expect.stringMatching(/^\/items\/0\/mystery: unknown field "mystery"/)]);
  });

  it('reports values outside the enum with the expected values', () => {
    const doc = { ...board, items: [{ id: 'TASK-3', title: 'x', stage: 'done' }] };
    const messages = errors(validateJsonDocument('KANBAN', doc));
    expect(messages[0]).toContain('"done" is not a value of enum "stage" (expected: seed, sun, external)');
  });

  it('rejects duplicate item IDs', () => {
    const doc = { ...board, items: [
      { id: 'TASK-1', title: 'a' },
      { id: 'TASK-1', title: 'b' },
    ] };
    expect(errors(validateJsonDocument('KANBAN', doc))).toEqual(['/items/1/id: duplicate item ID "TASK-1" — IDs must be unique within the document']);
  });

  it('rejects malformed envelopes without touching the data', () => {
    expect(errors(validateJsonDocument('KANBAN', { items: [{ title: 'no id' }] }))).toEqual(['/items/0: missing required "id"']);
    expect(errors(validateJsonDocument('KANBAN', { ...board, version: 3 }))).toEqual(['/version: unknown property — it is not part of the supported format']);
    expect(errors(validateJsonDocument('KANBAN', { items: [], fields: { estimate: { type: 'formula' } } }))).toEqual([
      '/fields/estimate/type: must be one of "text", "number", "date", "enum", "reference"',
    ]);
    expect(errors(validateJsonDocument('KANBAN', { ...board, enums: { 'bad name': [] } }))).toEqual(['/enums/bad name: name must match ^[A-Za-z][A-Za-z0-9_]{0,63}$']);
  });

  it('rejects invalid field definitions', () => {
    const bare: JsonDocument = { enums: {}, items: [] };
    expect(errors(validateJsonDocument('KANBAN', { ...bare, fields: { x: { type: 'enum' } } }))).toEqual(['/fields/x: enum fields must declare "enum"']);
    expect(errors(validateJsonDocument('KANBAN', { ...bare, fields: { x: { type: 'enum', enum: 'nope' } } }))).toEqual([
      '/fields/x: enum "nope" is not defined in this document\'s "enums"',
    ]);
    expect(errors(validateJsonDocument('KANBAN', { ...bare, fields: { x: { type: 'text', enum: 'stage' } } }))).toEqual([
      '/fields/x: "enum" is only valid on enum fields',
    ]);
    expect(errors(validateJsonDocument('KANBAN', { ...bare, fields: { x: { type: 'number', markdown: true } } }))).toEqual([
      '/fields/x: "markdown" is only valid on text fields',
    ]);
  });

  it('enforces required fields and primitive types', () => {
    const doc: JsonDocument = { fields: { n: { type: 'number', required: true }, d: { type: 'date' } }, items: [{ id: 'A-1', title: 'a', d: '2026-01-31' }] };
    expect(errors(validateJsonDocument('KANBAN', doc))).toEqual(['/items/0: "n" is required']);
    expect(errors(validateJsonDocument('KANBAN', { ...doc, items: [{ id: 'A-1', title: 'a', n: '3' }] }))).toEqual(['/items/0/n: must be a finite number']);
    expect(errors(validateJsonDocument('KANBAN', { ...doc, items: [{ id: 'A-1', title: 'a', n: 1, d: '2026-01-31T10:00' }] }))).toEqual([
      expect.stringContaining('date-time with timezone'),
    ]);
    expect(validateJsonDocument('KANBAN', { ...doc, items: [{ id: 'A-1', title: 'a', n: 1, d: '2026-01-31T10:00:00+02:00' }] }).document).not.toBeNull();
  });

  it('treats a null field value as an error rather than silently dropping it', () => {
    const doc = { ...board, items: [{ id: 'TASK-3', title: 'x', estimate: null }] };
    expect(errors(validateJsonDocument('KANBAN', doc))).toEqual(['/items/0/estimate: must not be null — omit the property to leave the field empty']);
  });

  it('requires the QA Runs and Test Cases definitions', () => {
    expect(errors(validateJsonDocument('QA_RUNS', { items: [] }))).toEqual([
      '/fields/timestamp: QA_RUNS.json must declare the field "timestamp" of type date',
      '/fields/status: QA_RUNS.json must declare the field "status" of type enum',
    ]);
    expect(errors(validateJsonDocument('TEST_CASES', { items: [] }))).toEqual([
      '/fields/expectedResult: TEST_CASES.json must declare the field "expectedResult" of type text',
    ]);
  });
});

describe('enum references', () => {
  it('uses one unambiguous syntax for local and shared definitions', () => {
    expect(parseEnumReference('priority')).toEqual({ name: 'priority', document: null });
    expect(parseEnumReference('QA_BOARD.json#priority')).toEqual({ name: 'priority', document: 'QA_BOARD' });
    expect(parseEnumReference('KANBAN.json#priority')).toEqual({ name: 'priority', document: 'KANBAN' });
    expect(parseEnumReference('QA_BOARD.json#priority#x')).toBeNull();
    expect(parseEnumReference('NOT_A_DOC.json#priority')).toBeNull();
    expect(parseEnumReference('QA_BOARD.json#')).toBeNull();
  });

  const cases: JsonDocument = {
    fields: { expectedResult: { type: 'text' }, priority: { type: 'enum', enum: 'QA_BOARD.json#priority' } },
    items: [{ id: 'TC-1', title: 'Login', priority: 'high' }],
  };

  it('resolves a shared enum from the owning document', () => {
    expect(validateJsonDocument('TEST_CASES', cases, { documents: { QA_BOARD: qaBoard } }).issues).toEqual([]);
  });

  it('flags values that the shared definition does not contain', () => {
    const doc = { ...cases, items: [{ id: 'TC-1', title: 'Login', priority: 'urgent' }] };
    expect(errors(validateJsonDocument('TEST_CASES', doc, { documents: { QA_BOARD: qaBoard } }))[0]).toContain('"urgent" is not a value of enum "QA_BOARD.json#priority"');
  });

  it('reports a missing shared definition and warns when the owner cannot be read', () => {
    const doc = { ...cases, fields: { ...cases.fields, other: { type: 'enum', enum: 'QA_BOARD.json#missing' } } };
    expect(errors(validateJsonDocument('TEST_CASES', doc, { documents: { QA_BOARD: qaBoard } }))).toEqual([
      '/fields/other: "QA_BOARD.json#missing" is not defined in QA_BOARD.json',
    ]);
    const result = validateJsonDocument('TEST_CASES', cases, {});
    expect(result.document).not.toBeNull();
    expect(result.issues).toEqual([{ severity: 'warning', path: '/fields/priority', message: 'cannot check "QA_BOARD.json#priority": QA_BOARD.json is missing or invalid' }]);
  });
});

describe('references', () => {
  it('resolves references and reports broken ones as warnings that keep the data visible', () => {
    const doc = { ...board, items: [{ id: 'TASK-3', title: 'x', qa: { document: 'QA_BOARD', id: 'QA-404' } }] };
    const result = validateJsonDocument('KANBAN', doc, { documents: { QA_BOARD: qaBoard } });
    expect(result.document).toEqual(doc);
    expect(result.issues).toEqual([{ severity: 'warning', path: '/items/0/qa', message: 'broken reference: QA_BOARD.json has no item "QA-404"' }]);
    expect(errors(validateJsonDocument('KANBAN', { ...board, items: [{ id: 'TASK-3', title: 'x', qa: 'QA-1' }] }))).toEqual([
      expect.stringContaining('must be a reference like'),
    ]);
  });
});

describe('view settings', () => {
  it('warns about, but does not reject, an unusable grouping field', () => {
    const result = validateJsonDocument('KANBAN', { ...board, view: { groupBy: 'estimate', cardFields: ['ghost'] } }, { documents: { QA_BOARD: qaBoard } });
    expect(result.document).not.toBeNull();
    expect(result.issues.map((issue) => issue.message)).toEqual([
      '"estimate" is not an enum field — the board is shown ungrouped',
      '"ghost" is not a defined field',
    ]);
  });
});

describe('templates', () => {
  it('produce valid documents for every kind', () => {
    const docs = {
      KANBAN: createDocumentTemplate('KANBAN'),
      QA_BOARD: createDocumentTemplate('QA_BOARD'),
      TEST_CASES: createDocumentTemplate('TEST_CASES'),
      QA_RUNS: createDocumentTemplate('QA_RUNS'),
    };
    for (const [kind, doc] of Object.entries(docs)) {
      expect(validateJsonDocument(kind as keyof typeof docs, doc, { documents: docs }).issues).toEqual([]);
      expect(doc.items).toEqual([]);
    }
  });

  it('generate the next unused human-readable ID', () => {
    expect(nextItemId('KANBAN', [{ id: 'TASK-3' }, { id: 'TASK-12' }, { id: 'BUG-99' }])).toBe('TASK-13');
    expect(nextItemId('QA_RUNS', [])).toBe('RUN-1');
  });
});

describe('operations', () => {
  it('applies targeted edits immutably', () => {
    const { document } = applyOperations('KANBAN', board, [
      { op: 'setItem', id: 'TASK-1', values: { title: 'Renamed', estimate: null } },
      { op: 'moveItem', id: 'TASK-1', after: 'TASK-2' },
      { op: 'createItem', item: { id: 'TASK-3', title: 'New' }, after: 'TASK-2' },
    ]);
    expect(document.items.map((item) => item.id)).toEqual(['TASK-2', 'TASK-3', 'TASK-1']);
    expect(document.items[2]).toEqual({ id: 'TASK-1', title: 'Renamed', stage: 'external', description: 'Waiting for **API access**.' });
    expect(board.items[0]).toMatchObject({ title: 'Review integration', estimate: 3 });
  });

  it('refuses edits that target things that no longer exist', () => {
    expect(() => applyOperations('KANBAN', board, [{ op: 'setItem', id: 'TASK-9', values: { title: 'x' } }])).toThrow(OperationError);
    expect(() => applyOperations('KANBAN', board, [{ op: 'setItem', id: 'TASK-1', values: { nope: 1 } }])).toThrow(/has no field "nope"/);
    expect(() => applyOperations('KANBAN', board, [{ op: 'teleport', id: 'TASK-1' }])).toThrow(/Unknown operation "teleport"/);
  });

  it('updates references safely when an item is renamed or deleted', () => {
    const linked: JsonDocument = { ...qaBoard, fields: { task: { type: 'reference' } }, items: [{ id: 'QA-1', title: 'Login', task: { document: 'KANBAN', id: 'TASK-1' } }] };
    const renamed = applyOperations('KANBAN', board, [{ op: 'renameItemId', from: 'TASK-1', to: 'TASK-10' }], { documents: { QA_BOARD: linked } });
    expect(renamed.document.items[0].id).toBe('TASK-10');
    expect(renamed.effects).toEqual([{ document: 'QA_BOARD', op: { op: 'setItem', id: 'QA-1', values: { task: { document: 'KANBAN', id: 'TASK-10' } } } }]);

    expect(() => applyOperations('KANBAN', board, [{ op: 'deleteItem', id: 'TASK-1' }], { documents: { QA_BOARD: linked } })).toThrow(/referenced/);
    const removed = applyOperations('KANBAN', board, [{ op: 'deleteItem', id: 'TASK-1', removeReferences: true }], { documents: { QA_BOARD: linked } });
    expect(removed.document.items.map((item) => item.id)).toEqual(['TASK-2']);
    expect(removed.effects[0]?.op.values).toEqual({ task: null });
    expect(removed.notes[0]).toContain('Removed references to "TASK-1"');
  });

  it('requires reassignment before an in-use enum value is removed', () => {
    expect(() => applyOperations('KANBAN', board, [{ op: 'removeEnumValue', enum: 'stage', value: 'external' }])).toThrow(/is used by 1 item/);
    const result = applyOperations('KANBAN', board, [{ op: 'removeEnumValue', enum: 'stage', value: 'external', reassignTo: 'seed' }]);
    expect(result.document.items[0].stage).toBe('seed');
    expect(result.document.enums?.stage.map((entry) => entry.value)).toEqual(['seed', 'sun']);
  });

  it('propagates a shared enum change to dependent documents', () => {
    const dependent: JsonDocument = { fields: { priority: { type: 'enum', enum: 'QA_BOARD.json#priority' } }, items: [{ id: 'TC-1', title: 'x', priority: 'high' }] };
    const result = applyOperations('QA_BOARD', qaBoard, [{ op: 'renameEnumValue', enum: 'priority', from: 'high', to: 'highest' }], { documents: { TEST_CASES: dependent } });
    expect(result.effects).toEqual([{ document: 'TEST_CASES', op: { op: 'setItem', id: 'TC-1', values: { priority: 'highest' } } }]);
    expect(() => applyOperations('QA_BOARD', qaBoard, [{ op: 'deleteEnum', name: 'priority' }], { documents: { TEST_CASES: dependent } })).toThrow(/used by TEST_CASES.json field "priority"/);
  });

  it('keeps view settings consistent when fields change', () => {
    const renamed = applyOperations('KANBAN', board, [{ op: 'renameField', from: 'stage', to: 'phase' }]);
    expect(renamed.document.view?.groupBy).toBe('phase');
    expect(renamed.document.items[0].phase).toBe('external');
    expect(() => applyOperations('KANBAN', board, [{ op: 'deleteField', name: 'estimate' }, { op: 'deleteField', name: 'stage' }])).toThrow(/1 item\(s\) have a value/);
    const removed = applyOperations('KANBAN', board, [{ op: 'deleteField', name: 'stage', discardValues: true }]);
    expect(removed.document.view?.groupBy).toBeUndefined();
    expect(removed.notes[0]).toContain('Grouping by "stage" was cleared');
  });
});

describe('deriveOverview', () => {
  const overview = deriveOverview({ KANBAN: board, QA_BOARD: qaBoard, TEST_CASES: { items: [{ id: 'TC-1', title: 'a' }] }, QA_RUNS: null });

  it('counts only what the data supports', () => {
    expect(overview.tasks.total).toBe(2);
    expect(overview.tasks.groups.map((group) => [group.label, group.count])).toEqual([['Seedling', 0], ['In the sun', 1], ['Waiting for supplier', 1]]);
    expect(overview.tasks.completed).toBe(1);
    expect(overview.tasks.blocked).toBe(1);
    expect(overview.tasks.passed).toBeNull();
    expect(overview.testCases.total).toBe(1);
    expect(overview.runs.total).toBe(0);
    expect(overview.blocked.tasks).toEqual([{ document: 'KANBAN', id: 'TASK-1', title: 'Review integration' }]);
  });

  it('leaves metrics unavailable when semantics are absent', () => {
    expect(overview.qa).toMatchObject({ total: 1, grouped: false, groups: [], completed: null, blocked: null });
    expect(deriveOverview({}).semanticsAvailable).toBe(false);
    expect(overview.semanticsAvailable).toBe(true);
  });
});
