<script lang="ts">
  import { dragAndDrop } from '@formkit/drag-and-drop/svelte';
  import { flip } from 'svelte/animate';
  import { fade } from 'svelte/transition';
  import { enumForField, type EnumValue, type Item, type JsonDocument, type JsonDocumentKind } from '@pm/core';
  import { store } from '../store.svelte.js';
  import { orderingOperations } from '../board-ops.js';
  import { SEMANTIC_GLYPH, fieldLabel, toneClass } from '../format.js';
  import type { Selection } from '../selection.svelte.js';
  import EnumBadge from './EnumBadge.svelte';
  import FieldValue from './FieldValue.svelte';
  import Icon from './Icon.svelte';

  let {
    kind,
    selection,
    onCreate,
    onCreateIn,
    onOpen,
    onConfigure,
    filter = null,
  }: {
    kind: JsonDocumentKind;
    selection: Selection;
    onCreate: () => void;
    /** Create an item that starts in the given column. */
    onCreateIn: (value: string) => void;
    onOpen: (id: string) => void;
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

  const orderedIds = $derived([...columns.flatMap((column) => column.ids), ...unassigned.map((item) => item.id)]);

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

  function handleKey(event: KeyboardEvent, id: string) {
    if (event.key === 'Enter') {
      event.preventDefault();
      onOpen(id);
    } else if (event.key === ' ') {
      event.preventDefault();
      selection.toggle(id);
    }
  }

  $effect(() => {
    selection.retain(allIds);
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
        <li class="card p-3 transition-colors duration-100 hover:border-accent/50 {selection.has(item.id) ? 'border-accent bg-accent-soft/60' : ''}" animate:flip={{ duration: 180 }}>
          {@render cardContent(item)}
        </li>
      {/each}
    </ul>
    <button class="btn" type="button" onclick={onCreate}><Icon name="plus" />New item</button>
  </div>
{:else}
  <div class="space-y-3">
    <div class="scroll-x -mb-2 flex gap-3 overflow-x-auto pb-3" role="list" aria-label="Board columns">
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
            {#if selection.size > 0 && column.items.length > 0}
              <button class="btn btn-ghost h-7 px-1.5 text-xs" type="button" title="Select every item in this column"
                onclick={() => { for (const id of column.ids) selection.ids.add(id); }}>All</button>
            {/if}
          </header>
          <div class="min-h-[60px] flex-1 space-y-2 p-2">
            <ul class="min-h-[44px] space-y-2" {@attach attachmentFor(entry.value)}>
              {#each column.items as item (item.id)}
                <!-- svelte-ignore a11y_no_noninteractive_element_to_interactive_role -->
                <li
                  animate:flip={{ duration: 180 }}
                  class="card group cursor-grab grab-active:cursor-grabbing select-none transition-colors duration-100 hover:border-accent/50 {selection.has(item.id) ? 'border-accent bg-accent-soft/60 ring-1 ring-accent' : ''}"
                  data-id={item.id}
                  tabindex="0"
                  role="button"
                  aria-pressed={selection.has(item.id)}
                  aria-label="{item.id}: {item.title}"
                  onclick={(event) => selection.click(event, item.id, orderedIds)}
                  ondblclick={() => onOpen(item.id)}
                  onkeydown={(event) => handleKey(event, item.id)}
                >
                  {@render cardContent(item)}
                </li>
              {/each}
            </ul>
            {#if column.items.length === 0}
              <p class="px-1 py-3 text-center text-xs text-muted">Drop here</p>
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
          <div class="min-h-[44px] p-2">
            <ul class="space-y-2">
            {#each unassigned as item (item.id)}
              <!-- svelte-ignore a11y_no_noninteractive_element_to_interactive_role -->
              <li
                class="card list-none cursor-pointer transition-colors duration-100 hover:border-accent/50 {selection.has(item.id) ? 'border-accent bg-accent-soft/60' : ''}"
                tabindex="0"
                role="button"
                aria-pressed={selection.has(item.id)}
                aria-label="{item.id}: {item.title}"
                onclick={(event) => selection.click(event, item.id, orderedIds)}
                ondblclick={() => onOpen(item.id)}
                onkeydown={(event) => handleKey(event, item.id)}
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
{/if}

{#snippet cardContent(item: Item)}
  <div class="flex items-start gap-2 p-3">
    <span
      class="mt-0.5 flex h-4 w-4 shrink-0 items-center justify-center rounded border text-[11px] {selection.has(item.id) ? 'border-accent bg-accent text-white dark:text-surface' : 'border-line bg-surface'}"
      aria-hidden="true">{selection.has(item.id) ? '✓' : ''}</span>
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
      title="Open {item.id}"
      aria-label="Open {item.id}"
      onclick={(event) => { event.stopPropagation(); onOpen(item.id); }}
    >
      <Icon name="pencil" size={14} />
    </button>
  </div>
{/snippet}
