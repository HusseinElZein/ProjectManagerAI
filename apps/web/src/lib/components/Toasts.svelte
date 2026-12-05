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

  // The popover copy must be explicitly shown to join the top layer. It tracks
  // the toast stack: shown while any toast exists, hidden when the last one
  // is dismissed or expires.
  let popover = $state<HTMLDivElement | null>(null);
  $effect(() => {
    const hasToasts = toasts.items.length > 0;
    const element = popover;
    if (!element) return;
    if (hasToasts && !element.open) element.showPopover();
    else if (!hasToasts && element.open) element.hidePopover();
  });
</script>

<!-- Native modal dialogs live in the browser's top layer, above any z-index, so a
     fixed-position toast is hidden behind the dialog's backdrop. The popover copy
     below floats in the top layer too, so it shows above any open dialog; the
     regular fixed copy serves the page when no dialog is open. Both render the
     same store, so a toast appears in whichever surface is visible. -->
<div class="pointer-events-none fixed right-4 bottom-4 z-50 flex w-80 max-w-[calc(100vw-2rem)] flex-col gap-2" aria-live="polite">
  {#each toasts.items as toast (toast.id)}
    {@render toastItem(toast)}
  {/each}
</div>
<div bind:this={popover} popover="manual" class="pm-toast-popover pointer-events-none flex flex-col gap-2">
  {#each toasts.items as toast (toast.id)}
    {@render toastItem(toast)}
  {/each}
</div>

{#snippet toastItem(toast)}
  <div
    class="card pointer-events-auto flex items-start gap-2 px-3 py-2.5 text-sm {STYLE[toast.kind]}"
    role={toast.kind === 'error' ? 'alert' : 'status'}
    transition:fly={{ y: 8, duration: 150 }}
  >
    <span class="mt-0.5 {toast.kind === 'error' ? 'text-danger' : toast.kind === 'success' ? 'text-ok' : 'text-accent-ink'}">
      <Icon name={ICON[toast.kind]} />
    </span>
    <span class="flex-1 break-words">{toast.message}</span>
    <button class="btn btn-ghost px-1" type="button" aria-label="Dismiss notification" onclick={() => toasts.dismiss(toast.id)}>
      <Icon name="x" size={14} />
    </button>
  </div>
{/snippet}
