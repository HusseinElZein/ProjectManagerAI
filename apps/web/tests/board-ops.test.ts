import { describe, expect, it } from 'vitest';
import { matchesSearch, orderingOperations, previewOrder } from '../src/lib/board-ops';

describe('orderingOperations', () => {
  it('sets the grouping value and places an item dropped into another column', () => {
    const all = ['a', 'b', 'c', 'd'];
    const ops = orderingOperations(all, ['c'], ['c', 'a'], { field: 'status', value: 'doing' });
    expect(ops).toEqual([
      { op: 'setItem', id: 'a', values: { status: 'doing' } },
      { op: 'moveItem', id: 'a', after: 'c' },
    ]);
    expect(previewOrder(all, ops)).toEqual(['b', 'c', 'a', 'd']);
  });

  it('appends to an empty column when neither neighbour exists', () => {
    expect(orderingOperations(['a'], [], ['a'], { field: 'status', value: 'todo' })).toEqual([
      { op: 'setItem', id: 'a', values: { status: 'todo' } },
      { op: 'moveItem', id: 'a' },
    ]);
  });

  it('reorders within a column by moving changed positions after their new predecessor', () => {
    const all = ['a', 'b', 'c', 'd'];
    expect(orderingOperations(all, ['a', 'b', 'c', 'd'], ['c', 'a', 'b', 'd'], null)).toEqual([
      { op: 'moveItem', id: 'c', before: 'a' },
      { op: 'moveItem', id: 'a', after: 'c' },
      { op: 'moveItem', id: 'b', after: 'a' },
    ]);
    expect(previewOrder(all, orderingOperations(all, ['a', 'b', 'c', 'd'], ['c', 'a', 'b', 'd'], null))).toEqual(['c', 'a', 'b', 'd']);
    expect(previewOrder(all, orderingOperations(all, ['a', 'b', 'c', 'd'], ['a', 'c', 'b', 'd'], null))).toEqual(['a', 'c', 'b', 'd']);
    expect(previewOrder(all, orderingOperations(all, ['a', 'b', 'c', 'd'], ['d', 'c', 'b', 'a'], null))).toEqual(['d', 'c', 'b', 'a']);
  });

  it('leaves the order alone when a drop is not a change', () => {
    expect(orderingOperations(['a', 'b'], ['a', 'b'], ['a', 'b'], { field: 'status', value: 'x' })).toEqual([]);
  });
});

describe('matchesSearch', () => {
  const fields = [
    ['status', { type: 'enum', enum: 'status' }],
    ['description', { type: 'text', markdown: true }],
    ['estimate', { type: 'number' }],
  ] as const;

  const item = { id: 'TASK-7', title: 'Fix the login flow', status: 'doing', description: 'The **API** rejects valid tokens', estimate: 3 };

  it('matches the id, the title and text such as the description', () => {
    expect(matchesSearch(item, 'task-7', fields)).toBe(true);
    expect(matchesSearch(item, 'LOGIN', fields)).toBe(true);
    expect(matchesSearch(item, 'valid tokens', fields)).toBe(true);
    expect(matchesSearch(item, 'rejects', fields)).toBe(true);
  });

  it('strips Markdown so formatting does not hide matches', () => {
    expect(matchesSearch(item, 'api rejects', fields)).toBe(true);
  });

  it('does not match unrelated queries and treats an empty query as no filter', () => {
    expect(matchesSearch(item, 'payments', fields)).toBe(false);
    expect(matchesSearch(item, '  ', fields)).toBe(true);
  });
});
