<script lang="ts">
  import { dragAndDrop } from '@formkit/drag-and-drop/svelte';
  import { flip } from 'svelte/animate';
  import { fade } from 'svelte/transition';
  import { enumForField, type EnumValue, type Item, type JsonDocument, type JsonDocumentKind } from '@pm/core';
  import { store } from '../store.svelte.js';
  import { orderingOperations } from '../board-ops.js';
  import { SEMANTIC_GLYPH, fieldLabel, toneClass } from '../format.js';
  import EnumBadge from './EnumBadge.svelte';
  import FieldValue from './FieldValue.svelte';
  import Icon from './Icon.svelte';

  let {
    kind,
    onCreate,
    onCreateIn,
    onOpen,
    onEdit,
    onConfigure,
    filter = null,
  }: {
    kind: JsonDocumentKind;
    onCreate: () => void;
    /** Create an item that starts in the given column. */
    onCreateIn: (value: string) => void;
    onOpen: (id: string) => void;
    /** Open the item straight into its edit form. */
    onEdit: (id: string) => void;
    onConfigure: () => void;
    /** Show only items with this field value (used by the QA board's filters). */
    filter?: { field: string; value: string } | null;
  } = $props();

  const JSON_KINDS = ['KANBAN', 'QA_BOARD', 'TEST_CASES', 'QA_RUNS'] as const;

  const docState = $derived(store.state(kind));
  const doc = $derived(docState?.document ?? null);
  const siblings = $derived(
    Object.fromEntries(JSON_KINDS.filter((other) => other !== kind).map((other) => [other, store.json(other)])) as Record<JsonDocumentKind, JsonDocument | null>,
  );
  const groupBy = $derived(doc?.view?.groupBy ?? null);
  const resolved = $derived(doc && groupBy ? enumForField(kind, doc, groupBy, { documents: siblings }) : null);
  const visible = $derived((doc?.items ?? []).filter((item) => !filter || item[filter.field] === filter.value));
  const allIds = $derived((doc?.items ?? []).map((item) => item.id));
  const grouped = $derived(Boolean(doc && groupBy && resolved && resolved.values.length > 0));

  // Optimistic column order between a drop and the arrival of the persisted snapshot.
  let override = $state<{ revision: string | null; columns: Record<string, string[]> } | null>(null);
  const effective = $derived(override && override.revision === docState?.revision ? override.columns : {});

  function diskIds(value: string): string[] {
    return visible.filter((item) => item[groupBy ?? ''] === value).map((item) => item.id);
  }

  const columns = $derived.by(() => {
    if (!doc || !groupBy || !resolved) return [];
    return resolved.values.map((entry) => {
      const disk = diskIds(entry.value);
      const local = effective[entry.value];
      const ids = local ? [...local.filter((id) => disk.includes(id)), ...disk.filter((id) => !local.includes(id))] : disk;
      return { entry, ids, items: ids.map((id) => doc.items.find((item) => item.id === id)).filter((item): item is Item => item !== undefined) };
    });
  });

  const unassigned = $derived(
    doc && groupBy
      ? visible.filter((item) => {
          const value = item[groupBy];
          return typeof value !== 'string' || !resolved?.values.some((entry) => entry.value === value);
        })
      : [],
  );


  const cardFields = $derived.by(() => {
    const fields = doc?.fields ?? {};
    const configured = doc?.view?.cardFields;
    if (configured) return configured.filter((name) => fields[name] !== undefined);
    return Object.entries(fields)
      .filter(([, def]) => def.type === 'enum' || def.type === 'reference')
      .slice(0, 3)
      .map(([name]) => name);
  });

  const sameOrder = (a: readonly string[], b: readonly string[]) => a.length === b.length && a.every((id, index) => b[index] === id);

  /** Called by the drag-and-drop attachment with a column's new order. */
  function setColumnOrder(value: string, next: string[]) {
    const column = columns.find((candidate) => candidate.entry.value === value);
    if (!column || !doc || !groupBy || sameOrder(column.ids, next)) return;
    override = { revision: docState?.revision ?? null, columns: { ...effective, [value]: next } };
    const incoming = next.filter((id) => !column.ids.includes(id));
    // When an item left this column, the target column reports the drop; nothing to persist here.
    if (incoming.length === 0 && next.length !== column.ids.length) return;
    const operations = orderingOperations(allIds, column.ids, next, { field: groupBy, value });
    if (operations.length === 0) return;
    void store.ops(kind, operations).then(() => (override = null));
  }

  // One attachment per column, created once, so the library's listeners survive re-renders.
  const attachments = new Map<string, (element: HTMLElement) => void | (() => void)>();
  function attachmentFor(value: string) {
    let attachment = attachments.get(value);
    if (!attachment) {
      attachment = dragAndDrop(
        () => columns.find((column) => column.entry.value === value)?.ids ?? [],
        (next) => setColumnOrder(value, next as string[]),
        { group: 'board', dropZone: true, dragIgnore: 'button, a, input, select, textarea' },
      );
      attachments.set(value, attachment);
    }
    return attachment;
  }

  /**
   * The board is wider than the screen. Track the scroll position so the edge
   * fades and arrow buttons appear only when there is more to see that way.
   */
  let boardScroller: HTMLElement | undefined = $state();
  let boardAtStart = $state(true);
  let boardAtEnd = $state(false);

  function updateBoardEnds(): void {
    if (!boardScroller) return;
    boardAtStart = boardScroller.scrollLeft <= 4;
    boardAtEnd = boardScroller.scrollLeft + boardScroller.clientWidth >= boardScroller.scrollWidth - 4;
  }

  function scrollBoard(pages: number): void {
    boardScroller?.scrollBy({ left: pages * Math.max((boardScroller?.clientWidth ?? 600) - 120, 300), behavior: 'smooth' });
  }

  $effect(() => {
    // Re-check when the columns change: adding or removing columns moves the ends.
    void columns;
    if (boardScroller) updateBoardEnds();
  });

