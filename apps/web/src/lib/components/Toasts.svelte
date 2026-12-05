<script lang="ts">
  import ToastList from './ToastList.svelte';
  import { openDialogs } from '../toasts.svelte.js';
</script>

<!-- Toasts positioned in the page. Native modal dialogs live in the browser's
     top layer, above any z-index; while a dialog is open it renders its own
     toast copy inside itself, so this page copy steps aside to avoid showing
     the same toast twice. -->
{#if openDialogs.count === 0}
  <div class="pointer-events-none fixed right-4 bottom-4 z-50 w-80 max-w-[calc(100vw-2rem)]" aria-live="polite">
    <ToastList />
  </div>
{/if}
