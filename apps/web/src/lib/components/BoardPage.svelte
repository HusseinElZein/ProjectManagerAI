<script lang="ts">
  import { DOCUMENT_FILES, enumForField, type EnumValue, type FieldDef, type JsonDocument, type JsonDocumentKind, type Item } from '@pm/core';
  import { store } from '../store.svelte.js';
  import { router } from '../router.svelte.js';
  import { Selection } from '../selection.svelte.js';
  import { createItemDialogs } from '../item-dialogs.svelte.js';
  import { SEMANTIC_GLYPH, SEMANTIC_LABEL, fieldLabel, toneClass } from '../format.js';
  import { notifyError } from '../toasts.svelte.js';
  import Board from './Board.svelte';
  import DocumentToolbar from './DocumentToolbar.svelte';
  import IssueBanner from './IssueBanner.svelte';
  import ItemDialog from './ItemDialog.svelte';
  import MissingDocument from './MissingDocument.svelte';
  import SchemaDialog from './SchemaDialog.svelte';
  import Icon from './Icon.svelte';

  let { kind, variant, noun }: { kind: JsonDocumentKind; variant: 'kanban' | 'qa'; noun: string } = $props();

  const selection = new Selection();
  // svelte-ignore state_referenced_locally (re-created per item or document, so reading the initial value is intended)
  const dialogs = createItemDialogs(kind);
  let schemaOpen = $state(false);
  let schemaTab = $state<'fields' | 'enums' | 'view'>('fields');
  let filter = $state<{ field: string; value: string } | null>(null);

  const docState = $derived(store.state(kind));
  const doc = $derived(docState?.document ?? null);
  const groupBy = $derived(doc?.view?.groupBy ?? null);
  const summary = $derived(kind === 'KANBAN' ? store.overview?.tasks : store.overview?.qa);
  const siblings = $derived(
    Object.fromEntries(
      (['KANBAN', 'QA_BOARD', 'TEST_CASES', 'QA_RUNS'] as const).filter((other) => other !== kind).map((other) => [other, store.json(other)]),
    ) as Record<JsonDocumentKind, JsonDocument | null>,
  );

  /** Every enum field with at least one value in use; the QA page shows each as a distribution. */
  interface Distribution {
    name: string;
    def: FieldDef;
    values: EnumValue[];
    used: number;
    count: (value: string) => number;
  }

  const distributions = $derived.by(() => {
    if (!doc) return [];
    return Object.entries(doc.fields ?? {})
      .filter(([, def]) => def.type === 'enum')
      .flatMap(([name, def]) => {
        const values = enumForField(kind, doc, name, { documents: siblings })?.values ?? [];
        const used = doc.items.filter((item) => typeof item[name] === 'string').length;
        return used > 0 ? [{ name, def, values, used, count: (value: string) => doc.items.filter((item) => item[name] === value).length }] : [];
      });
  });

  /** Items whose value, in any enum field, declares the `blocked` or `failed` meaning. */
  const attention = $derived.by(() => {
    if (!doc) return [];
    const flagged: Array<{ item: Item; field: string; entry: EnumValue }> = [];
    for (const [name, def] of Object.entries(doc.fields ?? {})) {
      if (def.type !== 'enum') continue;
      const values = enumForField(kind, doc, name, { documents: siblings })?.values ?? [];
      for (const entry of values) {
        if (entry.semantic !== 'blocked' && entry.semantic !== 'failed') continue;
        for (const item of doc.items.filter((candidate) => candidate[name] === entry.value)) flagged.push({ item, field: name, entry });
      }
    }
    return flagged;
  });

  const tiles = $derived.by(() => {
    if (!summary) return [];
    const candidates: Array<{ label: string; value: number | null; glyph: string | null; tone: string }> = [
      { label: 'Active', value: summary.active, glyph: SEMANTIC_GLYPH.active, tone: 'text-accent-ink' },
      { label: 'Blocked', value: summary.blocked, glyph: SEMANTIC_GLYPH.blocked, tone: 'text-warn' },
      { label: 'Completed', value: summary.completed, glyph: SEMANTIC_GLYPH.completed, tone: 'text-ok' },
      { label: 'Passed', value: summary.passed, glyph: SEMANTIC_GLYPH.passed, tone: 'text-ok' },
      { label: 'Failed', value: summary.failed, glyph: SEMANTIC_GLYPH.failed, tone: 'text-danger' },
    ];
    return candidates.filter((candidate) => candidate.value !== null);
  });

  function toggleFilter(field: string, value: string) {
    filter = filter && filter.field === field && filter.value === value ? null : { field, value };
  }

  const filterLabel = $derived.by(() => {
    const current = filter;
    if (!current || !doc) return null;
    const entry = enumForField(kind, doc, current.field, { documents: siblings })?.values.find((candidate) => candidate.value === current.value);
    return { field: fieldLabel(current.field, doc.fields?.[current.field]), value: entry?.label ?? current.value };
  });

  function openSchema(tab: 'fields' | 'enums' | 'view') {
    schemaTab = tab;
    schemaOpen = true;
  }

  function closeDialog() {
    dialogs.close();
    if (router.item !== null) router.go(router.project, router.page);
  }

  // Opens an item linked from the overview or from another document.
  $effect(() => {
    const id = router.item;
    if (id === null || !docState || docState.status !== 'ok') return;
    if (doc?.items.some((item) => item.id === id)) dialogs.openEdit(id);
    else notifyError(`${id} was not found in ${DOCUMENT_FILES[kind]}`);
    router.go(router.project, router.page);
  });
