/**
 * Targeted, composable document operations. The UI expresses every edit as one
 * or more operations, so all edits share one implementation and one validation
 * path.
 *
 * Operations are applied to the latest on-disk document, which lets the server
 * re-apply a non-conflicting targeted change even when the caller's revision
 * is stale. A missing target (item, field, enum) raises OperationError.
 *
 * Renaming or removing things that other documents point at produces
 * `effects`: operations to apply to those documents in the same write.
 */
import {
  BUILT_IN_ITEM_FIELDS,
  DOCUMENT_FILES,
  ENUM_VALUE_PATTERN,
  ID_PATTERN,
  NAME_PATTERN,
  type EnumValue,
  type FieldDef,
  type Item,
  type JsonDocument,
  type JsonDocumentKind,
  type ViewSettings,
  isJsonObject,
} from './types.js';
import { isReference, parseEnumReference, type SiblingDocuments } from './validate.js';

export type OperationErrorCode = 'invalid-operation' | 'not-found' | 'conflict';

export class OperationError extends Error {
  constructor(
    message: string,
    readonly code: OperationErrorCode = 'invalid-operation',
  ) {
    super(message);
    this.name = 'OperationError';
  }
}

export interface SetItemOperation {
  op: 'setItem';
  id: string;
  /** Field values to set. `title` and declared fields only. `null` removes the property. */
  values: Record<string, unknown>;
}
export interface CreateItemOperation {
  op: 'createItem';
  item: Record<string, unknown>;
  /** Place the new item after this item. Appended when omitted or not found. */
  after?: string;
}
export interface DeleteItemOperation {
  op: 'deleteItem';
  id: string;
  /** Also clear references to the item from other documents. Required when such references exist. */
  removeReferences?: boolean;
}
export interface MoveItemOperation {
  op: 'moveItem';
  id: string;
  /** Place before this item. Falls back to `after`, then to the end, when not found. */
  before?: string;
  after?: string;
}
export interface RenameItemIdOperation {
  op: 'renameItemId';
  from: string;
  to: string;
}
export interface SetFieldOperation {
  op: 'setField';
  name: string;
  field: FieldDef;
}
export interface RenameFieldOperation {
  op: 'renameField';
  from: string;
  to: string;
}
export interface DeleteFieldOperation {
  op: 'deleteField';
  name: string;
  /** Required when items still have values for the field. */
  discardValues?: boolean;
}
export interface SetEnumOperation {
  op: 'setEnum';
  name: string;
  /** Complete, ordered definition. Replaces an existing definition. */
  values: EnumValue[];
}
export interface DeleteEnumOperation {
  op: 'deleteEnum';
  name: string;
}
export interface RemoveEnumValueOperation {
  op: 'removeEnumValue';
  enum: string;
  value: string;
  /** Value to move in-use items to. Required when the value is in use. */
  reassignTo?: string;
}
export interface RenameEnumValueOperation {
  op: 'renameEnumValue';
  enum: string;
  from: string;
  to: string;
}
export interface SetViewOperation {
  op: 'setView';
  /** Complete view settings, or null to remove them. */
  view: ViewSettings | null;
}
export interface ReplaceOperation {
  op: 'replace';
  document: JsonDocument;
}

export type Operation =
  | SetItemOperation
  | CreateItemOperation
  | DeleteItemOperation
  | MoveItemOperation
  | RenameItemIdOperation
  | SetFieldOperation
  | RenameFieldOperation
  | DeleteFieldOperation
  | SetEnumOperation
  | DeleteEnumOperation
  | RemoveEnumValueOperation
  | RenameEnumValueOperation
  | SetViewOperation
  | ReplaceOperation;

export type OperationName = Operation['op'];

export const OPERATION_NAMES: readonly OperationName[] = [
  'setItem',
  'createItem',
  'deleteItem',
  'moveItem',
  'renameItemId',
  'setField',
  'renameField',
  'deleteField',
  'setEnum',
  'deleteEnum',
  'removeEnumValue',
  'renameEnumValue',
  'setView',
  'replace',
];

export interface CrossDocumentEffect {
  document: JsonDocumentKind;
  op: SetItemOperation;
}

export interface OperationResult {
  document: JsonDocument;
  effects: CrossDocumentEffect[];
  /** Human-readable notes about automatic adjustments, e.g. a cleared grouping. */
  notes: string[];
}

export interface OperationContext {
  documents?: SiblingDocuments;
}

