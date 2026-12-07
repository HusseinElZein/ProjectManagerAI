/**
 * Pure helpers that turn a drag-and-drop result into document operations.
 * Keeping this free of DOM and framework code makes the ordering rules testable.
 */
import type { FieldDef, Item, Operation } from '@pm/core';
import { markdownToText } from './format.js';

/**
 * Operations to persist a column's new order.
 *
 * - Items that moved in from another column get their grouping value set and
 *   are placed relative to their new neighbours.
 * - A reorder within the column moves every item whose position changed after
 *   its new predecessor. `allIds` is the order of every item in the document.
 */
export function orderingOperations(
  allIds: readonly string[],
  before: readonly string[],
  after: readonly string[],
  grouping: { field: string; value: string } | null,
): Operation[] {
  void allIds;
  const operations: Operation[] = [];
  const incoming = after.filter((id) => !before.includes(id));

  if (incoming.length > 0) {
    if (!grouping) return operations;
    for (const id of incoming) {
      operations.push({ op: 'setItem', id, values: { [grouping.field]: grouping.value } });
    }
    for (let index = 0; index < after.length; index++) {
      const id = after[index];
      if (id === undefined || !incoming.includes(id)) continue;
      const previous = index > 0 ? after[index - 1] : undefined;
      const next = index + 1 < after.length ? after[index + 1] : undefined;
      operations.push({ op: 'moveItem', id, ...(previous ? { after: previous } : next ? { before: next } : {}) });
    }
    return operations;
  }

  for (let index = 0; index < after.length; index++) {
    const id = after[index];
    if (id === undefined || before[index] === id) continue;
    const previous = index > 0 ? after[index - 1] : undefined;
    const next = index + 1 < after.length ? after[index + 1] : undefined;
    operations.push({ op: 'moveItem', id, ...(previous ? { after: previous } : next ? { before: next } : {}) });
  }
  return operations;
}

/** Applies `operations` to a list of ids, mirroring the server's `moveItem` semantics. Used to verify expectations in tests. */
export function previewOrder(allIds: readonly string[], operations: readonly Operation[]): string[] {
  const sequence = [...allIds];
  for (const operation of operations) {
    if (operation.op !== 'moveItem') continue;
    const index = sequence.indexOf(operation.id);
    if (index === -1) continue;
    const moving = sequence.splice(index, 1)[0];
    if (moving === undefined) continue;
    let position = sequence.length;
    if (operation.before !== undefined) {
      const anchor = sequence.indexOf(operation.before);
      if (anchor !== -1) position = anchor;
    }
    if (position === sequence.length && operation.after !== undefined) {
      const anchor = sequence.indexOf(operation.after);
      if (anchor !== -1) position = anchor + 1;
    }
    sequence.splice(position, 0, moving);
  }
  return sequence;
}

/**
 * True when `item` matches a board search: the query may hit the id, the
 * title, or any text such as a description. Markdown is matched as plain text.
 */
export function matchesSearch(item: Item, query: string, fields: ReadonlyArray<readonly [string, FieldDef]>): boolean {
  const needle = query.trim().toLowerCase();
  if (needle === '') return true;
  const haystack = [item.id, item.title];
  for (const [name, def] of fields) {
    const value = item[name];
    if (value === undefined || value === null) continue;
    haystack.push(def.type === 'text' && def.markdown && typeof value === 'string' ? markdownToText(value) : String(value));
  }
  return haystack.join(' ').toLowerCase().includes(needle);
}
