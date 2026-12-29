<script lang="ts">
  import { dragAndDrop } from '@formkit/drag-and-drop/svelte';
  import { flip } from 'svelte/animate';
  import { enumForField, type EnumValue, type Item, type JsonDocument, type JsonDocumentKind, type Operation } from '@pm/core';
  import { store } from '../store.svelte.js';
  import { matchesSearch, orderingOperations } from '../board-ops.js';
  import { SEMANTIC_GLYPH, fieldLabel, toneClass } from '../format.js';
  import FieldValue from './FieldValue.svelte';
  import Icon from './Icon.svelte';
  import Reveal from './Reveal.svelte';

  let {
    kind,
    onCreate,
    onCreateIn,
    onOpen,
    onEdit,
    onArchive,
    onConfigure,
    filter = null,
    search = '',
  }: {
    kind: JsonDocumentKind;
    onCreate: () => void;
    /** Create an item that starts in the given column. */
    onCreateIn: (value: string) => void;
    onOpen: (id: string) => void;
    /** Open the item straight into its edit form. */
    onEdit: (id: string) => void;
    /** Archive the item right away (with an Undo toast). */
    onArchive: (id: string) => void;
    onConfigure: () => void;
    /** Show only items with this field value (used by the QA board's filters). */
    filter?: { field: string; value: string } | null;
    /** Free-text search across id, title and field values such as the description. */
    search?: string;
  } = $props();

  const JSON_KINDS = ['KANBAN', 'QA_BOARD', 'TEST_CASES', 'QA_RUNS'] as const;

  const docState = $derived(store.state(kind));
  const doc = $derived(docState?.document ?? null);
  const siblings = $derived(
    Object.fromEntries(JSON_KINDS.filter((other) => other !== kind).map((other) => [other, store.json(other)])) as Record<JsonDocumentKind, JsonDocument | null>,
  );
  const groupBy = $derived(doc?.view?.groupBy ?? null);
  const resolved = $derived(doc && groupBy ? enumForField(kind, doc, groupBy, { documents: siblings }) : null);
  const fields = $derived(Object.entries(doc?.fields ?? {}));
  const visible = $derived(
    (doc?.items ?? []).filter(
      (item) => (!filter || item[filter.field] === filter.value) && matchesSearch(item, search, fields),
    ),
  );
  const allIds = $derived((doc?.items ?? []).map((item) => item.id));
  const grouped = $derived(Boolean(doc && groupBy && resolved && resolved.values.length > 0));
  const layout = $derived(doc?.view?.layout === 'list' ? 'list' : 'kanban');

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

  /** The board as sections for the list layout: one per grouping value, then unassigned items. */
  interface ListSection {
    key: string;
    label: string;
    value: string | null;
    entry: EnumValue | null;
    items: Item[];
  }

  const listSections = $derived.by<ListSection[]>(() => {
    if (layout !== 'list') return [];
    if (!grouped) return [{ key: 'all', label: 'All items', value: null, entry: null, items: visible }];
    const sections: ListSection[] = columns.map((column) => ({
      key: column.entry.value,
      label: column.entry.label ?? column.entry.value,
      value: column.entry.value,
      entry: column.entry,
      items: column.items,
    }));
    if (unassigned.length > 0) {
      sections.push({
        key: '__unassigned',
        label: `No ${fieldLabel(groupBy ?? '', doc?.fields?.[groupBy ?? ''])}`,
        value: null,
        entry: null,
        items: unassigned,
      });
    }
    return sections;
  });

  // Folded categories of the list layout, remembered per project and board in
  // localStorage so a reload keeps them without writing view state into the files.
  let folded = $state<Record<string, boolean>>({});
  let foldedKey = $state('');

  const foldStorageKey = $derived(`${store.project ?? ''}:${kind}`);

  $effect(() => {
    if (foldedKey === foldStorageKey) return;
    foldedKey = foldStorageKey;
    try {
      const stored = JSON.parse(localStorage.getItem(`pm-folded:${foldStorageKey}`) ?? '[]') as unknown;
      folded = Object.fromEntries(
        (Array.isArray(stored) ? stored.filter((entry): entry is string => typeof entry === 'string') : []).map((entry) => [entry, true]),
      );
    } catch {
      folded = {};
    }
  });

  function toggleFold(key: string) {
    const next = { ...folded, [key]: folded[key] !== true };
    folded = next;
    try {
      localStorage.setItem(`pm-folded:${foldStorageKey}`, JSON.stringify(Object.keys(next).filter((entry) => next[entry])));
    } catch {
      // Storage unavailable (private mode); the folds stay for this page view only.
    }
  }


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

  /**
   * Called by the drag-and-drop attachment with a column's new order. `value`
   * is null for the unassigned section: items dropped there lose their
   * grouping value, items dragged out of it gain one like anywhere else.
   */
  function setColumnOrder(value: string | null, next: string[]) {
    const current = value === null ? unassigned.map((item) => item.id) : (columns.find((candidate) => candidate.entry.value === value)?.ids ?? []);
    if (!doc || !groupBy || sameOrder(current, next)) return;
    override = { revision: docState?.revision ?? null, columns: { ...effective, [value ?? '__unassigned']: next } };
    const incoming = next.filter((id) => !current.includes(id));
    // When an item left this column, the target column reports the drop; nothing to persist here.
    if (incoming.length === 0 && next.length !== current.length) return;
    const operations: Operation[] = [];
    if (value === null) {
      // Items dropped into the unassigned section lose their grouping value.
      for (let index = 0; index < next.length; index++) {
        const id = next[index];
        if (id === undefined || !incoming.includes(id)) continue;
        const previous = index > 0 ? next[index - 1] : undefined;
        const following = index + 1 < next.length ? next[index + 1] : undefined;
        operations.push({ op: 'setItem', id, values: { [groupBy]: null } });
        operations.push({ op: 'moveItem', id, ...(previous ? { after: previous } : following ? { before: following } : {}) });
      }
      // A pure reorder within the section keeps its item order.
      if (incoming.length === 0) {
        for (const operation of orderingOperations(allIds, current, next, null)) operations.push(operation);
      }
    } else {
      for (const operation of orderingOperations(allIds, current, next, { field: groupBy, value })) operations.push(operation);
    }
    if (operations.length === 0) return;
    void store.ops(kind, operations).then(() => (override = null));
  }

  // One attachment per column, created once, so the library's listeners survive re-renders.
  const attachments = new Map<string, (element: HTMLElement) => void | (() => void)>();
  function attachmentFor(value: string | null) {
    const key = value ?? '__unassigned';
    let attachment = attachments.get(key);
    if (!attachment) {
      attachment = dragAndDrop(
        () => (value === null ? unassigned.map((item) => item.id) : (columns.find((column) => column.entry.value === value)?.ids ?? [])),
        (next) => setColumnOrder(value, next as string[]),
        { group: 'board', dropZone: true, dragIgnore: 'button, a, input, select, textarea' },
      );
      attachments.set(key, attachment);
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

{#snippet itemFields(item: Item)}
  {#each cardFields.filter((name) => name !== groupBy) as name (name)}
    {#if doc && item[name] !== undefined}
      {@const def = doc.fields?.[name]}
      {#if def}<FieldValue {kind} field={name} {def} value={item[name]} compact />{/if}
    {/if}
  {/each}
{/snippet}

{#snippet rowButtons(item: Item)}
  <button
    class="btn btn-ghost px-1.5"
    type="button"
    title="Edit {item.id}"
    aria-label="Edit {item.id}"
    onclick={(event) => { event.stopPropagation(); onEdit(item.id); }}
  >
    <Icon name="pencil" size={14} />
  </button>
  <button
    class="btn btn-ghost px-1.5"
    type="button"
    title="Archive {item.id}"
    aria-label="Archive {item.id}"
    onclick={(event) => { event.stopPropagation(); onArchive(item.id); }}
  >
    <Icon name="archive" size={14} />
  </button>
{/snippet}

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
    {#if layout === 'list'}
      <section class="card overflow-hidden" aria-label="All items">
        <ul class="divide-y divide-line">
          {#each visible as item (item.id)}
            <!-- svelte-ignore a11y_no_noninteractive_element_to_interactive_role -->
            <li
              class="flex cursor-pointer items-center gap-3 px-3 py-2 transition-colors duration-100 hover:bg-surface-2"
              role="button"
              tabindex="0"
              aria-label="{item.id}: {item.title}"
              onclick={() => onOpen(item.id)}
              onkeydown={(event) => { if (event.key === 'Enter') { event.preventDefault(); onOpen(item.id); } }}
            >
              <span class="w-20 shrink-0 font-mono text-[11px] text-muted">{item.id}</span>
              <span class="min-w-0 flex-1 truncate text-sm font-medium" title={item.title}>{item.title}</span>
              <span class="hidden shrink-0 flex-wrap items-center gap-1 sm:flex">{@render itemFields(item)}</span>
              <span class="flex shrink-0 items-center">{@render rowButtons(item)}</span>
            </li>
          {/each}
          {#if visible.length === 0}
            <li class="px-3 py-3 text-xs text-muted">No items.</li>
          {/if}
        </ul>
      </section>
    {:else}
      <ul class="grid grid-cols-1 gap-2 sm:grid-cols-2 xl:grid-cols-3" aria-label="All items">
        {#each visible as item (item.id)}
          <li class="card group p-3 transition-colors duration-100 hover:border-accent/50" animate:flip={{ duration: 180 }}>
            {@render cardContent(item)}
          </li>
        {/each}
      </ul>
    {/if}
    <button class="btn" type="button" onclick={onCreate}><Icon name="plus" />New item</button>
  </div>
{:else if layout === 'list'}
  <!-- The board as a list, still divided by the grouping values, with the same actions per item. -->
  <div class="space-y-4">
    {#each listSections as section (section.key)}
      <section class="card overflow-hidden" aria-label="{section.label}, {section.items.length} {section.items.length === 1 ? 'item' : 'items'}">
        <header class="flex flex-wrap items-center gap-2 border-b border-line bg-surface-2 px-3 py-2">
          <button
            class="flex min-w-0 shrink-0 items-center gap-2 text-left"
            type="button"
            onclick={() => toggleFold(section.key)}
            aria-expanded={folded[section.key] !== true}
            title={folded[section.key] === true ? `Expand ${section.label}` : `Collapse ${section.label}`}
          >
            <Icon name="down" size={14} class="shrink-0 text-muted transition-transform duration-150 {folded[section.key] === true ? '-rotate-90' : ''}" />
            {#if section.entry}
              <span class="h-2 w-2 shrink-0 rounded-full {toneClass(section.entry.color)}" aria-hidden="true"></span>
              {#if section.entry.semantic}<span class="text-muted" aria-hidden="true">{SEMANTIC_GLYPH[section.entry.semantic]}</span>{/if}
            {/if}
            <h3 class="text-sm font-medium">{section.label}</h3>
            <span class="rounded-full bg-neutral-800 px-1.5 text-xs text-neutral-400">{section.items.length}</span>
          </button>
          {#if section.entry?.description}
            <Reveal text={section.entry.description} class="flex-1 text-xs opacity-80" />
          {/if}
          {#if section.value !== null}
            <button class="btn btn-ghost ml-auto px-2 text-xs text-muted" type="button" title="New item" aria-label="New item in {section.label}" onclick={() => onCreateIn(section.value!)}>
              <Icon name="plus" size={14} />
            </button>
          {/if}
        </header>
        <!-- Kept mounted while folded so the drag attachment survives fold/unfold cycles. -->
        <div hidden={folded[section.key] === true}>
          <!-- The same drag-and-drop as the kanban columns: dragging a row into another section changes its category. -->
          <ul class="min-h-[36px] divide-y divide-line" {@attach attachmentFor(section.value)}>
            {#each section.items as item (item.id)}
              <!-- svelte-ignore a11y_no_noninteractive_element_to_interactive_role -->
              <li
                animate:flip={{ duration: 180 }}
                class="flex cursor-grab grab-active:cursor-grabbing select-none cursor-pointer items-center gap-3 px-3 py-2 transition-colors duration-100 hover:bg-surface-2"
                role="button"
                tabindex="0"
                aria-label="{item.id}: {item.title}"
                onclick={() => onOpen(item.id)}
                onkeydown={(event) => { if (event.key === 'Enter') { event.preventDefault(); onOpen(item.id); } }}
              >
                <span class="w-20 shrink-0 font-mono text-[11px] text-muted">{item.id}</span>
                <span class="min-w-0 flex-1 truncate text-sm font-medium" title={item.title}>{item.title}</span>
                <span class="hidden shrink-0 flex-wrap items-center gap-1 sm:flex">{@render itemFields(item)}</span>
                <span class="flex shrink-0 items-center">{@render rowButtons(item)}</span>
              </li>
            {/each}
          </ul>
          {#if section.items.length === 0}
          <p class="px-3 py-3 text-xs text-muted">
            {#if section.value === null}
              Nothing here yet — drag a row here to clear its grouping value.
            {:else}
              Nothing here yet — drag a row here to make it {section.label}, or use the + button.
            {/if}
          </p>
          {/if}
        </div>
      </section>
    {/each}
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
            class="pointer-events-auto absolute -left-1 top-24 flex h-9 w-9 items-center justify-center rounded-full border border-neutral-700 bg-neutral-800/90 text-neutral-200 shadow-lg transition hover:bg-neutral-700"
            type="button"
            aria-label="Scroll the board left"
            onclick={() => scrollBoard(-1)}
          >
            <Icon name="chevron-left" />
          </button>
        {/if}
        {#if !boardAtEnd}
          <button
            class="pointer-events-auto absolute -right-1 top-24 flex h-9 w-9 items-center justify-center rounded-full border border-neutral-700 bg-neutral-800/90 text-neutral-200 shadow-lg transition hover:bg-neutral-700"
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
                <Reveal text={entry.label ?? entry.value} class="flex-1" />
                <span class="rounded-full bg-neutral-800 px-1.5 text-xs text-neutral-400">{column.items.length}</span>
              </h3>
              {#if entry.description}
                <Reveal text={entry.description} class="mt-0.5 text-xs opacity-80" />
              {/if}
            </div>
            <button class="btn btn-ghost shrink-0 px-2 text-xs text-muted" type="button" title="New item" aria-label="New item in {entry.label ?? entry.value}" onclick={() => onCreateIn(entry.value)}>
              <Icon name="plus" size={14} />
            </button>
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
            <ul class="flex-1 space-y-2" {@attach attachmentFor(null)}>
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
          {@render itemFields(item)}
        </div>
      {/if}
      <p class="mt-1 font-mono text-[11px] text-muted">{item.id}</p>
    </div>
    <span class="flex shrink-0 items-center gap-0.5">
      <button
        class="btn btn-ghost h-7 px-1.5 opacity-0 group-hover:opacity-100 focus:opacity-100"
        type="button"
        title="Edit {item.id}"
        aria-label="Edit {item.id}"
        onclick={(event) => { event.stopPropagation(); onEdit(item.id); }}
      >
        <Icon name="pencil" size={14} />
      </button>
      <button
        class="btn btn-ghost h-7 px-1.5 opacity-0 group-hover:opacity-100 focus:opacity-100"
        type="button"
        title="Archive {item.id}"
        aria-label="Archive {item.id}"
        onclick={(event) => { event.stopPropagation(); onArchive(item.id); }}
      >
        <Icon name="archive" size={14} />
      </button>
    </span>
  </div>
{/snippet}
