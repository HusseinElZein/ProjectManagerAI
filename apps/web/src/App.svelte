<script lang="ts">
  import { onMount } from 'svelte';
  import { PAGES, router } from './lib/router.svelte.js';
  import { store } from './lib/store.svelte.js';
  import { markdownDrafts } from './lib/markdown-drafts.svelte.js';
  import BoardPage from './lib/components/BoardPage.svelte';
  import ListPage from './lib/components/ListPage.svelte';
  import MarkdownPage from './lib/components/MarkdownPage.svelte';
  import OverviewPage from './lib/components/OverviewPage.svelte';
  import ProjectsDialog from './lib/components/ProjectsDialog.svelte';
  import ProjectSwitcher from './lib/components/ProjectSwitcher.svelte';
  import SetupGuide from './lib/components/SetupGuide.svelte';
  import Toasts from './lib/components/Toasts.svelte';
  import ItemDialog from './lib/components/ItemDialog.svelte';
  import { linkedItem } from './lib/linked-item.svelte.js';
  import Icon from './lib/components/Icon.svelte';
  import type { DocumentKind } from '@pm/core';

  let projectsOpen = $state(false);
  let guideOpen = $state(false);
  let projectsLoaded = $state(false);

  onMount(() => {
    void store.loadProjects().then(() => (projectsLoaded = true));
  });

  // Keep the URL pointing at a project that exists: fall back to the first linked one.
  // This waits for the list, otherwise a deep link would look unknown on first load and be discarded.
  $effect(() => {
    if (!projectsLoaded) return;
    const current = router.project;
    if (current !== null && store.projects.some((project) => project.id === current)) return;
    router.go(store.projects[0]?.id ?? null, current === null ? 'overview' : router.page);
  });

  // Load the project named in the URL. Tracked separately so a refreshed project list never reloads the page.
  let openedFor: string | null | undefined = undefined;
  $effect(() => {
    const project = router.project;
    if (project === openedFor) return;
    openedFor = project;
    if (project === null) store.open(null);
    else void store.open(project);
  });

  // Opens the projects dialog from the empty state.
  function switchProject(): void {
    projectsOpen = true;
  }

  function statusDot(kind: DocumentKind): string {
    const status = store.state(kind)?.status;
    return status === 'ok' ? 'bg-emerald-500' : status === 'invalid' ? 'bg-red-500' : 'border border-neutral-600';
  }

  const connectionLabel = $derived(store.connection === 'open' ? 'Live' : store.connection === 'connecting' ? 'Connecting…' : 'Reconnecting…');
</script>

