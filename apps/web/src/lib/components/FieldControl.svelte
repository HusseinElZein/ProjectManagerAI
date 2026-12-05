<script lang="ts">
  import { JSON_DOCUMENT_KINDS, enumForField, type FieldDef, type JsonDocumentKind, type Reference } from '@pm/core';
  import { store } from '../store.svelte.js';
  import { fieldLabel, formatDate } from '../format.js';
  import MarkdownView from './MarkdownView.svelte';

  let {
    id,
    kind,
    name,
    def,
    value,
    onchange,
    disabled = false,
  }: { id: string; kind: JsonDocumentKind; name: string; def: FieldDef; value: unknown; onchange: (value: unknown) => void; disabled?: boolean } = $props();

  const same = (a: unknown, b: unknown) => JSON.stringify(a) === JSON.stringify(b);

  // The control keeps a local string so typing is never interrupted by the parent re-rendering.
  // svelte-ignore state_referenced_locally
  let withTime = $state(def.type === 'date' && typeof value === 'string' && value.length > 10);
  // svelte-ignore state_referenced_locally (re-created per item or document, so reading the initial value is intended)
  let local = $state(toLocal(value));
  let showPreview = $state(false);
  // The last value this control emitted; anything else arriving as `value` is an external reset.
  // svelte-ignore state_referenced_locally (re-created per item or document, so reading the initial value is intended)
  let lastEmitted: unknown = value;

  $effect(() => {
    if (!same(value, lastEmitted)) {
      withTime = def.type === 'date' && typeof value === 'string' && value.length > 10;
      local = toLocal(value);
      lastEmitted = value;
    }
  });

  const enumOptions = $derived.by(() => {
    const doc = store.json(kind);
    if (def.type !== 'enum' || !doc) return [];
    const siblings = Object.fromEntries(JSON_DOCUMENT_KINDS.filter((other) => other !== kind).map((other) => [other, store.json(other)]));
    return enumForField(kind, doc, name, { documents: siblings })?.values ?? [];
  });

  const referenceOptions = $derived.by(() => {
    if (def.type !== 'reference') return [];
    const documents = def.document ? [def.document] : JSON_DOCUMENT_KINDS;
    return documents.flatMap((document) => store.items(document).map((item) => ({ document, id: item.id, title: item.title })));
  });

  function commit(next: string): void {
    local = next;
    const emitted = fromLocal(next);
    lastEmitted = emitted;
    onchange(emitted);
  }

  function input(event: Event): void {
    commit((event.currentTarget as HTMLInputElement | HTMLTextAreaElement | HTMLSelectElement).value);
  }

  function toggleTime(event: Event): void {
    const current = fromLocal(local);
    withTime = (event.currentTarget as HTMLInputElement).checked;
    local = toLocal(current);
    commit(local);
  }

  function toLocal(current: unknown): string {
    if (current === undefined || current === null || current === '') return '';
    if (def.type === 'reference') return typeof current === 'object' ? referenceKey(current as Reference) : '';
    if (def.type === 'date' && withTime && typeof current === 'string' && !Number.isNaN(Date.parse(current))) return toDateTimeLocal(current);
    return String(current);
  }

  function fromLocal(text: string): unknown {
    if (text === '') return undefined;
    switch (def.type) {
      case 'number': {
        const parsed = Number(text);
        return text.trim() === '' || Number.isNaN(parsed) ? text : parsed;
      }
      case 'date': {
        if (!withTime || text.length <= 10) return text;
        const parsed = new Date(text);
        return Number.isNaN(parsed.getTime()) ? text : parsed.toISOString();
      }
      case 'reference': {
        const separator = text.indexOf('::');
        return separator === -1 ? text : { document: text.slice(0, separator), id: text.slice(separator + 2) };
      }
      default:
        return text;
    }
  }

  function referenceKey(reference: Reference): string {
    return `${reference.document}::${reference.id}`;
  }

  function toDateTimeLocal(iso: string): string {
    const date = new Date(iso);
    const pad = (part: number) => String(part).padStart(2, '0');
    return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}T${pad(date.getHours())}:${pad(date.getMinutes())}`;
  }

  const placeholder = '— none —';
</script>

<div class="min-w-0">
  <label class="label" for={id}>
    {fieldLabel(name, def)}
    {#if def.required}<span class="text-danger" title="Required">*</span>{/if}
    {#if def.type === 'date' && typeof value === 'string' && withTime}
      <span class="font-normal">({formatDate(value)})</span>
    {/if}
  </label>

  {#if def.type === 'text' && def.markdown}
    <div class="grid gap-2 {showPreview ? 'grid-cols-2' : ''}">
      <textarea {id} class="input min-h-[5.5rem] font-mono text-xs" value={local} oninput={input} rows="4" {disabled} placeholder="Markdown supported"></textarea>
      {#if showPreview}
        <div class="card max-h-48 overflow-y-auto p-2">
          <MarkdownView source={local} documentKind={kind} />
        </div>
      {/if}
    </div>
    <button class="btn btn-ghost mt-1 px-1 text-xs" type="button" onclick={() => (showPreview = !showPreview)} aria-pressed={showPreview}>
      {showPreview ? 'Hide preview' : 'Show preview'}
    </button>
  {:else if def.type === 'text'}
    <input {id} class="input" type="text" value={local} oninput={input} {disabled} />
  {:else if def.type === 'number'}
    <input {id} class="input" type="number" step="any" value={local} oninput={input} {disabled} />
  {:else if def.type === 'date'}
    <div class="flex items-center gap-3">
      <input {id} class="input" type={withTime ? 'datetime-local' : 'date'} value={local} oninput={input} {disabled} />
      <label class="flex items-center gap-1.5 text-xs text-muted">
        <input type="checkbox" class="accent-(--color-accent)" checked={withTime} onchange={toggleTime} {disabled} />
        Time
      </label>
    </div>
  {:else if def.type === 'enum'}
    <select {id} class="input" value={local} onchange={input} {disabled}>
      <option value="">{placeholder}</option>
      {#each enumOptions as option (option.value)}
        <option value={option.value}>{option.label ?? option.value}</option>
      {/each}
      {#if local !== '' && !enumOptions.some((option) => option.value === local)}
        <option value={local}>{local} (not in definition)</option>
      {/if}
    </select>
  {:else}
    <select {id} class="input" value={local} onchange={input} {disabled}>
      <option value="">{placeholder}</option>
      {#each referenceOptions as option (option.document + option.id)}
        <option value="{referenceKey({ document: option.document, id: option.id })}">{option.id} · {option.title}</option>
      {/each}
    </select>
  {/if}

  {#if def.description}
    <p class="mt-1 text-xs text-muted">{def.description}</p>
  {/if}
</div>
