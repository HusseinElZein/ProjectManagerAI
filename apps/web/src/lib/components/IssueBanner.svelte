<script lang="ts">
  import type { DocumentState } from '../types.js';
  import { DOCUMENT_FILES, type DocumentKind } from '@pm/core';

  let { state: doc }: { state: DocumentState } = $props();
  const errors = $derived(doc.issues.filter((issue) => issue.severity === 'error'));
  const warnings = $derived(doc.issues.filter((issue) => issue.severity === 'warning'));
  let open = $state(true);
</script>

{#if doc.status === 'invalid'}
  <section class="rounded-lg border border-danger/40 bg-danger-soft px-4 py-3 text-sm" role="alert" aria-live="assertive">
    <div class="flex flex-wrap items-start justify-between gap-2">
      <div class="min-w-0 flex-1">
        <p class="font-semibold text-danger">
          {DOCUMENT_FILES[doc.kind]} is not in the project file format{doc.stale ? ' — showing the last valid version' : ''}.
        </p>
        <p class="mt-1 text-muted">
          {#if doc.stale}
            The file on disk has problems, so it was not applied. The application will not edit it until it is fixed; the
            view recovers automatically once the file is valid again.
          {:else}
            The file could not be read as a valid document, so there is nothing to show yet. Fix the file in your editor
            and the view appears automatically.
          {/if}
        </p>
      </div>
      <button class="btn" type="button" onclick={() => (open = !open)} aria-expanded={open}>
        {open ? 'Hide' : 'Show'} details ({errors.length})
      </button>
    </div>
    {#if open}
      {#if doc.error}
        <p class="mt-2 font-mono text-xs">{doc.error}</p>
      {/if}
      {#if errors.length > 0}
        <ul class="mt-2 max-h-48 space-y-1 overflow-y-auto font-mono text-xs">
          {#each errors as issue (issue.path + issue.message)}
            <li><span class="font-semibold">{issue.path}</span> {issue.message}</li>
          {/each}
        </ul>
      {/if}
    {/if}
  </section>
{:else if warnings.length > 0}
  <details class="rounded-lg border border-warn/40 bg-warn-soft px-4 py-2 text-sm text-warn">
    <summary class="cursor-pointer font-semibold">
      {warnings.length} warning{warnings.length === 1 ? '' : 's'} in {DOCUMENT_FILES[doc.kind]} — data is shown as is
    </summary>
    <ul class="mt-2 max-h-40 space-y-1 overflow-y-auto font-mono text-xs">
      {#each warnings as issue (issue.path + issue.message)}
        <li><span class="font-semibold">{issue.path}</span> {issue.message}</li>
      {/each}
    </ul>
  </details>
{/if}
