<script lang="ts">
  import { DOCUMENT_FILES, isJsonDocumentKind, type FieldDef, type JsonDocumentKind, type Reference, type ViewSettings } from '@pm/core';
  import { store } from '../store.svelte.js';
  import { pageFor, router } from '../router.svelte.js';
  import { createItemDialogs } from '../item-dialogs.svelte.js';
  import { archiveItems } from '../archive.js';
  import { displayValue, fieldLabel, formatRelative, isReference, markdownToText } from '../format.js';
  import { documentsOf } from '../schema-ops.js';
  import { notifyError, notifySuccess } from '../toasts.svelte.js';
  import DocumentToolbar from './DocumentToolbar.svelte';
  import EnumBadge from './EnumBadge.svelte';
  import FieldValue from './FieldValue.svelte';
  import Icon from './Icon.svelte';
  import IssueBanner from './IssueBanner.svelte';
  import ItemDialog from './ItemDialog.svelte';
  import MissingDocument from './MissingDocument.svelte';
  import SchemaDialog from './SchemaDialog.svelte';

  let {
    kind,
    noun,
    plural,
    defaultSortField,
    defaultSortDirection = 1,
    timeField = null,
  }: {
    kind: JsonDocumentKind;
    /** Singular noun for buttons and messages. */
    noun: string;
    plural: string;
    defaultSortField: string;
    defaultSortDirection?: 1 | -1;
    /** Date field shown as "when", if the document defines one. */
    timeField?: string | null;
  } = $props();

  // svelte-ignore state_referenced_locally (re-created per item or document, so reading the initial value is intended)
  const dialogs = createItemDialogs(kind);
  let schemaOpen = $state(false);
  let search = $state('');
  let filters = $state<Record<string, string>>({});
  // svelte-ignore state_referenced_locally (re-created per item or document, so reading the initial value is intended)
  let sortField = $state(defaultSortField);
  // svelte-ignore state_referenced_locally (re-created per item or document, so reading the initial value is intended)
  let sortDirection = $state<number>(defaultSortDirection);
  let activeId = $state<string | null>(null);

  const docState = $derived(store.state(kind));
  const doc = $derived(docState?.document ?? null);
  const fields = $derived(Object.entries(doc?.fields ?? {}));
  const documents = $derived(documentsOf((other) => (other === kind ? doc : store.json(other))));
  const enumFilters = $derived(
    fields
      .filter(([, def]) => def.type === 'enum')
      .map(([name, def]) => {
        const options = (doc?.items ?? [])
          .map((item) => item[name])
          .filter((value, index, all): value is string => typeof value === 'string' && all.indexOf(value) === index);
        return { name, def, options };
      })
      .filter((entry) => entry.options.length > 1),
  );

  const columns = $derived.by(() => {
    const configured = doc?.view?.cardFields;
    if (configured) return configured.filter((name) => doc?.fields?.[name] !== undefined);
    return fields.filter(([, def]) => !(def.type === 'text' && def.markdown)).map(([name]) => name);
  });

  const rows = $derived.by(() => {
    if (!doc) return [];
    const query = search.trim().toLowerCase();
    const activeFilters = Object.entries(filters).filter(([, value]) => value !== '');
    const list = doc.items.filter((item) => {
      for (const [field, value] of activeFilters) if (item[field] !== value) return false;
      if (query === '') return true;
      const haystack = [item.id, item.title, ...fields.map(([name, def]) => (def.markdown ? markdownToText(String(item[name] ?? '')) : String(item[name] ?? '')))]
        .join(' ')
        .toLowerCase();
      return haystack.includes(query);
    });
    const field = sortField;
    const def = field === 'id' || field === 'title' ? undefined : doc.fields?.[field];
    const key = (item: (typeof list)[number]): string | number => {
      const value = field === 'id' ? item.id : (field === 'title' ? item.title : item[field]);
      if (def?.type === 'number' && typeof value === 'number') return value;
      if (def?.type === 'date' && typeof value === 'string') return Date.parse(value) || 0;
      return String(value ?? '');
    };
    return [...list].sort((a, b) => {
      const left = key(a);
      const right = key(b);
      const compared = typeof left === 'number' && typeof right === 'number' ? left - right : String(left).localeCompare(String(right), undefined, { numeric: true });
      return compared * sortDirection;
    });
  });

  const activeItem = $derived(activeId ? (doc?.items.find((item) => item.id === activeId) ?? null) : null);

  /** Items in other documents (or this one) that link to the active item. */
  const inbound = $derived.by(() => {
    if (!activeItem) return [];
    const result: Array<{ kind: JsonDocumentKind; id: string; title: string; field: string }> = [];
    for (const [owner, document] of Object.entries(documents) as Array<[JsonDocumentKind, typeof doc]>) {
      for (const [name, def] of Object.entries(document?.fields ?? {})) {
        if (def.type !== 'reference') continue;
        for (const item of document?.items ?? []) {
          if (item.id === activeItem.id && owner === kind) continue;
          const value = item[name];
          if (isReference(value) && value.document === kind && value.id === activeItem.id) {
            result.push({ kind: owner, id: item.id, title: item.title, field: name });
          }
        }
      }
    }
    return result;
  });

  function setSort(field: string) {
    if (sortField === field) sortDirection = -sortDirection;
    else {
      sortField = field;
      sortDirection = field === timeField || field === 'id' ? -1 : 1;
    }
  }

  function toggleColumn(name: string, checked: boolean) {
    if (!doc) return;
    const next = checked ? [...columns, name] : columns.filter((entry) => entry !== name);
    const ordered = fields.map(([field]) => field).filter((field) => next.includes(field));
    const view: ViewSettings = { ...(doc.view ?? {}), cardFields: ordered };
    void store.ops(kind, [{ op: 'setView', view }]).then((result) => {
      if (result) notifySuccess(ordered.length > 0 ? 'Columns updated' : 'Columns reset to default');
    });
  }

  function closeDialog() {
    dialogs.close();
    if (router.item !== null) router.go(router.project, router.page);
  }

  // Opens an item linked from the overview or from another document.
  $effect(() => {
    const id = router.item;
    if (id === null || !docState || docState.status !== 'ok') return;
    if (doc?.items.some((item) => item.id === id)) {
      activeId = id;
      dialogs.openView(id);
    } else notifyError(`${id} was not found in ${DOCUMENT_FILES[kind]}`);
    router.go(router.project, router.page);
  });

