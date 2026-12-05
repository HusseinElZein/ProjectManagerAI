<script lang="ts">
  import { DOCUMENT_FILES, DOCUMENT_TITLES, type DocumentKind } from '@pm/core';
  import type { Snippet } from 'svelte';
  import { store } from '../store.svelte.js';
  import FileMappingDialog from './FileMappingDialog.svelte';
  import Icon from './Icon.svelte';

  let {
    kind,
    noun,
    onCreate,
    onSchema,
    children,
  }: {
    kind: DocumentKind;
    /** Singular name shown on the create button, e.g. "task". */
    noun: string;
    onCreate?: () => void;
    onSchema?: () => void;
    /** Extra controls rendered on the right. */
    children?: Snippet;
  } = $props();

  let mapping = $state(false);

  const document = $derived(store.state(kind));
</script>

<header class="flex flex-wrap items-center gap-2">
  <div class="min-w-0 flex-1">
    <h1 class="text-lg font-semibold">{DOCUMENT_TITLES[kind]}</h1>
    <button
      class="inline-flex max-w-full items-center gap-1 truncate font-mono text-xs text-muted hover:text-ink"
      type="button"
      title="Choose another file for this document"
      onclick={() => (mapping = true)}
    >
      <Icon name="file" size={12} /><span class="truncate">{document?.file ?? DOCUMENT_FILES[kind]}</span>
      {#if document && !document.canonical}<span class="badge bg-accent-soft text-accent-ink">alternative file</span>{/if}
    </button>
  </div>
  <div class="flex flex-wrap items-center gap-2">
    {@render children?.()}
    {#if onSchema}
      <button class="btn" type="button" onclick={onSchema} disabled={document?.status !== 'ok'} title="Edit fields, enums and board settings">
        <Icon name="sliders" />Schema
      </button>
    {/if}
    {#if onCreate}
      <button class="btn btn-primary" type="button" onclick={onCreate} disabled={document?.status !== 'ok'}>
        <Icon name="plus" />New {noun}
      </button>
    {/if}
  </div>
</header>

{#if mapping}
  <FileMappingDialog {kind} onClose={() => (mapping = false)} />
{/if}