<div class="flex min-h-screen flex-col md:flex-row">
  <a href="#main" class="sr-only focus:not-sr-only focus:absolute focus:z-50 focus:bg-surface focus:px-3 focus:py-2">Skip to content</a>

  <aside class="shrink-0 bg-surface md:sticky md:top-0 md:h-screen md:overflow-y-auto md:border-r md:border-line" aria-label="Project and navigation">
    <div class="flex h-14 items-center gap-2.5 px-4">
      <span class="flex h-7 w-7 items-center justify-center rounded-lg bg-neutral-100 text-black"><Icon name="board" /></span>
      <span class="hidden text-sm font-semibold tracking-tight md:block">Project Manager</span>
    </div>

    <nav aria-label="Documents">
      <ul class="flex overflow-x-auto px-2 pb-1 md:flex-col md:gap-0.5 md:py-1">
        {#each PAGES as page (page.id)}
          <li class="shrink-0">
            <a
              href={router.href(store.project ?? router.project, page.id)}
              class="flex items-center gap-2.5 whitespace-nowrap border-b-2 px-3 py-2 text-sm md:rounded-lg md:border-b-0 {router.page === page.id ? 'border-white font-medium text-neutral-100 md:bg-neutral-800' : 'border-transparent text-neutral-400 hover:bg-neutral-900 hover:text-neutral-100'}"
              aria-current={router.page === page.id ? 'page' : undefined}
            >
              <span class="h-1.5 w-1.5 shrink-0 rounded-full {page.kind === null || store.project === null ? 'bg-transparent' : statusDot(page.kind)}" aria-hidden="true"></span>
              {page.label}
              {#if page.kind !== null && store.project !== null && markdownDrafts.get(store.project, page.kind) !== null}
                <span class="text-xs text-amber-400" title="Unsaved edits" aria-label="Unsaved edits">●</span>
              {/if}
            </a>
          </li>
        {/each}
      </ul>
    </nav>
  </aside>

  <div class="min-w-0 flex-1">
    <header class="sticky top-0 z-30 flex h-14 items-center gap-3 border-b border-line bg-surface/90 px-4 backdrop-blur">
      <ProjectSwitcher />

      {#if store.project !== null}
        <span class="hidden items-center gap-1.5 text-xs text-neutral-400 sm:flex" role="status">
          <span class="h-1.5 w-1.5 rounded-full {store.connection === 'open' ? 'bg-emerald-500' : store.connection === 'connecting' ? 'bg-amber-400' : 'bg-neutral-500'}" aria-hidden="true"></span>
          {connectionLabel}
        </span>
      {/if}

      <button class="btn ml-auto bg-neutral-800" type="button" onclick={() => (projectsOpen = true)} aria-haspopup="dialog">
        <Icon name="columns" />Projects
      </button>
    </header>

    <main id="main" class="mx-auto max-w-[1600px] space-y-5 p-4 md:p-6">
      {#if store.error}
        <section class="card p-8 text-center" role="alert">
          <h1 class="text-base font-semibold">This project cannot be opened</h1>
          <p class="mt-1 text-sm text-muted">{store.error}</p>
          <p class="mt-4 text-sm"><button class="btn btn-primary" type="button" onclick={() => (projectsOpen = true)}>Open projects</button></p>
        </section>
      {:else if store.project === null && projectsLoaded}
        <section class="card p-10 text-center" role="status">
          <span class="mx-auto flex h-12 w-12 items-center justify-center rounded-2xl bg-neutral-800 text-neutral-300"><Icon name="board" size={22} /></span>
          <h1 class="mt-4 text-lg font-semibold tracking-tight">Link a folder to get started</h1>
          <p class="mx-auto mt-2 max-w-md text-sm text-muted">
            Point the app at a repository or any folder. It finds the project files in it and remembers the folder for next time.
            Nothing is copied and no files are changed.
          </p>
          <button class="btn btn-primary mt-5" type="button" onclick={() => (projectsOpen = true)}><Icon name="plus" />Link a folder</button>
          <p class="mt-3"><button class="btn btn-ghost text-xs" type="button" onclick={() => (guideOpen = true)}><Icon name="info" size={14} />How do I set up a project?</button></p>
        </section>
      {:else if router.project !== null && store.snapshot === null}
        <p class="text-sm text-muted">Loading project…</p>
      {:else if router.project !== null}
        {#if router.page === 'overview'}
          <OverviewPage />
        {:else if router.page === 'kanban'}
          <BoardPage kind="KANBAN" variant="kanban" noun="task" />
        {:else if router.page === 'qa'}
          <BoardPage kind="QA_BOARD" variant="qa" noun="QA item" />
        {:else if router.page === 'cases'}
          <ListPage kind="TEST_CASES" noun="test case" plural="test cases" defaultSortField="id" />
        {:else if router.page === 'runs'}
          <ListPage kind="QA_RUNS" noun="run" plural="runs" defaultSortField="timestamp" defaultSortDirection={-1} timeField="timestamp" />
        {:else if router.page === 'architecture'}
          <MarkdownPage kind="AI_ARCHITECTURE_MAP" />
        {:else if router.page === 'report'}
          <MarkdownPage kind="TECHNICAL_REPORT" />
        {:else if router.page === 'archives'}
          <MarkdownPage kind="ARCHIVE" />
        {/if}
      {/if}
    </main>
  </div>
</div>

{#if projectsOpen}
  <ProjectsDialog onClose={() => (projectsOpen = false)} />
{/if}

{#if guideOpen}
  <SetupGuide onClose={() => (guideOpen = false)} />
{/if}

{#if linkedItem.current}
  {#key `${linkedItem.current.kind}:${linkedItem.current.id}`}
    <ItemDialog kind={linkedItem.current.kind} itemId={linkedItem.current.id} mode="view" onClose={() => linkedItem.close()} />
  {/key}
{/if}

<Toasts />
