<script lang="ts">
  import { DOCUMENT_FILES, DOCUMENT_TITLES, isJsonDocumentKind, type DocumentKind } from '@pm/core';
  import { store } from '../store.svelte.js';
  import { notifySuccess } from '../toasts.svelte.js';
  import Icon from './Icon.svelte';
  import Modal from './Modal.svelte';

  let { kind, onClose }: { kind: DocumentKind; onClose: () => void } = $props();

  let choice = $state('');
  let custom = $state('');
  let candidates = $state<string[]>([]);
  let busy = $state(false);

  const document = $derived(store.state(kind));
  const extension = $derived(isJsonDocumentKind(kind) ? '.json' : '.md');

  $effect(() => {
    void store.candidates(kind).then((files) => (candidates = files));
  });

  async function useFile() {
    const target = custom.trim() || choice;
    if (!target) return;
    busy = true;
    const ok = await store.mapFile(kind, target);
    busy = false;
    if (ok) {
      notifySuccess(`${DOCUMENT_TITLES[kind]} now reads ${target}`);
      onClose();
    }
  }

  async function reset() {
    busy = true;
    await store.mapFile(kind, null);
    busy = false;
    onClose();
  }
</script>

<Modal title="Choose the file for {DOCUMENT_TITLES[kind]}" {onClose} width="max-w-lg">
  <div class="space-y-3 text-sm">
    <p class="text-muted">
      By default this document lives in <code class="font-mono">{DOCUMENT_FILES[kind]}</code> at the repository root
      {#if document && !document.canonical}; it currently reads <code class="font-mono">{document.file}</code>{/if}.
      Point it at another {extension} file inside this repository if yours has a different name or location.
    </p>
    <label class="label" for="pm-map-choice">Existing {extension} files</label>
    <select id="pm-map-choice" class="input font-mono text-xs" bind:value={choice} disabled={busy}>
      <option value="">Select a file…</option>
      {#each candidates as candidate (candidate)}
        <option value={candidate}>{candidate}</option>
      {/each}
    </select>
    <label class="label" for="pm-map-custom">Or enter a path relative to the repository root</label>
    <input id="pm-map-custom" class="input font-mono text-xs" placeholder="docs/{DOCUMENT_FILES[kind].toLowerCase()}" bind:value={custom} disabled={busy} />
    <p class="text-xs text-muted">
      The file must already exist. The mapping is an application preference, not part of the repository.
    </p>
  </div>
  {#snippet footer()}
    {#if document && !document.canonical}
      <button class="btn mr-auto" type="button" onclick={reset} disabled={busy}>Use default file name</button>
    {/if}
    <button class="btn" type="button" onclick={onClose} disabled={busy}>Cancel</button>
    <button class="btn btn-primary" type="button" onclick={useFile} disabled={busy || !(custom.trim() || choice)}>Use this file</button>
  {/snippet}
</Modal>
