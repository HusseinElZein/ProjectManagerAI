<script lang="ts">
  import { DOCUMENT_DESCRIPTIONS, DOCUMENT_FILES, DOCUMENT_TITLES, createDocumentTemplate, createMarkdownTemplate, isJsonDocumentKind, type DocumentKind } from '@pm/core';
  import { store } from '../store.svelte.js';
  import { notifySuccess } from '../toasts.svelte.js';
  import Confirm from './Confirm.svelte';
  import FileMappingDialog from './FileMappingDialog.svelte';
  import Icon from './Icon.svelte';

  let { kind }: { kind: DocumentKind } = $props();

  let creating = $state(false);
  let choosing = $state(false);
  let copied = $state(false);

  const file = $derived(DOCUMENT_FILES[kind]);
  const document = $derived(store.state(kind));
  const isMarkdown = $derived(!isJsonDocumentKind(kind));
  /** Starting content the "Create file" action would write, shown so nothing happens unseen. */
  const startingContent = $derived(
    isMarkdown ? createMarkdownTemplate(DOCUMENT_TITLES[kind]) : `${JSON.stringify(createDocumentTemplate(kind as never), null, 2)}\n`,
  );

  /** A short prompt for generating just this file with an AI in the repository. */
  const aiPrompt = $derived(
    kind === 'AI_ARCHITECTURE_MAP'
      ? `In this repository, create the folder ProjectManagerAi if it does not exist yet, then create ProjectManagerAi/${file} inside it: a Markdown document describing this repository's components, their responsibilities and how they depend on each other. Use headings per component, and reference tasks by their IDs from ProjectManagerAi/KANBAN.json where relevant.`
      : kind === 'TECHNICAL_REPORT'
        ? `In this repository, create the folder ProjectManagerAi if it does not exist yet, then create ProjectManagerAi/${file} inside it: a Markdown document describing the technical decisions made in this repository, the complexity of each area, and known debt and risks. Use a table for complexity, and reference tasks by their IDs from ProjectManagerAi/KANBAN.json where relevant.`
        : kind === 'ARCHIVE'
          ? `In this repository, create the folder ProjectManagerAi if it does not exist yet, then create ProjectManagerAi/${file} inside it: a Markdown document with a top-level "# Archive" heading. Leave it empty; the Project Manager app appends one "## <id> — <title>" section per archived item, with bullets for the archived date, the source document and the field values.`
          : `In this repository, create the folder ProjectManagerAi if it does not exist yet, then create ProjectManagerAi/${file} inside it, in the ProjectManagerAI JSON shape: "enums" (named lists of values with value, label, color and an optional "semantic" of completed, active, blocked, passed or failed), "fields" (columns with types text, number, date, enum or reference), "items" (rows with a unique "id" and a "title") and "view" ("groupBy" names the enum field whose values become board columns). It describes ${DOCUMENT_DESCRIPTIONS[kind].toLowerCase()}. Add this repository's real data as items. Valid JSON, no unknown properties.`,
  );

  async function copyPrompt() {
    try {
      await navigator.clipboard.writeText(aiPrompt);
      copied = true;
      setTimeout(() => (copied = false), 2000);
    } catch {
      // Nothing sensible; the text is selectable regardless.
    }
  }
</script>

<div class="card mx-auto max-w-3xl space-y-5 p-6">
  <div class="flex items-start gap-4">
    <span class="text-muted"><Icon name="file" size={28} /></span>
    <div class="min-w-0 flex-1">
      <h2 class="text-base font-semibold">{DOCUMENT_TITLES[kind]} has no file yet</h2>
      <p class="mt-1 text-sm text-muted">
        This tab is for {DOCUMENT_DESCRIPTIONS[kind].toLowerCase()}.
        {#if document?.canonical === false}
          It is mapped to <code class="font-mono">{document.file}</code>, but that file does not exist in the repository.
        {:else}
          The app looks for <code class="font-mono">{document?.file ?? file}</code> in the repository and has not found it.
        {/if}
      </p>
    </div>
  </div>

  <div class="flex flex-wrap gap-2">
    <button class="btn btn-primary" type="button" onclick={() => (creating = true)}>
      <Icon name="plus" />Create {file}
    </button>
    <button class="btn" type="button" onclick={() => (choosing = true)}>Use an existing file…</button>
    <button class="btn btn-ghost" type="button" onclick={copyPrompt}>
      <Icon name={copied ? 'check' : 'copy'} size={14} />{copied ? 'Copied' : 'Copy an AI prompt for this file'}
    </button>
  </div>

  <details>
    <summary class="cursor-pointer text-sm font-medium text-neutral-300 select-none">What the app would create</summary>
    <p class="mt-2 text-sm text-muted">
      A starting structure with fields and columns and no items. Nothing is written until you confirm, and you can change
      all of it from the app afterwards. The page also picks the file up on its own if you add it externally.
    </p>
    <pre class="mt-2 max-h-72 overflow-auto rounded-xl border border-neutral-800/80 bg-[#0e0e10] p-4 font-mono text-xs leading-relaxed text-neutral-300">{startingContent}</pre>
  </details>
</div>

{#if creating}
  <Confirm
    title="Create {file}?"
    message={isMarkdown ? `This adds ${file} to the repository with a starting heading.` : `This adds ${file} to the repository with a starting set of fields and columns and no items.`}
    details="Everything in it is ordinary project data that you can change from the app afterwards. Existing files are never overwritten."
    confirmLabel="Create file"
    onConfirm={async () => {
      const ok = await store.initDocument(kind);
      if (ok) notifySuccess(`${file} created`);
      creating = false;
    }}
    onCancel={() => (creating = false)}
  />
{/if}

{#if choosing}
  <FileMappingDialog {kind} onClose={() => (choosing = false)} />
{/if}
