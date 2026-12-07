<script lang="ts">
  import { ID_PATTERN, JSON_DOCUMENT_KINDS, nextItemId, type Item, type JsonDocumentKind } from '@pm/core';
  import { store } from '../store.svelte.js';
  import { notifyError, notifySuccess } from '../toasts.svelte.js';
  import { archiveItems } from '../archive.js';
  import { isReference } from '../format.js';
  import FieldControl from './FieldControl.svelte';
  import FieldValue from './FieldValue.svelte';
  import Confirm from './Confirm.svelte';
  import Icon from './Icon.svelte';
  import Modal from './Modal.svelte';

  let {
    kind,
    itemId,
    defaults = {},
    mode = 'edit',
    onClose,
  }: { kind: JsonDocumentKind; itemId: string | null; defaults?: Record<string, unknown>; mode?: 'view' | 'edit'; onClose: () => void } = $props();

  // svelte-ignore state_referenced_locally (re-created per item or document, so reading the initial value is intended)
  const isNew = itemId === null;
  // New items always start in the form; existing ones show the read-only view first.
  // svelte-ignore state_referenced_locally (re-created per item or document, so reading the initial value is intended)
  let editing = $state(isNew || mode === 'edit');
  // svelte-ignore state_referenced_locally (re-created per item or document, so reading the initial value is intended)
  const openedWith = store.json(kind);
  // svelte-ignore state_referenced_locally (re-created per item or document, so reading the initial value is intended)
  const original: Item | null = itemId === null ? null : (openedWith?.items.find((item) => item.id === itemId) ?? null);

  // The draft is never replaced by an incoming snapshot: unsaved input survives external changes.
  // svelte-ignore state_referenced_locally (re-created per item or document, so reading the initial value is intended)
  let draft = $state<Record<string, unknown>>(original ? { ...original } : { title: '', ...defaults });
  // svelte-ignore state_referenced_locally (re-created per item or document, so reading the initial value is intended)
  let id = $state(original?.id ?? nextItemId(kind, openedWith?.items ?? []));
  // What the draft started from; moves only when the user chooses to reload.
  let baseline = $state<Item | null>(original ? { ...original } : null);
  let busy = $state(false);
  let confirmingDelete = $state(false);
  let removeReferences = $state(true);

  const doc = $derived(store.json(kind));
  const fields = $derived(Object.entries(doc?.fields ?? {}));
  const dirty = $derived(JSON.stringify(draft) !== JSON.stringify(baseline ?? { title: '', ...defaults }) || (!isNew && id !== baseline?.id));
  const current = $derived(!isNew && baseline ? (doc?.items.find((item) => item.id === baseline?.id) ?? null) : null);
  const changedElsewhere = $derived(current !== null && JSON.stringify(current) !== JSON.stringify(baseline));

  const idProblem = $derived.by(() => {
    if (!ID_PATTERN.test(id)) return 'Use letters, digits, "-", "_" or "."; start with a letter or digit.';
    if (doc?.items.some((item) => item.id === id && item.id !== baseline?.id)) return `ID "${id}" is already used. IDs are unique and never reused.`;
    return null;
  });

  /** Required fields left empty — the server would reject the write, so the dialog blocks it with a clear message. */
  const missingRequired = $derived(
    fields
      .filter(([name, def]) => def.required && isBlank(draft[name]))
      .map(([name, def]) => def.label ?? name),
  );

  /** References to this item from any structured document. */
  const inbound = $derived.by(() => {
    if (isNew || !baseline) return [];
    const result: string[] = [];
    for (const other of JSON_DOCUMENT_KINDS) {
      const otherDoc = other === kind ? doc : store.json(other);
      for (const [name, def] of Object.entries(otherDoc?.fields ?? {})) {
        if (def.type !== 'reference') continue;
        const count = (otherDoc?.items ?? []).filter(
          (item) => item !== baseline && isReference(item[name]) && item[name].document === kind && item[name].id === baseline?.id,
        ).length;
        if (count > 0) result.push(`${count} in ${other}${other === kind ? ' (this document)' : ''} through "${name}"`);
      }
    }
    return result;
  });

  function setValue(name: string, value: unknown): void {
    draft = { ...draft, [name]: value };
  }

  function isBlank(value: unknown): boolean {
    return value === undefined || value === null || value === '';
  }

  async function save() {
    if (idProblem || busy) return;
    const title = String(draft.title ?? '').trim();
    if (title === '') {
      notifyError('A title is required.');
      return;
    }
    if (missingRequired.length > 0) {
      notifyError(`Fill in the required field${missingRequired.length === 1 ? '' : 's'} first: ${missingRequired.join(', ')}.`);
      return;
    }
    busy = true;
    let operations: Record<string, unknown>[];
    if (isNew || !baseline) {
      const item: Record<string, unknown> = { id, title };
      for (const [name] of fields) if (!isBlank(draft[name])) item[name] = draft[name];
      operations = [{ op: 'createItem', item }];
    } else {
      const values: Record<string, unknown> = {};
      if (title !== baseline.title) values.title = title;
      for (const [name] of fields) {
        if (JSON.stringify(draft[name]) === JSON.stringify(baseline[name])) continue;
        values[name] = isBlank(draft[name]) ? null : draft[name];
      }
      operations = Object.keys(values).length > 0 ? [{ op: 'setItem', id: baseline.id, values }] : [];
      if (id !== baseline.id) operations.push({ op: 'renameItemId', from: baseline.id, to: id });
    }
    if (operations.length === 0) {
      onClose();
      return;
    }
    const result = await store.ops(kind, operations);
    busy = false;
    if (result) {
      notifySuccess(isNew ? `${id} created` : `${id} saved`);
      onClose();
    }
  }

  async function remove() {
    if (!baseline || busy) return;
    busy = true;
    const result = await store.ops(kind, [
      { op: 'deleteItem', id: baseline.id, ...(inbound.length > 0 && removeReferences ? { removeReferences: true } : {}) },
    ]);
    busy = false;
    confirmingDelete = false;
    if (result) {
      notifySuccess(`${baseline.id} deleted`);
      onClose();
    }
  }

  /** Moves the item to the archive file right away; an Undo button appears in a toast for a few seconds. */
  async function archive() {
    if (!baseline || busy) return;
    const archived = await archiveItems(kind, [baseline.id]);
    if (archived) onClose();
  }

  function reload() {
    if (!current) return;
    draft = { ...current };
    id = current.id;
    baseline = { ...current };
  }
