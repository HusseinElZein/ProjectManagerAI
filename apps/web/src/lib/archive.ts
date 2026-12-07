/**
 * Archiving from the UI: one call removes the items from their document and
 * appends them to the archive file, then offers a short-window Undo button in
 * a toast.
 */
import type { JsonDocumentKind } from '@pm/core';
import { store } from './store.svelte.js';
import { toasts } from './toasts.svelte.js';

/** How long the Undo button stays on screen. The server keeps its undo state slightly longer. */
export const ARCHIVE_UNDO_TOAST_MS = 4000;

/** Archives the given items now and shows the Undo toast. Returns false when the write failed. */
export async function archiveItems(kind: JsonDocumentKind, ids: string[]): Promise<boolean> {
  if (ids.length === 0) return false;
  const result = await store.archive(kind, ids);
  if (!result || result.undoId === null) return false;
  const undoId = result.undoId;
  const message = ids.length === 1 ? `${ids[0]} archived` : `${ids.length} items archived`;
  toasts.push('success', message, {
    durationMs: ARCHIVE_UNDO_TOAST_MS,
    action: { label: 'Undo', run: () => void store.undoArchive(undoId) },
  });
  return true;
}