</script>

{#if !doc}
  <div class="card px-6 py-12 text-center text-muted">Nothing to show until the document is valid.</div>
{:else if !grouped}
  <div class="space-y-4">
    <div class="card flex flex-wrap items-center gap-3 border-dashed px-4 py-3">
      <Icon name="sliders" class="text-muted" />
      <div class="min-w-0 flex-1 text-sm">
        {#if !groupBy}
          This board has no grouping field. Choose an enum field to generate columns from its values.
        {:else}
          Grouping field <code class="font-mono">{groupBy}</code> is not an enum field with a definition, so columns cannot be generated.
        {/if}
      </div>
      <button class="btn btn-primary" type="button" onclick={onConfigure}>Configure board</button>
    </div>
    <ul class="grid grid-cols-1 gap-2 sm:grid-cols-2 xl:grid-cols-3" aria-label="All items">
      {#each visible as item (item.id)}
        <li class="card p-3 transition-colors duration-100 hover:border-accent/50" animate:flip={{ duration: 180 }}>
          {@render cardContent(item)}
        </li>
      {/each}
    </ul>
    <button class="btn" type="button" onclick={onCreate}><Icon name="plus" />New item</button>
  </div>
{:else}
  <div class="space-y-3">
    <div class="relative">
      <!-- Edge fades and arrow buttons: the board is wider than the screen, and it should show. -->
      {#if !boardAtStart}
        <div class="pointer-events-none absolute inset-y-0 -left-1 z-10 w-10 bg-gradient-to-r from-surface to-transparent" aria-hidden="true"></div>
      {/if}
      {#if !boardAtEnd}
        <div class="pointer-events-none absolute inset-y-0 -right-1 z-10 w-10 bg-gradient-to-l from-surface to-transparent" aria-hidden="true"></div>
      {/if}
      <!-- The arrows ride along: sticky to the top of the screen while the board is on it. -->
      <div class="pointer-events-none sticky top-20 z-20 h-0">
        {#if !boardAtStart}
          <button
            class="pointer-events-auto absolute -left-1 -translate-y-1/2 flex h-9 w-9 items-center justify-center rounded-full border border-neutral-700 bg-neutral-800/90 text-neutral-200 shadow-lg transition hover:bg-neutral-700"
            type="button"
            aria-label="Scroll the board left"
            onclick={() => scrollBoard(-1)}
          >
            <Icon name="chevron-left" />
          </button>
        {/if}
        {#if !boardAtEnd}
          <button
            class="pointer-events-auto absolute -right-1 -translate-y-1/2 flex h-9 w-9 items-center justify-center rounded-full border border-neutral-700 bg-neutral-800/90 text-neutral-200 shadow-lg transition hover:bg-neutral-700"
            type="button"
            aria-label="Scroll the board right"
            onclick={() => scrollBoard(1)}
          >
            <Icon name="chevron-right" />
          </button>
        {/if}
      </div>
      <div
        class="scroll-x -mb-2 flex gap-3 overflow-x-auto pb-3"
        role="list"
        aria-label="Board columns"
        bind:this={boardScroller}
        onscroll={updateBoardEnds}
      >
      {#each columns as column (column.entry.value)}
        {@const entry = column.entry}
        <section
          class="flex w-72 shrink-0 flex-col rounded-2xl border border-line bg-surface-2"
          role="listitem"
          aria-label="{entry.label ?? entry.value}, {column.items.length} {column.items.length === 1 ? 'item' : 'items'}"
        >
          <header class="flex items-start gap-2 px-3 pt-3 pb-1.5">
            <span class="mt-1.5 h-2 w-2 shrink-0 rounded-full {toneClass(entry.color)}" aria-hidden="true"></span>
            <div class="min-w-0 flex-1">
              <h3 class="flex items-center gap-1.5 text-sm font-medium">
                {#if entry.semantic}<span class="text-muted" aria-hidden="true">{SEMANTIC_GLYPH[entry.semantic]}</span>{/if}
                <span class="truncate">{entry.label ?? entry.value}</span>
                <span class="rounded-full bg-neutral-800 px-1.5 text-xs text-neutral-400">{column.items.length}</span>
              </h3>
              {#if entry.description}
                <p class="mt-0.5 truncate text-xs opacity-80" title={entry.description}>{entry.description}</p>
              {/if}
            </div>
          </header>
          <!-- The list stretches to fill the column, so the whole empty column is a drop target. -->
          <div class="relative flex min-h-[60px] flex-1 flex-col p-2">
            <ul class="min-h-[120px] flex-1 space-y-2" {@attach attachmentFor(entry.value)}>
              {#each column.items as item (item.id)}
                <!-- svelte-ignore a11y_no_noninteractive_element_to_interactive_role -->
                <li
                  animate:flip={{ duration: 180 }}
                  class="card group cursor-grab grab-active:cursor-grabbing select-none cursor-pointer transition-colors duration-100 hover:border-accent/50"
                  data-id={item.id}
                  tabindex="0"
                  role="button"
                  aria-label="{item.id}: {item.title}"
                  onclick={() => onOpen(item.id)}
                  onkeydown={(event) => { if (event.key === 'Enter') { event.preventDefault(); onOpen(item.id); } }}
                >
                  {@render cardContent(item)}
                </li>
              {/each}
            </ul>
            {#if column.items.length === 0}
              <p class="pointer-events-none absolute inset-x-0 top-16 text-center text-xs text-muted">Drop here</p>
            {/if}
          </div>
          <div class="px-2 pb-2">
            <button class="btn btn-ghost w-full justify-start text-xs text-muted" type="button"
              onclick={() => onCreateIn(entry.value)}>
              <Icon name="plus" size={14} />New item
            </button>
          </div>
        </section>
      {/each}

      {#if unassigned.length > 0}
        <section class="flex w-72 shrink-0 flex-col rounded-2xl border border-dashed border-line bg-surface-2" role="listitem" aria-label="Not assigned, {unassigned.length} {unassigned.length === 1 ? 'item' : 'items'}">
          <header class="px-3 pt-3 pb-1.5">
            <h3 class="flex items-center gap-1.5 text-sm font-semibold">
              <span class="truncate">No {fieldLabel(groupBy ?? '', doc.fields?.[groupBy ?? ''])}</span>
              <span class="rounded-full bg-neutral-800 px-1.5 text-xs text-neutral-400">{unassigned.length}</span>
            </h3>
            <p class="mt-0.5 text-xs text-muted">These items have no value for the grouping field.</p>
          </header>
          <div class="flex min-h-[120px] flex-1 flex-col p-2">
            <ul class="flex-1 space-y-2">
            {#each unassigned as item (item.id)}
              <!-- svelte-ignore a11y_no_noninteractive_element_to_interactive_role -->
              <li
                class="card list-none cursor-pointer transition-colors duration-100 hover:border-accent/50"
                tabindex="0"
                role="button"
                aria-label="{item.id}: {item.title}"
                onclick={() => onOpen(item.id)}
                onkeydown={(event) => { if (event.key === 'Enter') { event.preventDefault(); onOpen(item.id); } }}
              >
                {@render cardContent(item)}
              </li>
            {/each}
            </ul>
          </div>
        </section>
      {/if}
      </div>
    </div>
  </div>
{/if}

{#snippet cardContent(item: Item)}
  <div class="flex items-start gap-2 p-3">
    <div class="min-w-0 flex-1">
      <p class="break-words text-sm font-medium">{item.title}</p>
      {#if cardFields.filter((name) => name !== groupBy).length > 0}
        <div class="mt-1.5 flex flex-wrap items-center gap-1">
          {#each cardFields.filter((name) => name !== groupBy) as name (name)}
            {#if doc && item[name] !== undefined}
              {@const def = doc.fields?.[name]}
              {#if def}<FieldValue {kind} field={name} {def} value={item[name]} compact />{/if}
            {/if}
          {/each}
        </div>
      {/if}
      <p class="mt-1 font-mono text-[11px] text-muted">{item.id}</p>
    </div>
    <button
      class="btn btn-ghost h-7 px-1.5 opacity-0 group-hover:opacity-100 focus:opacity-100"
      type="button"
      title="Edit {item.id}"
      aria-label="Edit {item.id}"
      onclick={(event) => { event.stopPropagation(); onEdit(item.id); }}
    >
      <Icon name="pencil" size={14} />
    </button>
  </div>
{/snippet}