</script>

{#if !isNew && !baseline}
  <Modal title="Item not found" {onClose} width="max-w-md">
    <p class="text-sm">This item no longer exists in the document. It may have been removed by another editor.</p>
    {#snippet footer()}<button class="btn" type="button" onclick={onClose}>Close</button>{/snippet}
  </Modal>
{:else if !editing}
  <Modal title="{baseline?.id} · {String(baseline?.title ?? '')}" {onClose} width="max-w-3xl">
    <div class="space-y-5">
      {#if changedElsewhere}
        <p class="rounded-md border border-warn/40 bg-warn-soft px-3 py-2 text-xs text-warn">
          This item changed on disk since you opened it; the view below is the current content.
        </p>
      {/if}
      <div class="space-y-3">
        {#each fields as [name, def] (name)}
          {@const value = doc?.items.find((item) => item.id === baseline?.id)?.[name]}
          {#if value !== undefined && value !== null && value !== ''}
            <div>
              <h3 class="label mb-0.5">{def.label ?? name}</h3>
              <FieldValue {kind} field={name} {def} value={value} />
            </div>
          {/if}
        {/each}
        {#if fields.every(([name]) => {
          const value = doc?.items.find((item) => item.id === baseline?.id)?.[name];
          return value === undefined || value === null || value === '';
        })}
          <p class="rounded-md border border-dashed border-line px-3 py-2 text-sm text-muted">No fields are set for this item.</p>
        {/if}
      </div>
    </div>

    {#snippet footer()}
      <span class="mr-auto flex items-center gap-2">
        <button class="btn btn-danger" type="button" onclick={() => (confirmingDelete = true)}>
          <Icon name="trash" />Delete
        </button>
        <button class="btn" type="button" onclick={() => void archive()} disabled={busy}>
          <Icon name="archive" size={14} />Archive
        </button>
      </span>
      <button class="btn" type="button" onclick={onClose}>Close</button>
      <button class="btn btn-primary" type="button" onclick={() => (editing = true)}>
        <Icon name="pencil" size={14} />Edit
      </button>
    {/snippet}
  </Modal>
{:else}
  <Modal title={isNew ? `New item · ${id}` : `Edit ${baseline?.id ?? itemId}`} {onClose} width="max-w-3xl">
    <form
      id="pm-item-form"
      class="space-y-4"
      onsubmit={(event) => {
        event.preventDefault();
        void save();
      }}
    >
      {#if changedElsewhere && dirty}
        <div class="flex flex-wrap items-center gap-2 rounded-md border border-warn/40 bg-warn-soft px-3 py-2 text-sm text-warn" role="status">
          <Icon name="alert" />
          <span class="flex-1">This item was changed on disk by another editor. Your unsaved edits are kept.</span>
          <button class="btn" type="button" onclick={reload} disabled={busy}>Discard my edits and reload</button>
        </div>
      {/if}

      <div class="grid gap-4 sm:grid-cols-[10rem_1fr]">
        <div>
          <label class="label" for="pm-item-id">ID</label>
          <input id="pm-item-id" class="input font-mono" bind:value={id} aria-invalid={idProblem !== null} aria-describedby="pm-item-id-help" />
          <p id="pm-item-id-help" class="mt-1 text-xs {idProblem ? 'text-danger' : 'text-muted'}">
            {idProblem ?? 'Stable identifier. Renaming it updates references in every document.'}
          </p>
        </div>
        <div>
          <label class="label" for="pm-item-title">Title <span class="text-danger" title="Required">*</span></label>
          <input id="pm-item-title" class="input" value={String(draft.title ?? '')} oninput={(event) => setValue('title', event.currentTarget.value)} required />
        </div>
      </div>

      {#if fields.length === 0}
        <p class="rounded-md border border-dashed border-line px-3 py-2 text-sm text-muted">
          This document declares no fields yet. Add fields in the schema editor.
        </p>
      {:else}
        <div class="grid gap-4 sm:grid-cols-2">
          {#each fields as [name, def] (name)}
            <div class={def.type === 'text' && def.markdown ? 'sm:col-span-2' : ''}>
              <FieldControl id="pm-field-{name}" {kind} {name} {def} value={draft[name]} onchange={(value) => setValue(name, value)} disabled={busy} />
            </div>
          {/each}
        </div>
      {/if}
    </form>

    {#snippet footer()}
      {#if !isNew}
        <span class="mr-auto flex items-center gap-2">
          <button class="btn btn-danger" type="button" onclick={() => (confirmingDelete = true)} disabled={busy}>
            <Icon name="trash" />Delete
          </button>
          <button class="btn" type="button" onclick={() => void archive()} disabled={busy}>
            <Icon name="archive" size={14} />Archive
          </button>
        </span>
      {/if}
      <button class="btn" type="button" onclick={onClose} disabled={busy}>{dirty ? 'Cancel' : 'Close'}</button>
      <button class="btn btn-primary" type="submit" form="pm-item-form" disabled={busy || idProblem !== null} title={missingRequired.length > 0 ? `Missing required: ${missingRequired.join(', ')}` : undefined}>
        {busy ? 'Saving…' : isNew ? 'Create' : 'Save'}
      </button>
    {/snippet}
  </Modal>
{/if}

{#if confirmingDelete && !isNew && baseline}
  <Confirm
    title="Delete {baseline.id}?"
    message="This removes {baseline.id} from the document. Git keeps the history."
    details={inbound.length > 0 ? `It is referenced: ${inbound.join(', ')}.` : ''}
    confirmLabel="Delete"
    danger
    onConfirm={remove}
    onCancel={() => (confirmingDelete = false)}
  >
    {#snippet children(busyConfirm)}
      {#if inbound.length > 0}
        <label class="mt-3 flex items-start gap-2 text-sm">
          <input type="checkbox" class="mt-0.5 accent-(--color-accent)" bind:checked={removeReferences} disabled={busyConfirm} />
          Also remove these references so the other documents stay valid
        </label>
      {/if}
    {/snippet}
  </Confirm>
{/if}
