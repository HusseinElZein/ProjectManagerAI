<script lang="ts">
  import { tick } from 'svelte';
  import { ApiError } from '../api.js';
  import { store } from '../store.svelte.js';
  import { markdownDrafts } from '../markdown-drafts.svelte.js';
  import { errorMessage } from '../api.js';
  import { notifyError, notifySuccess } from '../toasts.svelte.js';
  import DocumentToolbar from './DocumentToolbar.svelte';
  import IssueBanner from './IssueBanner.svelte';
  import MarkdownView from './MarkdownView.svelte';
  import MissingDocument from './MissingDocument.svelte';
  import Icon from './Icon.svelte';
  import type { DocumentKind } from '@pm/core';

  let { kind }: { kind: DocumentKind } = $props();

  let editing = $state(false);
  let saving = $state(false);
  let textarea: HTMLTextAreaElement | undefined = $state();
  let showPreview = $state(true);

  const docState = $derived(store.state(kind));
  const disk = $derived(docState?.content ?? null);
  const revision = $derived(docState?.revision ?? null);

  // The draft lives in a module-level store, so it survives navigation; only an explicit action discards it.
  // svelte-ignore state_referenced_locally (re-created per item or document, so reading the initial value is intended)
  let text = $state(markdownDrafts.get(store.project, kind)?.text ?? '');
  // svelte-ignore state_referenced_locally (re-created per item or document, so reading the initial value is intended)
  let baseRevision = $state<string | null>(markdownDrafts.get(store.project, kind)?.baseRevision ?? null);
  // svelte-ignore state_referenced_locally (re-created per item or document, so reading the initial value is intended)
  let touched = $state(markdownDrafts.get(store.project, kind) !== null);

  const dirty = $derived(touched && text !== disk);
  /** The file changed on disk after this draft was started. */
  const conflicted = $derived(dirty && revision !== baseRevision);

  // Adopt the file content whenever there is nothing unsaved to protect.
  $effect(() => {
    if (!dirty && text !== disk) {
      text = disk ?? '';
      baseRevision = revision;
      touched = false;
      markdownDrafts.set(store.project, kind, null);
    }
  });

  $effect(() => {
    if (dirty) markdownDrafts.set(store.project, kind, { text, baseRevision });
    else if (touched && text === disk) {
      touched = false;
      markdownDrafts.set(store.project, kind, null);
    }
  });

  function discard() {
    text = disk ?? '';
    baseRevision = revision;
    touched = false;
    editing = false;
  }

  async function save(overwrite = false) {
    if (saving) return;
    saving = true;
    try {
      const snapshot = await store.saveMarkdown(kind, text, overwrite ? revision : baseRevision);
      baseRevision = snapshot.files[kind].revision;
      touched = false;
      markdownDrafts.set(store.project, kind, null);
      notifySuccess('Saved');
      if (!overwrite && text !== snapshot.files[kind].content) notifyError('The file changed again right after saving. Review the newest version.');
    } catch (error) {
      if (error instanceof ApiError && error.code === 'STALE_REVISION') {
        // `conflicted` becomes true because the revision no longer matches; the banner offers reload or overwrite.
        notifyError('The document changed on disk while you were editing. Nothing was saved — choose how to continue.');
      } else {
        notifyError(errorMessage(error));
      }
    } finally {
      saving = false;
    }
  }

  /** Text insertion helpers for the formatting toolbar. */
  function edit(transform: (value: string, start: number, end: number) => { value: string; start: number; end: number }) {
    if (!textarea) return;
    const { value, selectionStart: start, selectionEnd: end } = textarea;
    const next = transform(value, start, end);
    text = next.value;
    void tick().then(() => {
      textarea?.focus();
      textarea?.setSelectionRange(next.start, next.end);
    });
    touched = true;
  }

  function wrap(prefix: string, suffix = '', placeholder = 'text') {
    edit((value, start, end) => {
      const selected = value.slice(start, end) || placeholder;
      return { value: `${value.slice(0, start)}${prefix}${selected}${suffix}${value.slice(end)}`, start: start + prefix.length, end: start + prefix.length + selected.length };
    });
  }

  function linePrefix(prefix: string) {
    edit((value, start, end) => {
      const from = value.lastIndexOf('\n', start - 1) + 1;
      const selected = value.slice(from, end);
      const lines = selected.split('\n').map((line) => (line.trim() === '' ? '' : `${prefix}${line}`));
      const replaced = lines.join('\n');
      return { value: `${value.slice(0, from)}${replaced}${value.slice(end)}`, start: from, end: from + replaced.length };
    });
  }

  function insertBlock(block: string) {
    edit((value, start) => {
      const before = value.slice(0, start);
      const opener = before === '' || before.endsWith('\n\n') ? '' : before.endsWith('\n') ? '\n' : '\n\n';
      const cursor = start + opener.length;
      return { value: `${before}${opener}${block}\n${value.slice(start)}`, start: cursor, end: cursor + block.length };
    });
  }

  const mermaidBlock = '```mermaid\nflowchart LR\n  Client --> API --> Database\n```';
  const table = '| Column | Value |\n| --- | --- |\n| Example | 1 |\n| Another | 2 |';
  const callout = '> [!note] Title\n> Body text.';
  const math = '$$\nx = \\frac{-b \\pm \\sqrt{b^2 - 4ac}}{2a}\n$$';
