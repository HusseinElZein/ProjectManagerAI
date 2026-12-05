import { SvelteSet } from 'svelte/reactivity';

/** Multi-item selection shared by boards and lists. Supports single, additive and range selection. */
export class Selection {
  readonly ids = new SvelteSet<string>();
  anchor = $state<string | null>(null);

  get size(): number {
    return this.ids.size;
  }

  has(id: string): boolean {
    return this.ids.has(id);
  }

  toggle(id: string): void {
    if (this.ids.has(id)) this.ids.delete(id);
    else this.ids.add(id);
    this.anchor = id;
  }

  /** Applies a click: plain, additive (Ctrl/Cmd/Shift) or range (Shift within an ordered list). */
  click(event: MouseEvent, id: string, order?: readonly string[]): void {
    if (event.shiftKey && this.anchor && order) {
      const from = order.indexOf(this.anchor);
      const to = order.indexOf(id);
      if (from !== -1 && to !== -1) {
        if (!event.ctrlKey && !event.metaKey) this.ids.clear();
        for (const between of order.slice(Math.min(from, to), Math.max(from, to) + 1)) this.ids.add(between);
        return;
      }
    }
    if (event.ctrlKey || event.metaKey || event.shiftKey) {
      this.toggle(id);
      return;
    }
    this.ids.clear();
    this.ids.add(id);
    this.anchor = id;
  }

  /** Keeps only items that still exist. */
  retain(existing: readonly string[]): void {
    const allowed = new Set(existing);
    for (const id of [...this.ids]) if (!allowed.has(id)) this.ids.delete(id);
  }

  clear(): void {
    this.ids.clear();
    this.anchor = null;
  }
}
