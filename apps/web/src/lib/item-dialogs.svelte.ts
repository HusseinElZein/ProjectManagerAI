import type { JsonDocumentKind } from '@pm/core';

/**
 * State for the item dialog of one document page. `open` is `undefined` when
 * closed, `null` for a new item, else the item's ID. New items open in edit
 * mode; existing items open as a read-only view with an explicit Edit step.
 */
export function createItemDialogs(kind: JsonDocumentKind) {
  let target = $state<string | null | undefined>(undefined);
  let defaults = $state<Record<string, unknown>>({});
  let mode = $state<'view' | 'edit'>('view');

  function openNew(values: Record<string, unknown> = {}): void {
    defaults = values;
    target = null;
    mode = 'edit';
  }

  function openView(id: string): void {
    target = id;
    mode = 'view';
  }

  function openEdit(id: string): void {
    target = id;
    mode = 'edit';
  }

  function close(): void {
    target = undefined;
  }

  return {
    kind,
    get open() {
      return target;
    },
    get defaults() {
      return defaults;
    },
    get mode() {
      return mode;
    },
    openNew,
    openView,
    openEdit,
    close,
  };
}

export type ItemDialogs = ReturnType<typeof createItemDialogs>;
