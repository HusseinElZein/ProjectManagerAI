<script lang="ts">
  import { ApiError, api, errorMessage } from '../api.js';
  import Icon from './Icon.svelte';
  import Modal from './Modal.svelte';

  let {
    initialPath = '',
    onChoose,
    onClose,
  }: { initialPath?: string; onChoose: (path: string) => void; onClose: () => void } = $props();

  interface DirEntry {
    name: string;
    path: string;
  }
  interface Listing {
    path: string | null;
    parent: string | null;
    entries: DirEntry[];
  }

  let listing = $state<Listing | null>(null);
  let loading = $state(false);
  let error = $state<string | null>(null);
  /** Parent of the folder that failed to open; the escape hatch when a listed folder has vanished. */
  let errorParent = $state<string | null>(null);

  async function open(target?: string, listRoots = false) {
    loading = true;
    error = null;
    errorParent = null;
    try {
      const params = new URLSearchParams();
      if (listRoots) params.set('roots', '1');
      else if (target) params.set('path', target);
      listing = await api<Listing>('GET', `/api/fs${params.size > 0 ? `?${params}` : ''}`);
    } catch (caught) {
      error = errorMessage(caught);
      errorParent = caught instanceof ApiError && caught.details && typeof caught.details === 'object' && 'parent' in caught.details ? String((caught.details as { parent: unknown }).parent ?? '') || null : null;
    } finally {
      loading = false;
    }
  }

  // svelte-ignore state_referenced_locally (the starting point is deliberately the initial prop value)
  void open(initialPath.trim() === '' ? undefined : initialPath);

  function choose() {
    if (listing?.path) onChoose(listing.path);
  }
</script>

<Modal title="Choose a folder" {onClose} width="max-w-2xl">
  <div class="space-y-3">
    <div class="flex items-center gap-2">
      <button class="btn btn-ghost px-2" type="button" disabled={!listing?.parent || loading} onclick={() => void open(listing!.parent!)} aria-label="Up one level">
        <Icon name="up" />
      </button>
      <code class="min-w-0 flex-1 truncate rounded-lg border border-neutral-800 bg-neutral-900 px-2.5 py-1.5 font-mono text-xs text-neutral-200" title={listing?.path ?? ''}>
        {listing?.path ?? 'This computer'}
      </code>
      <button class="btn btn-ghost px-2" type="button" onclick={() => void open(undefined, true)} disabled={loading} title="All drives / starting points">
        <Icon name="refresh" />
      </button>
    </div>

    {#if error}
      <p class="rounded-lg border border-danger/40 bg-danger-soft px-3 py-2 text-sm text-danger" role="alert">
        {error}
        <button class="ml-2 underline" type="button" onclick={() => void open(errorParent ?? undefined)}>Go up one level</button>
      </p>
    {/if}

    <ul class="max-h-80 min-h-40 overflow-y-auto rounded-xl border border-neutral-800/80" aria-label="Folders">
      {#if loading}
        <li class="px-4 py-6 text-center text-sm text-muted">Loading…</li>
      {:else if listing !== null && listing.entries.length === 0}
        <li class="px-4 py-6 text-center text-sm text-muted">No subfolders here.</li>
      {:else if listing !== null}
        {#each listing.entries as entry (entry.path)}
          <li>
            <button
              class="flex w-full items-center gap-2.5 px-3 py-1.5 text-left text-sm transition-colors hover:bg-neutral-800/70"
              type="button"
              onclick={() => void open(entry.path)}
            >
              <span class="text-muted"><Icon name="board" size={14} /></span>
              <span class="truncate">{entry.name}</span>
            </button>
          </li>
        {/each}
      {/if}
    </ul>

    <p class="text-xs text-muted">
      Open the folder that holds the project files, then press <strong>Use this folder</strong>. You can always type a
      path instead.
    </p>
  </div>

  {#snippet footer()}
    <button class="btn" type="button" onclick={onClose}>Cancel</button>
    <button class="btn btn-primary" type="button" disabled={!listing?.path || loading} onclick={choose}>Use this folder</button>
  {/snippet}
</Modal>
