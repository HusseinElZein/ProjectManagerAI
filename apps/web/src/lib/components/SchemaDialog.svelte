<script lang="ts">
  import {
    ENUM_VALUE_PATTERN,
    FIELD_TYPES,
    NAME_PATTERN,
    SEMANTICS,
    isJsonDocumentKind,
    type EnumValue,
    type FieldDef,
    type FieldType,
    type JsonDocumentKind,
    type Semantic,
    type ViewSettings,
  } from '@pm/core';
  import { store } from '../store.svelte.js';
  import { notifySuccess } from '../toasts.svelte.js';
  import { TONE_NAMES, SEMANTIC_LABEL, fieldLabel } from '../format.js';
  import { documentsOf, enumDependents, enumUsage, fieldUsage, sharedEnumOptions } from '../schema-ops.js';
  import Icon from './Icon.svelte';
  import Modal from './Modal.svelte';

  let { kind, onClose, initialTab = 'fields' }: { kind: JsonDocumentKind; onClose: () => void; initialTab?: 'fields' | 'enums' | 'view' } = $props();

  type Tab = 'fields' | 'enums' | 'view';
  // svelte-ignore state_referenced_locally (re-created per item or document, so reading the initial value is intended)
  let tab = $state<Tab>(initialTab);
  let busy = $state(false);

  const doc = $derived(store.json(kind));
  const documents = $derived(documentsOf((other) => (other === kind ? doc : store.json(other))));
  const fieldNames = $derived(Object.keys(doc?.fields ?? {}));
  const enumNames = $derived(Object.keys(doc?.enums ?? {}));
  const isBoard = $derived(kind === 'KANBAN' || kind === 'QA_BOARD');
  const tabs = $derived<Array<[Tab, string]>>([
    ['fields', 'Fields'],
    ['enums', 'Columns & lists'],
    ['view', 'Board settings'],
  ]);

  async function apply(operations: Record<string, unknown>[], successMessage: string): Promise<boolean> {
    busy = true;
    const result = await store.ops(kind, operations);
    busy = false;
    if (result) notifySuccess(successMessage);
    return result !== null;
  }

  /* ---------- Fields ---------- */

  interface FieldDraft {
    original: string | null;
    name: string;
    def: FieldDef;
  }

  let fieldDraft = $state<FieldDraft | null>(null);
  let deletingField = $state<string | null>(null);
  let discardValues = $state(false);

  const sharedEnums = $derived(sharedEnumOptions(documents, kind));

  function startField(name: string | null) {
    const def = name === null ? { type: 'text' as FieldType } : { ...(doc?.fields?.[name] ?? { type: 'text' as FieldType }) };
    fieldDraft = { original: name, name: name ?? '', def };
  }

  function setFieldType(type: FieldType) {
    if (!fieldDraft) return;
    const def: FieldDef = { type };
    if (type === 'text' && fieldDraft.def.markdown) def.markdown = true;
    if (type === 'enum' && fieldDraft.def.enum) def.enum = fieldDraft.def.enum;
    if (type === 'reference' && fieldDraft.def.document) def.document = fieldDraft.def.document;
    if (fieldDraft.def.required) def.required = true;
    if (fieldDraft.def.label) def.label = fieldDraft.def.label;
    if (fieldDraft.def.description) def.description = fieldDraft.def.description;
    fieldDraft.def = def;
  }

  const fieldProblem = $derived.by(() => {
    if (!fieldDraft) return null;
    if (!NAME_PATTERN.test(fieldDraft.name)) return 'Use a key that starts with a letter: letters, digits and "_" only.';
    if (fieldDraft.name === 'id' || fieldDraft.name === 'title') return '"id" and "title" are built in.';
    if (fieldDraft.original !== fieldDraft.name && doc?.fields?.[fieldDraft.name]) return `A field named "${fieldDraft.name}" already exists.`;
    if (fieldDraft.def.type === 'enum' && !fieldDraft.def.enum?.trim()) return 'Choose or enter the enum this field uses.';
    return null;
  });

  async function saveField() {
    if (!fieldDraft || fieldProblem) return;
    const def: FieldDef = { type: fieldDraft.def.type };
    if (fieldDraft.def.enum?.trim()) def.enum = fieldDraft.def.enum.trim();
    if (fieldDraft.def.document) def.document = fieldDraft.def.document;
    if (fieldDraft.def.label?.trim()) def.label = fieldDraft.def.label.trim();
    if (fieldDraft.def.description?.trim()) def.description = fieldDraft.def.description.trim();
    if (fieldDraft.def.required) def.required = true;
    if (fieldDraft.def.type === 'text' && fieldDraft.def.markdown) def.markdown = true;
    const operations: Record<string, unknown>[] = [];
    if (fieldDraft.original && fieldDraft.original !== fieldDraft.name) operations.push({ op: 'renameField', from: fieldDraft.original, to: fieldDraft.name });
    operations.push({ op: 'setField', name: fieldDraft.name, field: def });
    if (await apply(operations, `Field "${fieldDraft.name}" saved`)) fieldDraft = null;
  }

  const deletingFieldUsage = $derived(deletingField ? fieldUsage(doc, deletingField) : 0);

  async function deleteField() {
    if (!deletingField) return;
    const name = deletingField;
    if (await apply([{ op: 'deleteField', name, ...(deletingFieldUsage > 0 && discardValues ? { discardValues: true } : {}) }], `Field "${name}" deleted`)) {
      deletingField = null;
      discardValues = false;
    }
  }

  /* ---------- Enums ---------- */

  interface ValueDraft {
    original: string | null;
    value: string;
    label: string;
    color: string;
    description: string;
    semantic: Semantic | '';
  }

  let selectedEnum = $state<string | null>(null);
  let values = $state<ValueDraft[] | null>(null);
  let newEnumName = $state('');
  let reassign = $state<Record<string, string>>({});
  let deletingEnum = $state<string | null>(null);

  function openEnum(name: string) {
    selectedEnum = name;
    reassign = {};
    values = (doc?.enums?.[name] ?? []).map((entry) => ({
      original: entry.value,
      value: entry.value,
      label: entry.label ?? '',
      color: entry.color ?? '',
      description: entry.description ?? '',
      semantic: entry.semantic ?? '',
    }));
    tab = 'enums';
  }

  const dependents = $derived(selectedEnum ? enumDependents(documents, kind, selectedEnum) : []);

  /** Existing values that the draft removes without renaming while items still use them. */
  const blockedRemovals = $derived.by(() => {
    if (!selectedEnum || !values) return [];
    return (doc?.enums?.[selectedEnum] ?? [])
      .filter((entry) => !values!.some((draft) => draft.value === entry.value || draft.original === entry.value))
      .map((entry) => ({ value: entry.value, count: enumUsage(documents, dependents, entry.value) }))
      .filter((entry) => entry.count > 0);
  });

  const enumProblem = $derived.by(() => {
    if (!values) return null;
    const seen = new Set<string>();
    for (const draft of values) {
      if (!ENUM_VALUE_PATTERN.test(draft.value)) return `Value "${draft.value}" is not valid: use letters, digits, "-", "_" or ".".`;
      if (seen.has(draft.value)) return `Value "${draft.value}" appears twice.`;
      seen.add(draft.value);
    }
    for (const blocked of blockedRemovals) {
      if (!reassign[blocked.value]) return `Move the ${blocked.count} item(s) using "${blocked.value}" to another value before removing it.`;
    }
    return null;
  });

  function updateValue(index: number, patch: Partial<ValueDraft>) {
    if (!values) return;
    values = values.map((draft, at) => (at === index ? { ...draft, ...patch } : draft));
  }

  function moveValue(index: number, offset: number) {
    if (!values) return;
    const target = index + offset;
    if (target < 0 || target >= values.length) return;
    const next = [...values];
    [next[index], next[target]] = [next[target]!, next[index]!];
    values = next;
  }

  async function addEnum() {
    const name = newEnumName.trim();
    if (!NAME_PATTERN.test(name)) return;
    if (await apply([{ op: 'setEnum', name, values: [] }], `Enum "${name}" created`)) {
      newEnumName = '';
      openEnum(name);
    }
  }

  async function saveEnum() {
    if (!selectedEnum || !values || enumProblem) return;
    const name = selectedEnum;
    const existing = doc?.enums?.[name] ?? [];
    const operations: Record<string, unknown>[] = [];
    for (const entry of existing) {
      const renamedTo = values.find((draft) => draft.original === entry.value && draft.value !== entry.value);
      if (renamedTo) {
        operations.push({ op: 'renameEnumValue', enum: name, from: entry.value, to: renamedTo.value });
      } else if (!values.some((draft) => draft.value === entry.value)) {
        const target = reassign[entry.value];
        if (target) operations.push({ op: 'removeEnumValue', enum: name, value: entry.value, reassignTo: target });
      }
    }
    const next: EnumValue[] = values.map((draft) => {
      const value: EnumValue = { value: draft.value };
      if (draft.label.trim()) value.label = draft.label.trim();
      if (draft.color) value.color = draft.color;
      if (draft.description.trim()) value.description = draft.description.trim();
      if (draft.semantic) value.semantic = draft.semantic;
      return value;
    });
    operations.push({ op: 'setEnum', name, values: next });
    if (await apply(operations, `Enum "${name}" saved`)) {
      const saved = name;
      reassign = {};
      values = next.map((entry) => ({
        original: entry.value,
        value: entry.value,
        label: entry.label ?? '',
        color: entry.color ?? '',
        description: entry.description ?? '',
        semantic: entry.semantic ?? '',
      }));
      selectedEnum = saved;
    }
  }

  async function deleteEnum() {
    if (!deletingEnum) return;
    const name = deletingEnum;
    if (await apply([{ op: 'deleteEnum', name }], `Enum "${name}" deleted`)) {
      deletingEnum = null;
      if (selectedEnum === name) {
        selectedEnum = null;
        values = null;
      }
    }
  }

  /* ---------- View ---------- */

  let groupBy = $state('');
  let visibleFields = $state<string[]>([]);
  let layout = $state<'kanban' | 'list'>('kanban');

  function loadView() {
    groupBy = doc?.view?.groupBy ?? '';
    visibleFields = [...(doc?.view?.cardFields ?? [])];
    layout = doc?.view?.layout === 'list' ? 'list' : 'kanban';
  }
  loadView();

  const enumFields = $derived(Object.entries(doc?.fields ?? {}).filter(([, def]) => def.type === 'enum').map(([name]) => name));

  async function saveView() {
    const view: ViewSettings = {};
    if (groupBy) view.groupBy = groupBy;
    if (isBoard && layout === 'list') view.layout = layout;
    if (visibleFields.length > 0) view.cardFields = visibleFields.filter((name) => doc?.fields?.[name] !== undefined);
    await apply([{ op: 'setView', view }], 'Board settings saved');
  }