type RecordOperation = Record<string, unknown>;

function isRecord(value: unknown): value is RecordOperation {
  return isJsonObject(value);
}

function requireString(op: RecordOperation, key: string, name: string): string {
  const value = op[key];
  if (typeof value !== 'string' || value.length === 0) throw new OperationError(`${name}: "${key}" must be a non-empty string`);
  return value;
}

function optionalString(op: RecordOperation, key: string, name: string): string | undefined {
  const value = op[key];
  if (value === undefined) return undefined;
  if (typeof value !== 'string' || value.length === 0) throw new OperationError(`${name}: "${key}" must be a non-empty string when present`);
  return value;
}

function findItem(doc: JsonDocument, id: string): number {
  const index = doc.items.findIndex((item) => item.id === id);
  if (index === -1) {
    throw new OperationError(`Item "${id}" does not exist in this document`, 'not-found');
  }
  return index;
}

function declaredFields(doc: JsonDocument): string[] {
  return ['title', ...Object.keys(doc.fields ?? {})];
}

function siblings(kind: JsonDocumentKind, doc: JsonDocument, context: OperationContext): Array<[JsonDocumentKind, JsonDocument]> {
  const result: Array<[JsonDocumentKind, JsonDocument]> = [[kind, doc]];
  for (const [otherKind, other] of Object.entries(context.documents ?? {})) {
    if (other && otherKind !== kind) result.push([otherKind as JsonDocumentKind, other]);
  }
  return result;
}

interface EnumDependent {
  kind: JsonDocumentKind;
  field: string;
  local: boolean;
}

/** Fields (in this document and known siblings) that resolve to the given enum definition. */
function enumDependents(kind: JsonDocumentKind, doc: JsonDocument, name: string, context: OperationContext): EnumDependent[] {
  const qualified = `${DOCUMENT_FILES[kind]}#${name}`;
  const result: EnumDependent[] = [];
  const collect = (owner: JsonDocumentKind, document: JsonDocument, local: boolean) => {
    for (const [field, def] of Object.entries(document.fields ?? {})) {
      if (def.enum === name || def.enum === qualified) result.push({ kind: owner, field, local });
    }
  };
  collect(kind, doc, true);
  for (const [otherKind, other] of siblings(kind, doc, context)) {
    if (otherKind !== kind) collect(otherKind, other, false);
  }
  return result;
}

interface InboundReference {
  kind: JsonDocumentKind;
  field: string;
  items: Item[];
}

function inboundReferences(kind: JsonDocumentKind, doc: JsonDocument, id: string, context: OperationContext): InboundReference[] {
  const result: InboundReference[] = [];
  for (const [owner, document] of siblings(kind, doc, context)) {
    for (const [field, def] of Object.entries(document.fields ?? {})) {
      if (def.type !== 'reference') continue;
      const items = document.items.filter((item) => isReference(item[field]) && item[field].document === kind && item[field].id === id);
      if (items.length > 0) result.push({ kind: owner, field, items });
    }
  }
  return result;
}

function describeReferences(refs: InboundReference[]): string {
  return refs.map((ref) => `${ref.items.length} in ${DOCUMENT_FILES[ref.kind]} field "${ref.field}"`).join(', ');
}

function isValidId(value: unknown): value is string {
  return typeof value === 'string' && ID_PATTERN.test(value);
}

