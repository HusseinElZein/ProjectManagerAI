import { readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import { JSON_DOCUMENT_KINDS, validateJsonDocument, type JsonDocument, type JsonDocumentKind } from '../src/index.js';

const examples = path.resolve(fileURLToPath(new URL('.', import.meta.url)), '../../../examples/demo-project');

describe('example project', () => {
  it('ships six valid documents that exercise every supported feature', () => {
    const documents = Object.fromEntries(
      JSON_DOCUMENT_KINDS.map((kind) => [kind, JSON.parse(readFileSync(path.join(examples, `${kind}.json`), 'utf8')) as JsonDocument]),
    ) as Record<JsonDocumentKind, JsonDocument>;
    for (const kind of JSON_DOCUMENT_KINDS) {
      expect(validateJsonDocument(kind, documents[kind], { documents }).issues, `${kind}.json`).toEqual([]);
    }

    const kanban = documents.KANBAN;
    const cases = documents.TEST_CASES;
    // A nonstandard workflow: no Backlog / In Progress / Done.
    expect(kanban.enums?.status.map((entry) => entry.value)).not.toEqual(expect.arrayContaining(['backlog', 'in progress', 'done']));
    // A shared enum across documents.
    expect(cases.fields?.priority.enum).toBe('QA_BOARD.json#priority');
    // Links between a defect, its test case, its run and the fix task.
    const defect = documents.QA_BOARD.items.find((item) => item.id === 'QA-1');
    expect(defect.task).toEqual({ document: 'KANBAN', id: 'TASK-4' });
    expect(defect.testCase).toEqual({ document: 'TEST_CASES', id: 'TC-2' });
    // Markdown documents contain Mermaid, wikilinks and callouts.
    for (const file of ['AI_ARCHITECTURE_MAP.md', 'TECHNICAL_REPORT.md']) {
      const source = readFileSync(path.join(examples, file), 'utf8');
      expect(source).toMatch(/```mermaid/);
      expect(source).toMatch(/\[\[[A-Z_]+\|/);
      expect(source).toMatch(/> \[!/);
    }
  });
});
