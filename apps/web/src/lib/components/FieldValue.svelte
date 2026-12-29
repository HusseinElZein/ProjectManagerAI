<script lang="ts">
  import { DOCUMENT_FILES, enumForField, isJsonDocumentKind, type FieldDef, type JsonDocumentKind } from '@pm/core';
  import { store } from '../store.svelte.js';
  import { pageFor, router } from '../router.svelte.js';
  import { linkedItem } from '../linked-item.svelte.js';
  import { formatDate, isReference, markdownToText } from '../format.js';
  import EnumBadge from './EnumBadge.svelte';
  import MarkdownView from './MarkdownView.svelte';

  let { kind, field, def, value, compact = false }: { kind: JsonDocumentKind; field: string; def: FieldDef; value: unknown; compact?: boolean } = $props();

  const doc = $derived(store.json(kind));
  const siblings = $derived(
    Object.fromEntries(
      (['KANBAN', 'QA_BOARD', 'TEST_CASES', 'QA_RUNS'] as const).filter((other) => other !== kind).map((other) => [other, store.json(other)]),
    ) as Record<'KANBAN' | 'QA_BOARD' | 'TEST_CASES' | 'QA_RUNS', typeof doc>,
  );
  const entry = $derived(
    doc && def.type === 'enum'
      ? ((enumForField(kind, doc, field, { documents: siblings })?.values ?? []).find((candidate) => candidate.value === value) ?? null)
      : null,
  );
  const reference = $derived(def.type === 'reference' && isReference(value) && isJsonDocumentKind(value.document) ? value : null);
  const target = $derived(reference ? (store.items(reference.document).find((item) => item.id === reference.id) ?? null) : null);
</script>

{#if value === undefined || value === null || value === ''}
  <span class="text-muted">—</span>
{:else if def.type === 'enum'}
  {#if entry}
    <EnumBadge entry={entry} size="xs" />
  {:else}
    <span class="badge border border-warn/40 bg-warn-soft text-warn" title="This value is not defined in the enum">? {String(value)}</span>
  {/if}
{:else if reference}
  <a
    class="badge border border-line bg-surface-2 text-accent-ink hover:bg-accent-soft"
    href={router.href(store.project, pageFor(reference.document), reference.id)}
    onclick={(event) => {
      // A reference to another document opens over the current page; same-page links keep the normal flow.
      if (linkedItem.current === null && pageFor(reference.document) === router.page) return;
      event.preventDefault();
      linkedItem.open(reference.document as JsonDocumentKind, reference.id);
    }}
    title="{DOCUMENT_FILES[reference.document]} · {target?.title ?? 'Item not found'}"
  >{reference.id}{target ? ` · ${target.title}` : ''}</a>
{:else if def.type === 'text' && def.markdown}
  {#if compact}
    <span class="block truncate text-muted" title={markdownToText(value as string)}>{markdownToText(value as string)}</span>
  {:else}
    <MarkdownView source={value as string} documentKind={kind} />
  {/if}
{:else if def.type === 'date'}
  <time datetime={String(value)}>{formatDate(String(value))}</time>
{:else}
  <span class={compact ? 'block truncate text-muted' : 'whitespace-pre-wrap break-words'}>{String(value)}</span>
{/if}