export function applyOperations(
  kind: JsonDocumentKind,
  input: JsonDocument,
  operations: unknown,
  context: OperationContext = {},
): OperationResult {
  if (!Array.isArray(operations)) throw new OperationError('"operations" must be an array');
  const doc: JsonDocument = structuredClone(input);
  const effects: CrossDocumentEffect[] = [];
  const notes: string[] = [];

  for (const raw of operations) {
    if (!isRecord(raw) || typeof raw.op !== 'string') {
      throw new OperationError('each operation must be an object with an "op" property');
    }
    const op: RecordOperation = raw;
    const name = `Operation "${op.op}"`;
    switch (op.op) {
      case 'replace': {
        const replacement = op.document;
        if (!isRecord(replacement) || !Array.isArray(replacement.items)) throw new OperationError(`${name}: "document" must be a document object with an "items" array`);
        Object.keys(doc).forEach((key) => delete (doc as unknown as Record<string, unknown>)[key]);
        Object.assign(doc, structuredClone(replacement));
        break;
      }
      case 'setItem': {
        const id = requireString(op, 'id', name);
        const index = findItem(doc, id);
        const values = op.values;
        if (!isRecord(values)) throw new OperationError(`${name}: "values" must be an object`);
        const known = declaredFields(doc);
        const item: Record<string, unknown> = { ...doc.items[index] };
        for (const [field, value] of Object.entries(values)) {
          if (!known.includes(field)) throw new OperationError(`${name}: item "${id}" has no field "${field}" — declare it under "fields" first`, 'not-found');
          if (value === null) {
            if (field === 'title') throw new OperationError(`${name}: "title" cannot be removed`);
            delete item[field];
          } else {
            item[field] = structuredClone(value);
          }
        }
        doc.items[index] = item as Item;
        break;
      }
      case 'createItem': {
        const item = op.item;
        if (!isRecord(item)) throw new OperationError(`${name}: "item" must be an object`);
        if (!isValidId(item.id)) throw new OperationError(`${name}: item "id" must match ${ID_PATTERN}`);
        if (typeof item.title !== 'string' || item.title.trim().length === 0) throw new OperationError(`${name}: item "title" is required`);
        if (doc.items.some((existing) => existing.id === item.id)) {
          throw new OperationError(`${name}: item "${item.id}" already exists — IDs are unique and are never reused`, 'conflict');
        }
        const after = optionalString(op, 'after', name);
        const anchor = after === undefined ? -1 : doc.items.findIndex((existing) => existing.id === after);
        const position = anchor === -1 ? doc.items.length : anchor + 1;
        doc.items.splice(position, 0, structuredClone(item) as Item);
        break;
      }
      case 'deleteItem': {
        const id = requireString(op, 'id', name);
        findItem(doc, id);
        const refs = inboundReferences(kind, doc, id, context);
        if (refs.length > 0) {
          if (op.removeReferences !== true) {
            throw new OperationError(
              `${name}: "${id}" is referenced (${describeReferences(refs)}). Set "removeReferences": true to also clear those references`,
              'conflict',
            );
          }
          for (const ref of refs) {
            if (ref.kind === kind) {
              for (const item of ref.items) delete (item as unknown as Record<string, unknown>)[ref.field];
            } else {
              for (const item of ref.items) effects.push({ document: ref.kind, op: { op: 'setItem', id: item.id, values: { [ref.field]: null } } });
            }
          }
          notes.push(`Removed references to "${id}" (${describeReferences(refs)})`);
        }
        doc.items = doc.items.filter((item) => item.id !== id);
        break;
      }
      case 'moveItem': {
        const id = requireString(op, 'id', name);
        findItem(doc, id);
        const moving = doc.items.find((item) => item.id === id)!;
        const rest = doc.items.filter((item) => item.id !== id);
        const before = optionalString(op, 'before', name);
        const after = optionalString(op, 'after', name);
        let position = rest.length;
        if (before !== undefined) {
          const anchor = rest.findIndex((item) => item.id === before);
          if (anchor !== -1) position = anchor;
        }
        if (position === rest.length && after !== undefined) {
          const anchor = rest.findIndex((item) => item.id === after);
          if (anchor !== -1) position = anchor + 1;
        }
        rest.splice(position, 0, moving);
        doc.items = rest;
        break;
      }
      case 'renameItemId': {
        const from = requireString(op, 'from', name);
        const to = requireString(op, 'to', name);
        const index = findItem(doc, from);
        if (!isValidId(to)) throw new OperationError(`${name}: "to" must match ${ID_PATTERN}`);
        if (doc.items.some((item) => item.id === to)) throw new OperationError(`${name}: item "${to}" already exists`, 'conflict');
        const renamed = doc.items[index];
        if (!renamed) throw new OperationError(`Item "${from}" does not exist in this document`, 'not-found');
        doc.items[index] = { ...renamed, id: to };
        const refs = inboundReferences(kind, doc, from, context);
        for (const ref of refs) {
          for (const item of ref.items) {
            const value = item[ref.field] as { document: string; id: string };
            const next = { ...value, id: to };
            if (ref.kind === kind) {
              doc.items[findItem(doc, item.id)] = { ...item, [ref.field]: next };
            } else {
              effects.push({ document: ref.kind, op: { op: 'setItem', id: item.id, values: { [ref.field]: next } } });
            }
          }
        }
        if (refs.length > 0) notes.push(`Updated references to "${from}" (${describeReferences(refs)})`);
        break;
      }
      case 'setField': {
        const fieldName = requireString(op, 'name', name);
        if (!NAME_PATTERN.test(fieldName)) throw new OperationError(`${name}: field name must match ${NAME_PATTERN}`);
        if ((BUILT_IN_ITEM_FIELDS as readonly string[]).includes(fieldName)) throw new OperationError(`${name}: "${fieldName}" is built in`, 'conflict');
        if (!isRecord(op.field) || typeof op.field.type !== 'string') throw new OperationError(`${name}: "field" must be a field definition object with a "type"`);
        doc.fields = { ...(doc.fields ?? {}), [fieldName]: structuredClone(op.field) as unknown as FieldDef };
        break;
      }
      case 'renameField': {
        const from = requireString(op, 'from', name);
        const to = requireString(op, 'to', name);
        if (!doc.fields?.[from]) throw new OperationError(`${name}: field "${from}" does not exist`, 'not-found');
        if (!NAME_PATTERN.test(to)) throw new OperationError(`${name}: field name must match ${NAME_PATTERN}`);
        if ((BUILT_IN_ITEM_FIELDS as readonly string[]).includes(to) || doc.fields[to]) {
          throw new OperationError(`${name}: field "${to}" already exists`, 'conflict');
        }
        const fields: Record<string, FieldDef> = {};
        for (const [key, def] of Object.entries(doc.fields)) fields[key === from ? to : key] = def;
        doc.fields = fields;
        doc.items = doc.items.map((item) => {
          if (!(from in item)) return item;
          const next: Record<string, unknown> = {};
          for (const [key, value] of Object.entries(item)) next[key === from ? to : key] = value;
          return next as Item;
        });
        if (doc.view) {
          if (doc.view.groupBy === from) doc.view.groupBy = to;
          if (doc.view.cardFields) doc.view.cardFields = doc.view.cardFields.map((f) => (f === from ? to : f));
        }
        break;
      }
      case 'deleteField': {
        const fieldName = requireString(op, 'name', name);
        if (!doc.fields?.[fieldName]) throw new OperationError(`${name}: field "${fieldName}" does not exist`, 'not-found');
        const used = doc.items.filter((item) => fieldName in item).length;
        if (used > 0 && op.discardValues !== true) {
          throw new OperationError(`${name}: ${used} item(s) have a value for "${fieldName}". Set "discardValues": true to remove them`, 'conflict');
        }
        const { [fieldName]: _removed, ...fields } = doc.fields ?? {};
        doc.fields = fields;
        doc.items = doc.items.map((item) => {
          if (!(fieldName in item)) return item;
          const next: Record<string, unknown> = { ...item };
          delete next[fieldName];
          return next as Item;
        });
        if (doc.view) {
          if (doc.view.groupBy === fieldName) {
            delete doc.view.groupBy;
            notes.push(`Grouping by "${fieldName}" was cleared because the field was deleted`);
          }
          if (doc.view.cardFields) doc.view.cardFields = doc.view.cardFields.filter((f) => f !== fieldName);
        }
        break;
      }
      case 'setEnum': {
        const enumName = requireString(op, 'name', name);
        if (!NAME_PATTERN.test(enumName)) throw new OperationError(`${name}: enum name must match ${NAME_PATTERN}`);
        const values = op.values;
        if (!Array.isArray(values) || !values.every((entry) => isRecord(entry) && typeof entry.value === 'string')) {
          throw new OperationError(`${name}: "values" must be an array of { "value": ... } objects in display order`);
        }
        const existing = doc.enums?.[enumName] ?? [];
        const kept = new Set((values as Array<{ value: string }>).map((entry) => entry.value));
        const dependents = enumDependents(kind, doc, enumName, context);
        for (const removed of existing.filter((entry) => !kept.has(entry.value))) {
          for (const dependent of dependents) {
            const owner = dependent.local ? doc : context.documents?.[dependent.kind];
            if (!owner) continue;
            const used = owner.items.filter((item) => item[dependent.field] === removed.value).length;
            if (used > 0) {
              throw new OperationError(
                `${name}: value "${removed.value}" of enum "${enumName}" is used by ${used} item(s) in ${dependent.local ? 'this document' : DOCUMENT_FILES[dependent.kind]}. Reassign them with "removeEnumValue" instead`,
                'conflict',
              );
            }
          }
        }
        doc.enums = { ...(doc.enums ?? {}), [enumName]: structuredClone(values) as EnumValue[] };
        break;
      }
      case 'deleteEnum': {
        const enumName = requireString(op, 'name', name);
        if (!doc.enums?.[enumName]) throw new OperationError(`${name}: enum "${enumName}" does not exist`, 'not-found');
        const dependents = enumDependents(kind, doc, enumName, context);
        if (dependents.length > 0) {
          throw new OperationError(
            `${name}: enum "${enumName}" is used by ${dependents.map((d) => `${d.local ? '' : DOCUMENT_FILES[d.kind] + ' '}field "${d.field}"`).join(', ')}. Remove those fields or point them at another enum first`,
            'conflict',
          );
        }
        const { [enumName]: _removed, ...enums } = doc.enums;
        doc.enums = enums;
        break;
      }
      case 'removeEnumValue': {
        const enumName = requireString(op, 'enum', name);
        const value = requireString(op, 'value', name);
        const values = doc.enums?.[enumName];
        if (!values) throw new OperationError(`${name}: enum "${enumName}" does not exist`, 'not-found');
        if (!values.some((entry) => entry.value === value)) throw new OperationError(`${name}: enum "${enumName}" has no value "${value}"`, 'not-found');
        const reassignTo = optionalString(op, 'reassignTo', name);
        if (reassignTo !== undefined && !values.some((entry) => entry.value === reassignTo)) {
          throw new OperationError(`${name}: "reassignTo" must be another value of enum "${enumName}"`);
        }
        const dependents = enumDependents(kind, doc, enumName, context);
        for (const dependent of dependents) {
          const owner = dependent.local ? doc : context.documents?.[dependent.kind];
          if (!owner) continue;
          const using = owner.items.filter((item) => item[dependent.field] === value);
          if (using.length === 0) continue;
          if (reassignTo === undefined) {
            throw new OperationError(
              `${name}: "${value}" is used by ${using.length} item(s) in ${dependent.local ? 'this document' : DOCUMENT_FILES[dependent.kind]}. Pass "reassignTo" to move them to another value`,
              'conflict',
            );
          }
          for (const item of using) {
            if (dependent.local) {
              doc.items[findItem(doc, item.id)] = { ...item, [dependent.field]: reassignTo };
            } else {
              effects.push({ document: dependent.kind, op: { op: 'setItem', id: item.id, values: { [dependent.field]: reassignTo } } });
            }
          }
          notes.push(`Moved ${using.length} item(s) from "${value}" to "${reassignTo}"`);
        }
        doc.enums = { ...doc.enums, [enumName]: values.filter((entry) => entry.value !== value) };
        break;
      }
      case 'renameEnumValue': {
        const enumName = requireString(op, 'enum', name);
        const from = requireString(op, 'from', name);
        const to = requireString(op, 'to', name);
        const values = doc.enums?.[enumName];
        if (!values) throw new OperationError(`${name}: enum "${enumName}" does not exist`, 'not-found');
        if (!values.some((entry) => entry.value === from)) throw new OperationError(`${name}: enum "${enumName}" has no value "${from}"`, 'not-found');
        if (!ENUM_VALUE_PATTERN.test(to)) throw new OperationError(`${name}: "to" must match ${ENUM_VALUE_PATTERN}`);
        if (values.some((entry) => entry.value === to)) throw new OperationError(`${name}: enum "${enumName}" already has a value "${to}"`, 'conflict');
        for (const dependent of enumDependents(kind, doc, enumName, context)) {
          const owner = dependent.local ? doc : context.documents?.[dependent.kind];
          if (!owner) continue;
          const using = owner.items.filter((item) => item[dependent.field] === from);
          for (const item of using) {
            if (dependent.local) {
              doc.items[findItem(doc, item.id)] = { ...item, [dependent.field]: to };
            } else {
              effects.push({ document: dependent.kind, op: { op: 'setItem', id: item.id, values: { [dependent.field]: to } } });
            }
          }
        }
        doc.enums = {
          ...doc.enums,
          [enumName]: values.map((entry) => (entry.value === from ? { ...entry, value: to } : entry)),
        };
        break;
      }
      case 'setView': {
        const view = op.view;
        if (view === null) {
          delete doc.view;
        } else if (isRecord(view)) {
          doc.view = structuredClone(view) as ViewSettings;
        } else {
          throw new OperationError(`${name}: "view" must be an object or null`);
        }
        break;
      }
      default:
        throw new OperationError(`Unknown operation "${op.op}". Supported: ${OPERATION_NAMES.join(', ')}`);
    }
  }

  return { document: doc, effects, notes };
}
