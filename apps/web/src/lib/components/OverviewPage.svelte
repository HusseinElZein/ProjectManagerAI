<script lang="ts">
  import { ALL_DOCUMENT_KINDS, DOCUMENT_FILES, DOCUMENT_TITLES, JSON_DOCUMENT_KINDS, summarizeBoard, type BoardSummary, type DocumentKind, type ItemLink, type JsonDocument, type JsonDocumentKind } from '@pm/core';
  import { store } from '../store.svelte.js';
  import { pageFor, router } from '../router.svelte.js';
  import { SEMANTIC_GLYPH, SEMANTIC_LABEL, fieldLabel, toneClass, truncate } from '../format.js';
  import Icon from './Icon.svelte';
  import IssueBanner from './IssueBanner.svelte';

  const snapshot = $derived(store.snapshot);
  const overview = $derived(store.overview);
  const runs = $derived(store.json('QA_RUNS'));
  const cases = $derived(store.json('TEST_CASES'));

  /** Test cases that at least one run links to, through a reference field of QA_RUNS. */
  const coverage = $derived.by(() => {
    if (!runs || !cases) return null;
    const fields = Object.entries(runs.fields ?? {}).filter(([, def]) => def.type === 'reference' && (def.document === 'TEST_CASES' || def.document === undefined));
    if (fields.length === 0 || runs.items.length === 0) return null;
    const executed = new Set<string>();
    for (const item of runs.items) {
      for (const [name] of fields) {
        const value = item[name];
        if (typeof value === 'object' && value !== null && typeof (value as { document?: unknown }).document === 'string' && typeof (value as { id?: unknown }).id === 'string' && (value as { document: string }).document === 'TEST_CASES') {
          executed.add((value as { id: string }).id);
        }
      }
    }
    const linked = [...executed].filter((id) => cases.items.some((item) => item.id === id)).length;
    return { linked, total: cases.items.length };
  });

  // The overview's grouping is its own choice; it never writes to or follows the board's view.
  // Stored per project in localStorage so it survives a reload without touching the files.
  let groupChoice = $state<Partial<Record<JsonDocumentKind, string>>>({});
  const choiceKey = (kind: JsonDocumentKind) => `pm-overview-group:${store.project}:${kind}`;

  $effect(() => {
    const loaded: Partial<Record<JsonDocumentKind, string>> = {};
    for (const kind of JSON_DOCUMENT_KINDS) {
      const stored = localStorage.getItem(choiceKey(kind));
      if (stored) loaded[kind] = stored;
    }
    groupChoice = loaded;
  });

  function chooseGroup(kind: JsonDocumentKind, field: string) {
    groupChoice = { ...groupChoice, [kind]: field };
    if (field === '') delete groupChoice[kind];
    if (field === '') localStorage.removeItem(choiceKey(kind));
    else localStorage.setItem(choiceKey(kind), field);
  }

  function enumFields(kind: JsonDocumentKind): Array<[string, string]> {
    const doc = store.json(kind);
    return Object.entries(doc?.fields ?? {})
      .filter(([, def]) => def.type === 'enum')
      .map(([name, def]) => [name, fieldLabel(name, def)]);
  }

  /** The board's summary, regrouped by the overview's own choice when one is set. */
  function summary(kind: JsonDocumentKind, fallback: BoardSummary): BoardSummary {
    const doc = store.json(kind);
    const choice = groupChoice[kind];
    if (!doc || !choice || !doc.fields?.[choice]) return fallback;
    const siblings = Object.fromEntries(JSON_DOCUMENT_KINDS.map((other) => [other, store.json(other)])) as Record<JsonDocumentKind, JsonDocument | null>;
    return summarizeBoard(kind, { ...doc, view: { ...doc.view, groupBy: choice } }, siblings);
  }

  function hasIssues(kind: DocumentKind): boolean {
    const state = snapshot?.files[kind];
    return Boolean(state && state.status !== 'ok');
  }

  function open(document: DocumentKind, id?: string) {
    router.go(store.project, pageFor(document), id ?? null);
  }
</script>

