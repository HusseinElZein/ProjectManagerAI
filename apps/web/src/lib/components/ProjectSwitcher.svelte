<script lang="ts">
  import { store } from '../store.svelte.js';
  import { router } from '../router.svelte.js';
  import Icon from './Icon.svelte';

  let open = $state(false);
  let root: HTMLElement | undefined = $state();

  const current = $derived(store.projects.find((project) => project.id === store.project) ?? null);

  function choose(id: string): void {
    open = false;
    if (id !== store.project) router.go(id, router.page);
  }

  // Clicking anywhere outside the switcher closes it; Escape too.
  $effect(() => {
    if (!open) return;
    const onPointerDown = (event: PointerEvent) => {
      if (root && !root.contains(event.target as Node)) open = false;
    };
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') open = false;
    };
    window.addEventListener('pointerdown', onPointerDown);
    window.addEventListener('keydown', onKeyDown);
    return () => {
      window.removeEventListener('pointerdown', onPointerDown);
      window.removeEventListener('keydown', onKeyDown);
    };
  });
</script>

<div class="relative" bind:this={root}>
  <button
    class="flex max-w-64 items-center gap-2 rounded-lg border border-neutral-800 bg-neutral-900 px-2.5 py-1.5 text-sm font-medium transition-colors hover:border-neutral-600 {open ? 'border-neutral-600' : ''}"
    type="button"
    aria-haspopup="listbox"
    aria-expanded={open}
    onclick={() => (open = !open)}
    disabled={store.projects.length === 0}
  >
    <span class="truncate">{current?.name ?? (store.projects.length === 0 ? 'No projects yet' : 'Choose a project')}</span>
    <span class="text-neutral-400"><Icon name="down" size={14} /></span>
  </button>

  {#if open}
    <ul
      class="absolute left-0 top-full z-40 mt-1.5 w-72 rounded-xl border border-neutral-800 bg-[#141417] p-1.5 shadow-[0_16px_48px_rgb(0_0_0/0.6)]"
      role="listbox"
      aria-label="Projects"
    >
      {#each store.projects as project (project.id)}
        <li>
          <button
            class="flex w-full items-center gap-2 rounded-lg px-2.5 py-2 text-left text-sm transition-colors {project.id === store.project ? 'bg-neutral-800 text-neutral-100' : 'text-neutral-300 hover:bg-neutral-800/60'}"
            type="button"
            role="option"
            aria-selected={project.id === store.project}
            onclick={() => choose(project.id)}
          >
            <span class="h-1.5 w-1.5 shrink-0 rounded-full {project.id === store.project ? 'bg-emerald-500' : 'bg-neutral-600'}" aria-hidden="true"></span>
            <span class="min-w-0 flex-1 truncate">{project.name}</span>
            {#if project.id === store.project}
              <span class="text-neutral-400"><Icon name="check" size={14} /></span>
            {/if}
          </button>
        </li>
      {/each}
      {#if store.projects.length === 0}
        <li class="px-2.5 py-2 text-sm text-muted">No projects linked yet.</li>
      {/if}
    </ul>
  {/if}
</div>
