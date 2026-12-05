<script module>
  // One page lock per open overlay: dialogs stack (Projects → Setup guide → Confirm),
  // so the document unlocks only when the last one closes.
  let overlayCount = 0;

  function lockPage(): () => void {
    if (overlayCount === 0) document.documentElement.style.overflow = 'hidden';
    overlayCount += 1;
    return () => {
      overlayCount -= 1;
      if (overlayCount === 0) document.documentElement.style.overflow = '';
    };
  }
</script>

<script lang="ts">
  import { onMount } from 'svelte';
  import type { Snippet } from 'svelte';
  import Icon from './Icon.svelte';
  import ToastList from './ToastList.svelte';
  import { openDialogs } from '../toasts.svelte.js';

  let {
    title,
    onClose,
    width = 'max-w-2xl',
    children,
    footer,
  }: { title: string; onClose: () => void; width?: string; children?: Snippet; footer?: Snippet } = $props();

  let dialog: HTMLDialogElement | undefined = $state();

  // When the component itself unmounts (e.g. ItemDialog swaps its view modal for
  // the edit modal), the cleanup closes this dialog. That close is not the user
  // closing it, so the onclose handler is detached first — otherwise the old
  // modal's teardown would close the freshly opened one.
  let reporting = true;

  // A native modal dialog traps focus and makes the rest inert; it does not stop
  // the wheel from scrolling the page behind it, so the page is locked here.
  onMount(() => {
    dialog?.showModal();
    const unlock = lockPage();
    openDialogs.count += 1;
    return () => {
      reporting = false;
      unlock();
      openDialogs.count -= 1;
      try {
        dialog?.close();
      } catch {
        // Already detached.
      }
    };
  });
</script>

<dialog
  bind:this={dialog}
  class="pm-dialog {width} max-h-[88vh] w-[calc(100vw-2rem)] rounded-2xl p-0 text-ink"
  aria-label={title}
  onclose={() => { if (reporting) onClose(); }}
>
  <div class="flex max-h-[88vh] flex-col">
    <header class="flex items-center justify-between gap-4 border-b px-5 py-3.5">
      <h2 class="truncate text-[15px] font-semibold tracking-tight">{title}</h2>
      <button class="btn btn-ghost px-2" type="button" onclick={() => dialog?.close()} aria-label="Close dialog">
        <Icon name="x" />
      </button>
    </header>
    <div class="min-h-0 overflow-y-auto px-5 py-5">
      {@render children?.()}
    </div>
    {#if footer}
      <footer class="flex flex-wrap items-center justify-end gap-2 border-t px-5 py-3">
        {@render footer()}
      </footer>
    {/if}
    <!-- Toasts shown inside the dialog: the dialog lives in the browser's top
         layer, so a page-level toast would be hidden behind its backdrop. -->
    <div class="pointer-events-none absolute right-4 bottom-4 z-10 w-80 max-w-[calc(100vw-2rem)]">
      <ToastList />
    </div>
  </div>
</dialog>

<style>
  .pm-dialog[open] {
    animation: pm-dialog-in 0.16s ease-out;
  }
  @keyframes pm-dialog-in {
    from {
      opacity: 0;
      transform: translateY(10px) scale(0.98);
    }
    to {
      opacity: 1;
      transform: none;
    }
  }
</style>