</script>

<div class="space-y-4">
  <DocumentToolbar {kind} {noun} onCreate={() => dialogs.openNew()} onSchema={() => openSchema('fields')} />

  {#if !docState}
    <p class="text-sm text-muted">Loading…</p>
  {:else if docState.status === 'missing'}
    <MissingDocument {kind} />
  {:else}
    <IssueBanner state={docState} />

    {#if variant === 'kanban'}
      <div class="flex flex-wrap gap-2" aria-label="Summary">
        <span class="badge border border-line bg-surface px-2.5 py-1 text-sm">{summary?.total ?? 0} total</span>
        {#each tiles as tile (tile.label)}
          <span class="badge border border-line bg-surface px-2.5 py-1 text-sm" title="{tile.label}: based on enum values marked as “{tile.label.toLowerCase()}”">
            {#if tile.glyph}<span class={tile.tone} aria-hidden="true">{tile.glyph}</span>{/if}
            {tile.label} {tile.value}
          </span>
        {/each}
        {#if summary && summary.completed === null}
          <span class="badge border border-dashed border-line px-2.5 py-1 text-xs text-muted" title="Mark enum values with a meaning such as “completed” to unlock this metric">
            Completion unavailable — no meaning declared
          </span>
        {/if}
      </div>
    {:else}
      <section class="card space-y-4 p-4" aria-labelledby="pm-quality-overview">
        <div class="flex flex-wrap items-center gap-2">
          <h2 id="pm-quality-overview" class="text-sm font-semibold">Quality overview</h2>
          <span class="badge border border-line bg-surface px-2 py-0.5 text-xs">{summary?.total ?? 0} items</span>
          {#each tiles as tile (tile.label)}
            <span class="badge border border-line bg-surface px-2 py-0.5 text-xs" title="Items in values marked as “{tile.label.toLowerCase()}”">
              {#if tile.glyph}<span class={tile.tone} aria-hidden="true">{tile.glyph}</span>{/if}
              {tile.label} {tile.value}
            </span>
          {/each}
          <span class="ml-auto text-xs text-muted">Derived from your own fields and meanings. Select a value to focus the board.</span>
        </div>

        {#if distributions.length === 0}
          <p class="rounded-md border border-dashed border-line px-3 py-4 text-sm text-muted">
            Add enum fields to {DOCUMENT_FILES[kind]} and give values a meaning such as “blocked” or “failed” to see quality signals here.
          </p>
        {:else}
          <div class="grid gap-5 md:grid-cols-2 xl:grid-cols-3">
            {#each distributions as distribution (distribution.name)}
              <div>
                <h3 class="mb-1.5 text-xs font-medium text-muted">{fieldLabel(distribution.name, distribution.def)}</h3>
                <div class="flex h-3 gap-px overflow-hidden rounded-full bg-surface-3" role="img" aria-label="{fieldLabel(distribution.name, distribution.def)} distribution">
                  {#each distribution.values as entry (entry.value)}
                    {#if distribution.count(entry.value) > 0}
                      <div
                        class="{toneClass(entry.color)} {filter && filter.field === distribution.name && filter.value !== entry.value ? 'opacity-40' : ''}"
                        style="flex-grow: {distribution.count(entry.value)}"
                      ></div>
                    {/if}
                  {/each}
                </div>
                <ul class="mt-2 flex flex-wrap gap-x-3 gap-y-1 text-xs">
                  {#each distribution.values as entry (entry.value)}
                    <li>
                      <button
                        class="inline-flex items-center gap-1 rounded px-1 py-0.5 hover:bg-surface-3 {filter && filter.field === distribution.name && filter.value === entry.value ? 'bg-accent-soft text-accent-ink' : ''}"
                        type="button"
                        aria-pressed={filter?.field === distribution.name && filter.value === entry.value}
                        title="{entry.description ?? SEMANTIC_LABEL[entry.semantic ?? 'active']}"
                        onclick={() => toggleFilter(distribution.name, entry.value)}
                      >
                        {#if entry.semantic}<span aria-hidden="true">{SEMANTIC_GLYPH[entry.semantic]}</span>{/if}
                        {entry.label ?? entry.value}
                        <span class="text-muted">{distribution.count(entry.value)}</span>
                      </button>
                    </li>
                  {/each}
                </ul>
              </div>
            {/each}
          </div>
        {/if}

        {#if attention.length > 0}
          <div>
            <h3 class="mb-1.5 flex items-center gap-1.5 text-xs font-medium text-muted"><Icon name="alert" size={14} />Needs attention ({attention.length})</h3>
            <ul class="flex flex-wrap gap-1.5">
              {#each attention as flagged (flagged.item.id + flagged.field)}
                <li>
                  <button class="btn h-7 px-2 text-xs" type="button" onclick={() => dialogs.openEdit(flagged.item.id)} title="{fieldLabel(flagged.field, doc?.fields?.[flagged.field])}: {flagged.entry.label ?? flagged.entry.value}">
                    <span class={'tone tone-' + (flagged.entry.color ?? 'slate')} aria-hidden="true">{SEMANTIC_GLYPH[flagged.entry.semantic ?? 'blocked']}</span>
                    {flagged.item.id} · {flagged.item.title}
                  </button>
                </li>
              {/each}
            </ul>
          </div>
        {/if}
      </section>
    {/if}

    {#if filterLabel}
      <div class="flex items-center gap-2 text-sm">
        <span class="text-muted">Showing only items with {filterLabel.field} = <strong>{filterLabel.value}</strong></span>
        <button class="btn btn-ghost" type="button" onclick={() => (filter = null)}><Icon name="x" size={14} />Clear focus</button>
      </div>
    {/if}

    <Board
      {kind}
      {selection}
      {filter}
      onCreate={() => dialogs.openNew()}
      onCreateIn={(value) => dialogs.openNew(groupBy ? { [groupBy]: value } : {})}
      onOpen={(id) => dialogs.openEdit(id)}
      onConfigure={() => openSchema('view')}
    />
  {/if}
</div>

{#key dialogs.open}
  {#if dialogs.open !== undefined}
    <ItemDialog {kind} itemId={dialogs.open} defaults={dialogs.defaults} onClose={closeDialog} />
  {/if}
{/key}

{#if schemaOpen}
  <SchemaDialog {kind} initialTab={schemaTab} onClose={() => (schemaOpen = false)} />
{/if}