</script>

<div class="space-y-4">
  <DocumentToolbar {kind} {noun} onCreate={() => dialogs.openNew()} onSchema={() => (schemaOpen = true)}>
    <div class="relative">
      <Icon name="search" class="pointer-events-none absolute top-1/2 left-2.5 -translate-y-1/2 text-muted" size={14} />
      <input class="input w-56 pl-8" type="search" placeholder="Search {plural}…" bind:value={search} aria-label="Search {plural}" />
    </div>
  </DocumentToolbar>

  {#if !docState}
    <p class="text-sm text-muted">Loading…</p>
  {:else if docState.status === 'missing'}
    <MissingDocument {kind} />
  {:else}
    <IssueBanner state={docState} />

    <div class="flex flex-wrap items-center gap-2">
      {#each enumFilters as entry (entry.name)}
        <label class="flex items-center gap-1.5 text-xs text-muted">
          {fieldLabel(entry.name, entry.def)}
          <select class="input w-36 text-xs" bind:value={filters[entry.name]} aria-label="Filter by {fieldLabel(entry.name, entry.def)}">
            <option value="">All</option>
            {#each entry.options as option (option)}
              <option value={option}>{displayValue(entry.def, option)}</option>
            {/each}
          </select>
        </label>
      {/each}
      {#if Object.values(filters).some(Boolean) || search.trim() !== ''}
        <button class="btn btn-ghost text-xs" type="button" onclick={() => { filters = {}; search = ''; }}>Clear filters</button>
      {/if}
      <span class="text-xs text-muted">{rows.length} of {doc?.items.length ?? 0}</span>

      <details class="relative ml-auto">
        <summary class="btn cursor-pointer list-none"><Icon name="columns" size={14} />Columns</summary>
        <div class="card absolute right-0 z-20 mt-1 w-56 p-3">
          <p class="mb-2 text-xs text-muted">Saved in the document's view settings.</p>
          <ul class="max-h-64 space-y-1 overflow-y-auto text-sm">
            {#each fields as [name, def] (name)}
              <li>
                <label class="flex items-center gap-2">
                  <input type="checkbox" class="accent-(--color-accent)" checked={columns.includes(name)} onchange={(event) => toggleColumn(name, event.currentTarget.checked)} />
                  {fieldLabel(name, def)}
                </label>
              </li>
            {/each}
          </ul>
          {#if doc?.view?.cardFields}
            <button class="btn btn-ghost mt-2 w-full text-xs" type="button" onclick={() => doc && store.ops(kind, [{ op: 'setView', view: { ...doc.view, cardFields: undefined } }])}>
              Reset to default columns
            </button>
          {/if}
        </div>
      </details>
    </div>


    <div class="grid gap-4 xl:grid-cols-[minmax(0,1fr)_22rem]">
      <div class="card overflow-x-auto">
        {#if rows.length === 0}
          <p class="px-6 py-12 text-center text-sm text-muted">
            {#if (doc?.items.length ?? 0) === 0}
              No {plural} yet.
            {:else}
              No {plural} match the current search or filters.
            {/if}
          </p>
        {:else}
          <table class="w-full text-sm">
            <thead>
              <tr class="border-b border-line text-left text-xs text-muted">
                {#each ['id', 'title', ...columns] as name (name)}
                  <th aria-sort={sortField === name ? (sortDirection === 1 ? 'ascending' : 'descending') : 'none'}>
                    <button class="flex w-full items-center gap-1 px-3 py-2 text-left text-xs font-medium text-muted hover:text-ink" type="button" onclick={() => setSort(name)}>
                      {name === 'id' ? 'ID' : name === 'title' ? 'Title' : fieldLabel(name, doc?.fields?.[name])}
                      {#if sortField === name}<span aria-hidden="true">{sortDirection === 1 ? '↑' : '↓'}</span>{/if}
                    </button>
                  </th>
                {/each}
                <th class="w-16 px-3 py-2"><span class="sr-only">Actions</span></th>
              </tr>
            </thead>
            <tbody>
              {#each rows as item (item.id)}
                <tr
                  class="cursor-pointer border-b border-line transition-colors duration-100 hover:bg-surface-2 {activeId === item.id ? 'bg-accent-soft/50' : ''}"
                  onclick={() => { activeId = item.id; dialogs.openView(item.id); }}
                  onkeydown={(event) => { if (event.key === 'Enter') { event.preventDefault(); activeId = item.id; dialogs.openView(item.id); } }}
                  tabindex="0"
                  aria-selected={activeId === item.id}
                >
                  <td class="px-3 py-2 font-mono text-xs text-muted">{item.id}</td>
                  <td class="max-w-80 px-3 py-2 font-medium">
                    <span class="block truncate" title={item.title}>{item.title}</span>
                    {#if timeField && typeof item[timeField] === 'string'}
                      <span class="block text-xs font-normal text-muted">{formatRelative(item[timeField] as string)}</span>
                    {/if}
                  </td>
                  {#each columns as name (name)}
                    {@const def: FieldDef | undefined = doc?.fields?.[name]}
                    <td class="max-w-64 px-3 py-2">
                      {#if def}<div class="truncate"><FieldValue {kind} field={name} {def} value={item[name]} compact /></div>{/if}
                    </td>
                  {/each}
                  <td class="px-3 py-2 text-right">
                    <span class="inline-flex items-center gap-0.5">
                      <button class="btn btn-ghost px-1.5" type="button" aria-label="Edit {item.id}" title="Edit" onclick={(event) => { event.stopPropagation(); dialogs.openEdit(item.id); }}>
                        <Icon name="pencil" size={14} />
                      </button>
                      <button class="btn btn-ghost px-1.5" type="button" aria-label="Archive {item.id}" title="Archive" onclick={(event) => { event.stopPropagation(); void archiveItems(kind, [item.id]); }}>
                        <Icon name="archive" size={14} />
                      </button>
                    </span>
                  </td>
                </tr>
              {/each}
            </tbody>
          </table>
        {/if}
      </div>

      <aside class="card h-fit p-4 xl:sticky xl:top-4" aria-label="Details">
        {#if !activeItem}
          <p class="text-sm text-muted">Select a {noun} to see its details.</p>
        {:else}
          <div class="flex items-start justify-between gap-2">
            <div class="min-w-0">
              <p class="font-mono text-xs text-muted">{activeItem.id}</p>
              <h2 class="text-base font-semibold break-words">{activeItem.title}</h2>
            </div>
            <span class="flex shrink-0 items-center gap-0.5">
              <button class="btn px-2" type="button" title="Edit" aria-label="Edit {activeItem.id}" onclick={() => dialogs.openEdit(activeItem.id)}><Icon name="pencil" size={14} /></button>
              <button class="btn px-2" type="button" title="Archive" aria-label="Archive {activeItem.id}" onclick={() => void archiveItems(kind, [activeItem.id])}><Icon name="archive" size={14} /></button>
            </span>
          </div>
          <dl class="mt-3 space-y-3">
            {#each fields as [name, def] (name)}
              {#if activeItem[name] !== undefined && activeItem[name] !== ''}
                <div>
                  <dt class="text-xs font-medium text-muted">{fieldLabel(name, def)}</dt>
                  <dd class="mt-0.5 text-sm"><FieldValue {kind} field={name} {def} value={activeItem[name]} /></dd>
                </div>
              {/if}
            {/each}
          </dl>
          {#if inbound.length > 0}
            <div class="mt-4 border-t border-line pt-3">
              <h3 class="mb-1.5 flex items-center gap-1 text-xs font-medium text-muted"><Icon name="link" size={12} />Referenced by</h3>
              <ul class="space-y-1 text-sm">
                {#each inbound as link (link.kind + link.id + link.field)}
                  <li>
                    <a class="text-accent-ink hover:underline" href={router.href(store.project, pageFor(link.kind), link.id)}>
                      {link.id} · {link.title} <span class="text-xs text-muted">({DOCUMENT_FILES[link.kind]})</span>
                    </a>
                  </li>
                {/each}
              </ul>
            </div>
          {/if}
          <p class="mt-4 text-xs text-muted">Tip: click a row to open it; the pencil opens the edit form directly.</p>
        {/if}
      </aside>
    </div>
  {/if}
</div>

{#key dialogs.open}
  {#if dialogs.open !== undefined}
    <ItemDialog {kind} itemId={dialogs.open} defaults={dialogs.defaults} mode={dialogs.mode} onClose={closeDialog} />
  {/if}
{/key}

{#if schemaOpen}
  <SchemaDialog {kind} onClose={() => (schemaOpen = false)} />
{/if}
