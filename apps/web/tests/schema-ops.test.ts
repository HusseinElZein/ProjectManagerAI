import { describe, expect, it } from 'vitest';
import type { JsonDocument } from '@pm/core';
import { documentsOf, enumDependents, enumUsage, fieldUsage, sharedEnumOptions } from '../src/lib/schema-ops';

const qaBoard: JsonDocument = {
  enums: { priority: [{ value: 'low' }, { value: 'high' }] },
  fields: { priority: { type: 'enum', enum: 'priority' } },
  items: [{ id: 'QA-1', title: 'a', priority: 'high' }],
};
const cases: JsonDocument = {
  fields: { priority: { type: 'enum', enum: 'QA_BOARD.json#priority' } },
  items: [
    { id: 'TC-1', title: 'a', priority: 'high' },
    { id: 'TC-2', title: 'b', priority: 'low' },
  ],
};

describe('schema-ops', () => {
  const documents = documentsOf((kind) => (kind === 'QA_BOARD' ? qaBoard : kind === 'TEST_CASES' ? cases : null));

  it('finds every field that depends on an enum, locally and in other documents', () => {
    expect(enumDependents(documents, 'QA_BOARD', 'priority')).toEqual([
      { kind: 'QA_BOARD', field: 'priority', local: true },
      { kind: 'TEST_CASES', field: 'priority', local: false },
    ]);
    expect(enumDependents(documents, 'TEST_CASES', 'priority')).toEqual([]);
  });

  it('counts usage of an enum value across dependent documents', () => {
    expect(enumUsage(documents, enumDependents(documents, 'QA_BOARD', 'priority'), 'high')).toBe(2);
    expect(enumUsage(documents, enumDependents(documents, 'QA_BOARD', 'priority'), 'low')).toBe(1);
    expect(enumUsage(documents, enumDependents(documents, 'QA_BOARD', 'priority'), 'critical')).toBe(0);
  });

  it('counts items that use a field and lists enums shared by other documents', () => {
    expect(fieldUsage(qaBoard, 'priority')).toBe(1);
    expect(fieldUsage(qaBoard, 'missing')).toBe(0);
    expect(sharedEnumOptions(documents, 'TEST_CASES').map((option) => option.ref)).toEqual(['QA_BOARD.json#priority']);
    expect(sharedEnumOptions(documents, 'QA_BOARD')).toEqual([]);
  });
});