</script>

<Modal title="Fields and board settings" {onClose} width="max-w-4xl">
  <div class="mb-4 flex gap-1 border-b border-line" role="tablist" aria-label="Schema sections">
    {#each tabs as [id, label] (id)}
      <button
        class="-mb-px border-b-2 px-3 py-2 text-sm font-medium {tab === id ? 'border-accent text-accent-ink' : 'border-transparent text-muted hover:text-ink'}"
        role="tab"
        type="button"
        aria-selected={tab === id}
        onclick={() => (tab = id)}
      >{label}</button>
    {/each}
  </div>

  {#if tab === 'fields'}
    <div role="tabpanel" aria-label="Fields" class="space-y-4">
      <p class="text-sm text-muted">
        Fields define what information an item can hold. Every item gets a control for each field.
      </p>
      {#if fieldNames.length === 0 && !fieldDraft}
        <p class="rounded-md border border-dashed border-line px-3 py-4 text-center text-sm text-muted">No fields yet.</p>
      {:else}
        <ul class="divide-y divide-line rounded-md border border-line">
          {#each fieldNames as name (name)}
            {@const def = doc?.fields?.[name]}
            {#if def}
              <li class="flex flex-wrap items-center gap-2 px-3 py-2 text-sm">
                <code class="font-mono text-xs">{name}</code>
                <span class="text-muted">·</span>
                <span>{fieldLabel(name, def)}</span>
                <span class="badge bg-surface-3 text-muted">
                  {def.type === 'enum' ? `enum: ${def.enum}` : def.type === 'reference' ? `link to ${def.document ?? 'any document'}` : def.type}
                </span>
                {#if def.required}<span class="badge bg-danger-soft text-danger">required</span>{/if}
                {#if def.markdown}<span class="badge bg-surface-3 text-muted">Markdown</span>{/if}
                <span class="flex-1"></span>
                <button class="btn btn-ghost" type="button" onclick={() => startField(name)} disabled={busy}><Icon name="pencil" size={14} />Edit</button>
                <button class="btn btn-ghost text-danger" type="button" onclick={() => { deletingField = name; discardValues = false; }} disabled={busy} aria-label="Delete field {name}">
                  <Icon name="trash" size={14} />
                </button>
              </li>
            {/if}
          {/each}
        </ul>
      {/if}

      {#if fieldDraft}
        <form
          id="pm-field-form"
          class="space-y-3 rounded-md border border-accent/40 bg-accent-soft/30 p-4"
          onsubmit={(event) => { event.preventDefault(); void saveField(); }}
        >
          <h3 class="text-sm font-semibold">{fieldDraft.original ? `Edit field ${fieldDraft.original}` : 'New field'}</h3>
          <div class="grid gap-3 sm:grid-cols-2">
            <div>
              <label class="label" for="pm-field-key">Key</label>
              <input id="pm-field-key" class="input font-mono" bind:value={fieldDraft.name} disabled={busy} />
              <p class="mt-1 text-xs text-muted">Stable name stored in the file. Renaming it keeps existing values.</p>
            </div>
            <div>
              <label class="label" for="pm-field-type">Type</label>
              <select id="pm-field-type" class="input" value={fieldDraft.def.type} onchange={(event) => setFieldType(event.currentTarget.value as FieldType)} disabled={busy}>
                {#each FIELD_TYPES as type (type)}
                  <option value={type}>{type}</option>
                {/each}
              </select>
            </div>
            <div>
              <label class="label" for="pm-field-label">Label</label>
              <input id="pm-field-label" class="input" bind:value={fieldDraft.def.label} disabled={busy} placeholder={fieldDraft.name || 'Shown above the control'} />
            </div>
            {#if fieldDraft.def.type === 'enum'}
              <div>
                <label class="label" for="pm-field-enum">Enum</label>
                <input id="pm-field-enum" class="input font-mono" list="pm-enum-options" bind:value={fieldDraft.def.enum} disabled={busy} placeholder="priority or QA_BOARD.json#priority" />
                <datalist id="pm-enum-options">
                  {#each enumNames as name (name)}<option value={name}>{name} (this document)</option>{/each}
                  {#each sharedEnums as option (option.ref)}<option value={option.ref}>{option.ref}</option>{/each}
                </datalist>
                <p class="mt-1 text-xs text-muted">A local name, or <code class="font-mono">FILE.json#name</code> to share another document's enum.</p>
              </div>
            {:else if fieldDraft.def.type === 'reference'}
              <div>
                <label class="label" for="pm-field-document">Links to items in</label>
                <select id="pm-field-document" class="input" bind:value={fieldDraft.def.document} disabled={busy}>
                  <option value="">Any document</option>
                  {#each ['KANBAN', 'QA_BOARD', 'TEST_CASES', 'QA_RUNS'] as option (option)}
                    <option value={option}>{option}</option>
                  {/each}
                </select>
              </div>
            {/if}
            <div class="sm:col-span-2">
              <label class="label" for="pm-field-description">Description</label>
              <input id="pm-field-description" class="input" bind:value={fieldDraft.def.description} disabled={busy} />
            </div>
          </div>
          <div class="flex flex-wrap gap-4 text-sm">
            <label class="flex items-center gap-1.5"><input type="checkbox" class="accent-(--color-accent)" bind:checked={fieldDraft.def.required} disabled={busy} /> Required</label>
            {#if fieldDraft.def.type === 'text'}
              <label class="flex items-center gap-1.5"><input type="checkbox" class="accent-(--color-accent)" bind:checked={fieldDraft.def.markdown} disabled={busy} /> Markdown</label>
            {/if}
          </div>
          {#if fieldProblem}<p class="text-sm text-danger" role="alert">{fieldProblem}</p>{/if}
          <div class="flex justify-end gap-2">
            <button class="btn" type="button" onclick={() => (fieldDraft = null)} disabled={busy}>Cancel</button>
            <button class="btn btn-primary" type="submit" disabled={busy || fieldProblem !== null}>Save field</button>
          </div>
        </form>
      {:else}
        <button class="btn" type="button" onclick={() => startField(null)} disabled={busy}><Icon name="plus" />Add field</button>
      {/if}
    </div>

  {:else if tab === 'enums'}
    <div role="tabpanel" aria-label="Enums" class="space-y-4">
      <p class="text-sm text-muted">
        {#if isBoard}
          Enums are ordered lists of values. When an enum field is chosen for grouping, its values become the board's columns —
          in this order, with these labels and colors.
        {:else}
          Enums are ordered lists of values that enum fields can choose from.
        {/if}
        Any names, values and order are allowed.
      </p>
      <div class="grid gap-4 sm:grid-cols-[14rem_1fr]">
        <div class="space-y-2">
          <ul class="space-y-1">
            {#each enumNames as name (name)}
              <li>
                <button
                  class="btn w-full justify-start font-mono text-xs {selectedEnum === name ? 'border-accent bg-accent-soft/50' : 'btn-ghost'}"
                  type="button"
                  onclick={() => openEnum(name)}
                  disabled={busy}
                >{name}<span class="ml-auto text-muted">{doc?.enums?.[name]?.length ?? 0}</span></button>
              </li>
            {/each}
          </ul>
          <form
            class="flex gap-1"
            onsubmit={(event) => { event.preventDefault(); void addEnum(); }}
          >
            <input class="input font-mono text-xs" placeholder="new-enum-name" bind:value={newEnumName} disabled={busy} aria-label="New enum name" />
            <button class="btn" type="submit" disabled={busy || !NAME_PATTERN.test(newEnumName.trim())} aria-label="Add enum"><Icon name="plus" /></button>
          </form>
        </div>

        <div>
          {#if !selectedEnum || !values}
            <p class="rounded-md border border-dashed border-line px-3 py-8 text-center text-sm text-muted">Select an enum or create one.</p>
          {:else}
            <div class="space-y-3">
              <div class="flex items-center justify-between gap-2">
                <h3 class="font-mono text-sm font-semibold">{selectedEnum}</h3>
                <button class="btn btn-ghost text-danger" type="button" onclick={() => (deletingEnum = selectedEnum)} disabled={busy}>
                  <Icon name="trash" size={14} />Delete enum
                </button>
              </div>
              {#if dependents.length > 0}
                <p class="text-xs text-muted">
                  Used by: {dependents.map((dependent) => `${dependent.local ? '' : `${dependent.kind} `}${dependent.field}`).join(', ')}
                </p>
              {/if}
              <p class="text-xs text-muted">Top to bottom is the display order. Renaming a value keeps the items that use it.</p>
              <ul class="space-y-2">
                {#each values as draft, index (index)}
                  <li class="rounded-md border border-line bg-surface-2 p-2">
                    <div class="flex items-center gap-1">
                      <button class="btn btn-ghost px-1" type="button" onclick={() => moveValue(index, -1)} disabled={busy || index === 0} aria-label="Move up"><Icon name="up" size={14} /></button>
                      <button class="btn btn-ghost px-1" type="button" onclick={() => moveValue(index, 1)} disabled={busy || index === values.length - 1} aria-label="Move down"><Icon name="down" size={14} /></button>
                      <input class="input font-mono text-xs" bind:value={draft.value} disabled={busy} aria-label="Value" placeholder="value" />
                      <input class="input text-xs" bind:value={draft.label} disabled={busy} aria-label="Label" placeholder="Label" />
                    </div>
                    <div class="mt-2 grid gap-2 sm:grid-cols-3">
                      <select class="input text-xs" bind:value={draft.color} disabled={busy} aria-label="Color">
                        <option value="">No color</option>
                        {#each TONE_NAMES as tone (tone)}<option value={tone}>{tone}</option>{/each}
                      </select>
                      <select class="input text-xs" bind:value={draft.semantic} disabled={busy} aria-label="Meaning">
                        <option value="">No meaning</option>
                        {#each SEMANTICS as semantic (semantic)}<option value={semantic}>{SEMANTIC_LABEL[semantic]}</option>{/each}
                      </select>
                      <input class="input text-xs" bind:value={draft.description} disabled={busy} aria-label="Description" placeholder="Description" />
                    </div>
                    <button class="btn btn-ghost mt-2 px-1 text-xs text-danger" type="button" onclick={() => (values = values!.filter((_, at) => at !== index))} disabled={busy}>
                      <Icon name="x" size={12} />Remove value
                    </button>
                  </li>
                {/each}
              </ul>
              <button class="btn" type="button" onclick={() => (values = [...values!, { original: null, value: '', label: '', color: '', description: '', semantic: '' }])} disabled={busy}>
                <Icon name="plus" />Add value
              </button>

              {#if blockedRemovals.length > 0}
                <div class="space-y-2 rounded-md border border-warn/40 bg-warn-soft p-3 text-sm text-warn">
                  <p class="font-semibold">Some removed values are still in use</p>
                  {#each blockedRemovals as blocked (blocked.value)}
                    <label class="flex flex-wrap items-center gap-2">
                      <span>Move {blocked.count} item(s) using <code class="font-mono">{blocked.value}</code> to:</span>
                      <select class="input max-w-48 text-xs" bind:value={reassign[blocked.value]} disabled={busy}>
                        <option value="">Choose…</option>
                        {#each values.filter((candidate) => candidate.value !== blocked.value) as candidate (candidate.value)}
                          {#if ENUM_VALUE_PATTERN.test(candidate.value)}<option value={candidate.value}>{candidate.label || candidate.value}</option>{/if}
                        {/each}
                      </select>
                    </label>
                  {/each}
                  <p class="text-xs">Values are never dropped silently: existing data is moved to the value you choose.</p>
                </div>
              {/if}
              {#if enumProblem}<p class="text-sm text-danger" role="alert">{enumProblem}</p>{/if}
              <div class="flex justify-end">
                <button class="btn btn-primary" type="button" onclick={() => void saveEnum()} disabled={busy || enumProblem !== null}>Save enum</button>
              </div>
            </div>
          {/if}
        </div>
      </div>
    </div>

  {:else}
    <div role="tabpanel" aria-label="Board settings" class="space-y-5">
      <div>
        <label class="label" for="pm-group-by">{isBoard ? 'Group board by' : 'Group by'}</label>
        <select id="pm-group-by" class="input max-w-sm" bind:value={groupBy} disabled={busy}>
          <option value="">No grouping</option>
          {#each enumFields as name (name)}<option value={name}>{fieldLabel(name, doc?.fields?.[name])}</option>{/each}
        </select>
        <p class="mt-1 text-xs text-muted">{isBoard ? "Columns are generated from this enum field's values." : "Used by the Overview to summarize this document's items."}</p>
      </div>

      {#if isBoard}
        <div>
          <span class="label">Board layout</span>
          <div class="flex flex-wrap gap-4 text-sm">
            <label class="flex items-center gap-1.5">
              <input type="radio" name="pm-board-layout" class="accent-(--color-accent)" value="kanban" bind:group={layout} disabled={busy} />
              Kanban columns
            </label>
            <label class="flex items-center gap-1.5">
              <input type="radio" name="pm-board-layout" class="accent-(--color-accent)" value="list" bind:group={layout} disabled={busy} />
              List, one section per category
            </label>
          </div>
          <p class="mt-1 text-xs text-muted">
            The list keeps every action — open, edit, archive, create in a category — and rows can still be dragged
            between categories to change their value.
          </p>
        </div>
      {/if}

      <div>
        <span class="label">{isBoard ? 'Fields shown on cards' : 'Table columns'}</span>
        <div class="flex flex-wrap gap-x-4 gap-y-2 rounded-md border border-line p-3 text-sm">
          {#if fieldNames.length === 0}<span class="text-muted">No fields yet.</span>{/if}
          {#each fieldNames as name (name)}
            <label class="flex items-center gap-1.5">
              <input
                type="checkbox"
                class="accent-(--color-accent)"
                checked={visibleFields.includes(name)}
                disabled={busy}
                onchange={(event) => {
                  const checked = event.currentTarget.checked;
                  visibleFields = checked ? [...visibleFields, name] : visibleFields.filter((entry) => entry !== name);
                }}
              />
              {fieldLabel(name, doc?.fields?.[name])}
            </label>
          {/each}
        </div>
        {#if visibleFields.length > 1}
          <p class="mt-1 text-xs text-muted">Shown in the order of the field list.</p>
        {/if}
      </div>

      <div class="flex justify-end gap-2">
        <button class="btn" type="button" onclick={loadView} disabled={busy}>Reset</button>
        <button class="btn btn-primary" type="button" onclick={() => void saveView()} disabled={busy}>Save settings</button>
      </div>
    </div>
  {/if}
</Modal>
