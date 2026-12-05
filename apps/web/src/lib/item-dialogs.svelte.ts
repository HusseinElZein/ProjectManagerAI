import type { JsonDocumentKind } from '@pm/core';

/**
 * State for the create/edit dialog of one document page.
 * `open` is `undefined` when closed, `null` for a new item, else the item's ID.
 */
export function createItemDialogs(kind: JsonDocumentKind) {
  let target = $state<string | null | undefined>(undefined);
  let defaults = $state<Record<string, unknown>>({});

  function openNew(values: Record<string, unknown> = {}): void {
    defaults = values;
    target = null;
  }

  function openEdit(id: string): void {
    target = id;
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
    openNew,
    openEdit,
    close,
  };
}

export type ItemDialogs = ReturnType<typeof createItemDialogs>;
