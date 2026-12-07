/**
 * Deleting an item from the UI: removes it, then offers a short-window
 * "Undo deletion" button that puts it back in the same place, references included.
 */
import { JSON_DOCUMENT_KINDS, type Item, type JsonDocumentKind } from '@pm/core';
import { isReference } from './format.js';
import { ARCHIVE_UNDO_TOAST_MS } from './archive.js';
import { store } from './store.svelte.js';
import { toasts } from './toasts.svelte.js';

interface ClearedReference {
  kind: JsonDocumentKind;
  id: string;
  field: string;
  value: unknown;
}

/** Detaches a reactive proxy from the store so it can be kept and sent later. */
const plain = <T>(value: T): T => JSON.parse(JSON.stringify(value)) as T;

/** Deletes the item and shows the undo toast. Returns false when the write failed. */
export async function deleteItemWithUndo(kind: JsonDocumentKind, id: string, removeReferences: boolean): Promise<boolean> {
  const items = store.json(kind)?.items ?? [];
  const index = items.findIndex((item) => item.id === id);
  const original = index === -1 ? null : plain(items[index]);
  if (!original) return false;
  const after = index > 0 ? items[index - 1]?.id : undefined;

  const cleared: ClearedReference[] = [];
  if (removeReferences) {
    for (const other of JSON_DOCUMENT_KINDS) {
      const doc = store.json(other);
      for (const [field, def] of Object.entries(doc?.fields ?? {})) {
        if (def.type !== 'reference') continue;
        for (const item of doc?.items ?? []) {
          const value = item[field];
          if (item.id !== id && isReference(value) && value.document === kind && value.id === id) {
            cleared.push({ kind: other, id: item.id, field, value: plain(value) });
          }
        }
      }
    }
  }

  const result = await store.ops(kind, [{ op: 'deleteItem', id, ...(removeReferences ? { removeReferences: true } : {}) }]);
  if (!result) return false;

  toasts.push('success', `${id} deleted`, {
    durationMs: ARCHIVE_UNDO_TOAST_MS,
    action: {
      label: 'Undo deletion',
      run: () => void restore(kind, original, after, cleared),
    },
  });
  return true;
}

async function restore(kind: JsonDocumentKind, item: Item, after: string | undefined, cleared: ClearedReference[]): Promise<void> {
  const restored = await store.ops(kind, [{ op: 'createItem', item, ...(after ? { after } : {}) }]);
  if (!restored) return;
  for (const other of new Set(cleared.map((entry) => entry.kind))) {
    const operations = cleared
      .filter((entry) => entry.kind === other)
      .map((entry) => ({ op: 'setItem', id: entry.id, values: { [entry.field]: entry.value } }));
    await store.ops(other, operations);
  }
}