<div class="space-y-5">
  <header>
    <h1 class="text-lg font-semibold">Overview</h1>
    <p class="text-sm text-muted">Derived from the project's own files. Nothing here is stored separately; it updates when they change.</p>
  </header>

  {#if !overview}
    <p class="text-sm text-muted">{store.loading ? 'Loading…' : 'No project selected.'}</p>
  {:else}
    <div class="grid gap-4 md:grid-cols-2 xl:grid-cols-4">
      {@render summaryCard('Tasks', 'KANBAN', overview.tasks, 'kanban')}
      {@render summaryCard('QA', 'QA_BOARD', overview.qa, 'qa')}
      {@render summaryCard('Test cases', 'TEST_CASES', { document: 'TEST_CASES', total: overview.testCases.total, grouped: false, groupBy: null, groups: [], unassigned: 0, completed: null, active: null, blocked: null, passed: null, failed: null }, 'cases')}
      {@render summaryCard('QA runs', 'QA_RUNS', overview.runs, 'runs')}
    </div>

    <div class="grid gap-4 xl:grid-cols-2">
      <section class="card p-4" aria-labelledby="pm-overview-attention">
        <h2 id="pm-overview-attention" class="text-sm font-semibold">Needs attention</h2>
        {#if overview.blocked.tasks.length + overview.blocked.qa.length + overview.blocked.runs.length === 0}
          <p class="mt-2 text-sm text-muted">
            {overview.semanticsAvailable
              ? 'No item is marked as blocked right now.'
              : 'Unavailable: no enum value in this project is marked with the “blocked” meaning, so blockers cannot be identified.'}
          </p>
        {:else}
          {@render linkList('Tasks', overview.blocked.tasks)}
          {@render linkList('QA items', overview.blocked.qa)}
          {@render linkList('QA runs', overview.blocked.runs)}
        {/if}
      </section>

      <section class="card p-4" aria-labelledby="pm-overview-coverage">
        <h2 id="pm-overview-coverage" class="text-sm font-semibold">Test execution</h2>
        {#if coverage === null}
          <p class="mt-2 text-sm text-muted">
            Unavailable: it needs a reference field on QA runs that links to test cases, and runs that use it. Showing raw counts instead —
            {overview.testCases.total} test case{overview.testCases.total === 1 ? '' : 's'}, {overview.runs.total} run{overview.runs.total === 1 ? '' : 's'}.
          </p>
        {:else}
          <p class="mt-2 text-2xl font-semibold">{coverage.linked} <span class="text-base font-normal text-muted">of {coverage.total} test cases executed</span></p>
          <div class="mt-2 h-2 overflow-hidden rounded-full bg-surface-3" role="img" aria-label="{coverage.linked} of {coverage.total} test cases executed">
            <div class="h-full rounded-full bg-accent" style="width: {coverage.total === 0 ? 0 : Math.round((coverage.linked / coverage.total) * 100)}%"></div>
          </div>
          <p class="mt-2 text-xs text-muted">Based on links from runs to test cases. It says nothing about whether an execution passed.</p>
        {/if}
        {#if overview.runs.latestTimestamp}
          <p class="mt-3 text-xs text-muted">Latest run: <time datetime={overview.runs.latestTimestamp}>{new Date(overview.runs.latestTimestamp).toLocaleString()}</time></p>
        {/if}
      </section>
    </div>

    <section class="card p-4" aria-labelledby="pm-overview-documents">
      <h2 id="pm-overview-documents" class="text-sm font-semibold">Project documents</h2>
      <ul class="mt-2 grid gap-2 sm:grid-cols-2 xl:grid-cols-3">
        {#each ALL_DOCUMENT_KINDS as kind (kind)}
          {@const state = snapshot?.files[kind]}
          {@const count = state?.document?.items.length ?? null}
          <li>
            <a class="flex items-center gap-3 rounded-md border border-line px-3 py-2 transition-colors hover:border-accent/50 hover:bg-surface-2" href={router.href(store.project, pageFor(kind))}>
              <span class="h-2 w-2 shrink-0 rounded-full {state?.status === 'ok' ? 'bg-ok' : state?.status === 'invalid' ? 'bg-danger' : 'border border-line'}" aria-hidden="true"></span>
              <span class="min-w-0 flex-1">
                <span class="block text-sm font-medium">{DOCUMENT_TITLES[kind]}</span>
                <span class="block truncate font-mono text-xs text-muted">{state?.file ?? DOCUMENT_FILES[kind]}{count !== null ? ` · ${count} items` : ''}</span>
              </span>
              <span class="text-xs text-muted">{state?.status === 'missing' ? 'not created' : state?.status === 'invalid' ? 'has errors' : ''}</span>
              <Icon name="arrow-right" class="text-muted" size={14} />
            </a>
          </li>
        {/each}
      </ul>
      {#each ALL_DOCUMENT_KINDS.filter((kind) => hasIssues(kind)) as kind (kind)}
        {#if snapshot?.files[kind]}
          <div class="mt-3"><IssueBanner state={snapshot.files[kind]!} /></div>
        {/if}
      {/each}
    </section>
  {/if}
</div>

{#snippet summaryCard(title: string, kind: JsonDocumentKind, defaultBoard: BoardSummary, page: 'kanban' | 'qa' | 'cases' | 'runs')}
  {@const board = summary(kind, defaultBoard)}
  {@const choices = enumFields(kind)}
  <section class="card p-4" aria-label="{title} summary">
    <div class="flex items-center justify-between gap-2">
      <h2 class="text-sm font-semibold">{title}</h2>
      <a class="text-xs text-accent-ink hover:underline" href={router.href(store.project, page)}>Open {title.toLowerCase()} →</a>
    </div>
    <p class="mt-1 text-2xl font-semibold">{board.total}</p>
    {#if choices.length > 0}
      <label class="mt-2 flex items-center gap-2 text-xs text-muted">
        Group by
        <select class="input h-7 min-w-0 flex-1 py-0 text-xs" value={groupChoice[kind] ?? ''} onchange={(event) => chooseGroup(kind, event.currentTarget.value)} aria-label="Group {title} by">
          <option value="">Board setting</option>
          {#each choices as [name, label] (name)}<option value={name}>{label}</option>{/each}
        </select>
      </label>
    {/if}
    {#if board.grouped && board.groups.length > 0}
      <div class="mt-2 flex h-2.5 gap-px overflow-hidden rounded-full bg-surface-3" role="img" aria-label="{title} by {fieldLabel(board.groupBy ?? '', store.json(kind)?.fields?.[board.groupBy ?? ''])}">
        {#each board.groups as group (group.value)}
          {#if group.count > 0}
            <div class={toneClass(group.color)} style="flex-grow: {group.count}" title="{group.label}: {group.count}"></div>
          {/if}
        {/each}
      </div>
      <ul class="mt-2 space-y-0.5 text-xs">
        {#each board.groups as group (group.value)}
          <li class="flex items-center gap-1.5">
            <span class="h-2 w-2 rounded-full {toneClass(group.color)}" aria-hidden="true"></span>
            {#if group.semantic}<span aria-hidden="true">{SEMANTIC_GLYPH[group.semantic]}</span>{/if}
            <span class="flex-1 truncate">{group.label}</span>
            <span class="text-muted">{group.count}</span>
          </li>
        {/each}
        {#if board.unassigned > 0}
          <li class="flex items-center gap-1.5 text-muted"><span class="h-2 w-2 rounded-full border border-line" aria-hidden="true"></span>No value<span class="ml-auto">{board.unassigned}</span></li>
        {/if}
      </ul>
    {:else if board.total === 0 && kind !== 'KANBAN' && kind !== 'QA_BOARD'}
      <p class="mt-1 text-xs text-muted">No items recorded.</p>
    {:else}
      <p class="mt-1 text-xs text-muted">No grouping configured, so only a total is shown.</p>
    {/if}
  </section>
{/snippet}

{#snippet linkList(title: string, links: ItemLink[])}
  {#if links.length > 0}
    <h3 class="mt-3 text-xs font-medium text-muted">{title} ({links.length})</h3>
    <ul class="mt-1 space-y-1 text-sm">
      {#each links as link (link.id)}
        <li>
          <button class="btn btn-ghost w-full justify-start px-2 text-left font-normal" type="button" onclick={() => open(link.document, link.id)}>
            <span class="text-warn" aria-hidden="true">{SEMANTIC_GLYPH.blocked}</span>
            <span class="font-mono text-xs text-muted">{link.id}</span>
            <span class="truncate">{truncate(link.title, 70)}</span>
          </button>
        </li>
      {/each}
    </ul>
  {/if}
{/snippet}
