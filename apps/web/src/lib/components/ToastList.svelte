<script lang="ts">
  import { toasts } from '../toasts.svelte.js';
  import { fly } from 'svelte/transition';
  import Icon from './Icon.svelte';

  const ICON = { info: 'info', error: 'alert', success: 'check' } as const;
  const STYLE = {
    info: 'border-neutral-700',
    error: 'border-danger/50',
    success: 'border-ok/50',
  };
</script>

<!-- The toast stack itself. Rendered position-fixed by Toasts for the page, and
     absolutely inside dialogs (which live in the browser's top layer, above any
     page z-index — a fixed toast would hide behind the dialog's backdrop). -->
<div class="flex flex-col gap-2">
  {#each toasts.items as toast (toast.id)}
    <div
      class="card pointer-events-auto flex items-start gap-2 px-3 py-2.5 text-sm {STYLE[toast.kind]}"
      role={toast.kind === 'error' ? 'alert' : 'status'}
      transition:fly={{ y: 8, duration: 150 }}
    >
      <span class="mt-0.5 {toast.kind === 'error' ? 'text-danger' : toast.kind === 'success' ? 'text-ok' : 'text-accent-ink'}">
        <Icon name={ICON[toast.kind]} />
      </span>
      <span class="flex-1 break-words">{toast.message}</span>
      {#if toast.action}
        <button
          class="btn btn-primary h-7 shrink-0 px-2 text-xs"
          type="button"
          onclick={() => {
            toast.action?.run();
            toasts.dismiss(toast.id);
          }}
        >{toast.action.label}</button>
      {/if}
      <button class="btn btn-ghost px-1" type="button" aria-label="Dismiss notification" onclick={() => toasts.dismiss(toast.id)}>
        <Icon name="x" size={14} />
      </button>
    </div>
  {/each}
</div>
