import type { JsonDocumentKind } from '@pm/core';

/** Item opened from a reference; shown as a dialog over the current page instead of navigating away. */
class LinkedItem {
  current = $state<{ kind: JsonDocumentKind; id: string } | null>(null);

  open(kind: JsonDocumentKind, id: string): void {
    this.current = { kind, id };
  }

  close(): void {
    this.current = null;
  }
}

export const linkedItem = new LinkedItem();
