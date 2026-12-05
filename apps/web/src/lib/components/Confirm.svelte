<script lang="ts">
  import type { Snippet } from 'svelte';
  import { notifyError } from '../toasts.svelte.js';
  import Modal from './Modal.svelte';

  let {
    title,
    message,
    details = '',
    confirmLabel = 'Confirm',
    danger = false,
    onConfirm,
    onCancel,
    children,
  }: {
    title: string;
    message: string;
    details?: string;
    confirmLabel?: string;
    danger?: boolean;
    /** Receives `busy` so extra controls can disable themselves while the confirmation runs. */
    onConfirm: () => Promise<unknown>;
    onCancel: () => void;
    children?: Snippet<[boolean]>;
  } = $props();

  let busy = $state(false);
  let error = $state<string | null>(null);

  async function confirm() {
    busy = true;
    error = null;
    try {
      await onConfirm();
    } catch (caught) {
      error = caught instanceof Error ? caught.message : String(caught);
      notifyError(error);
    } finally {
      busy = false;
    }
  }
</script>

<Modal {title} onClose={onCancel} width="max-w-lg">
  <p class="text-sm">{message}</p>
  {#if details}
    <p class="mt-2 text-sm text-muted">{details}</p>
  {/if}
  {@render children?.(busy)}
  {#if error}
    <p class="mt-3 rounded-md bg-danger-soft px-3 py-2 text-sm text-danger" role="alert">{error}</p>
  {/if}
  {#snippet footer()}
    <button class="btn" type="button" onclick={onCancel} disabled={busy}>Cancel</button>
    <button class="btn {danger ? 'btn-danger' : 'btn-primary'}" type="button" onclick={confirm} disabled={busy}>
      {confirmLabel}
    </button>
  {/snippet}
</Modal>