</script>

<svelte:window onbeforeunload={(event) => { if (dirty) event.preventDefault(); }} />

<div class="space-y-4">
  <DocumentToolbar {kind} noun="">
    {#snippet children()}
      {#if docState?.status === 'ok'}
        <div class="flex items-center gap-1 rounded-md border border-line p-0.5" role="group" aria-label="Mode">
          <button class="btn btn-ghost px-2 py-1 text-xs {!editing ? 'bg-surface-3 text-ink' : ''}" type="button" aria-pressed={!editing} onclick={() => (editing = false)}>
            <Icon name="eye" size={14} />Read
          </button>
          <button class="btn btn-ghost px-2 py-1 text-xs {editing ? 'bg-surface-3 text-ink' : ''}" type="button" aria-pressed={editing} onclick={() => (editing = true)}>
            <Icon name="pencil" size={14} />Edit
          </button>
        </div>
        {#if editing}
          {#if dirty}
            <button class="btn btn-primary" type="button" onclick={() => save()} disabled={saving || conflicted} title={conflicted ? 'Resolve the conflict below first' : 'Save'}>
              {saving ? 'Saving…' : 'Save'}
            </button>
          {:else}
            <span class="text-xs text-muted">All changes saved</span>
          {/if}
        {/if}
      {/if}
    {/snippet}
  </DocumentToolbar>

  {#if !docState}
    <p class="text-sm text-muted">Loading…</p>
  {:else if docState.status === 'missing'}
    <MissingDocument {kind} />
  {:else}
    <IssueBanner state={docState} />

    {#if conflicted}
      <section class="flex flex-wrap items-center gap-3 rounded-lg border border-warn/50 bg-warn-soft px-4 py-3 text-sm text-warn" role="alert">
        <Icon name="alert" />
        <div class="min-w-0 flex-1">
          <p class="font-semibold">This document changed on disk while you were editing.</p>
          <p class="mt-0.5">Your text is intact and was not saved. Something else wrote a newer version.</p>
        </div>
        <button class="btn" type="button" onclick={discard} title="Discard your unsaved edits and show the newest file content">Reload, discard my edits</button>
        <button class="btn btn-primary" type="button" onclick={() => save(true)} disabled={saving} title="Replace the newer file content with your text">Save my version anyway</button>
        <button class="btn btn-ghost" type="button" onclick={() => navigator.clipboard?.writeText(text)}>Copy my text</button>
      </section>
    {/if}

    {#if editing && docState.status === 'ok'}
      <div class="card flex flex-wrap items-center gap-1 p-1.5" role="toolbar" aria-label="Formatting">
        <button class="btn btn-ghost px-2 text-xs font-semibold" type="button" title="Heading" onclick={() => linePrefix('## ')}>H</button>
        <button class="btn btn-ghost px-2 text-xs font-bold" type="button" title="Bold" onclick={() => wrap('**', '**')}>B</button>
        <button class="btn btn-ghost px-2 text-xs italic" type="button" title="Italic" onclick={() => wrap('_', '_')}>I</button>
        <button class="btn btn-ghost px-2 font-mono text-xs" type="button" title="Inline code" onclick={() => wrap('`', '`')}>{'<code>'}</button>
        <button class="btn btn-ghost px-2 text-xs" type="button" title="Code block" onclick={() => insertBlock('```\ncode\n```')}>Code block</button>
        <span class="mx-1 h-5 w-px bg-line" aria-hidden="true"></span>
        <button class="btn btn-ghost px-2 text-xs" type="button" title="Bullet list" onclick={() => linePrefix('- ')}>• List</button>
        <button class="btn btn-ghost px-2 text-xs" type="button" title="Task list" onclick={() => linePrefix('- [ ] ')}>☑ Tasks</button>
        <button class="btn btn-ghost px-2 text-xs" type="button" title="Numbered list" onclick={() => linePrefix('1. ')}>1. List</button>
        <button class="btn btn-ghost px-2 text-xs" type="button" title="Table" onclick={() => insertBlock(table)}>Table</button>
        <button class="btn btn-ghost px-2 text-xs" type="button" title="Callout" onclick={() => insertBlock(callout)}>Callout</button>
        <button class="btn btn-ghost px-2 text-xs" type="button" title="Mermaid diagram" onclick={() => insertBlock(mermaidBlock)}>Mermaid</button>
        <button class="btn btn-ghost px-2 text-xs" type="button" title="Math block" onclick={() => insertBlock(math)}>Math</button>
        <span class="mx-1 h-5 w-px bg-line" aria-hidden="true"></span>
        <button class="btn btn-ghost px-2 text-xs" type="button" title="Link" onclick={() => wrap('[', '](https://)', 'link text')}>Link</button>
        <button class="btn btn-ghost px-2 text-xs" type="button" title="Wikilink to a project document" onclick={() => insertBlock('[[TECHNICAL_REPORT#Section|Label]]')}>Wikilink</button>
        <button class="btn btn-ghost px-2 text-xs" type="button" title="Image" onclick={() => insertBlock('![Description](assets/image.png)')}>Image</button>
        <label class="ml-auto flex items-center gap-1.5 px-2 text-xs text-muted">
          <input type="checkbox" class="accent-(--color-accent)" bind:checked={showPreview} />
          Live preview
        </label>
      </div>

      <div class="grid gap-4 {showPreview ? 'lg:grid-cols-2' : ''}">
        <textarea
          bind:this={textarea}
          value={text}
          oninput={(event) => {
            // The text and the "unsaved" mark change together: with a value binding and a separate
            // handler, effects can run in between and the effect above would undo the edit.
            text = event.currentTarget.value;
            touched = true;
          }}
          class="input min-h-[65vh] resize-y font-mono text-xs leading-relaxed"
          spellcheck="false"
          aria-label="{kind} Markdown source"
        ></textarea>
        {#if showPreview}
          <div class="card min-h-[65vh] max-h-[80vh] overflow-y-auto p-5" aria-label="Preview">
            <MarkdownView source={text} documentKind={kind} />
          </div>
        {/if}
      </div>
      <p class="text-xs text-muted">
        The file is saved as you write it here — formatting is not rewritten. Diagrams and math render in the preview.
      </p>
    {:else}
      <article class="card max-w-5xl p-6 lg:p-8">
        {#if disk === ''}
          <p class="text-sm text-muted">This document is empty. Choose <strong>Edit</strong> to start writing.</p>
        {:else}
          <MarkdownView source={disk ?? ''} documentKind={kind} />
        {/if}
      </article>
    {/if}
  {/if}
</div>
