/** Read-only analysis of a project's schema, used to make schema edits safe in the UI. */
import { DOCUMENT_FILES, JSON_DOCUMENT_KINDS, type EnumValue, type JsonDocument, type JsonDocumentKind } from '@pm/core';

export type Documents = Record<JsonDocumentKind, JsonDocument | null>;

export function documentsOf(json: (kind: JsonDocumentKind) => JsonDocument | null): Documents {
  return Object.fromEntries(JSON_DOCUMENT_KINDS.map((kind) => [kind, json(kind)])) as Documents;
}

export interface EnumDependent {
  kind: JsonDocumentKind;
  field: string;
  /** True when the field lives in the document that owns the enum. */
  local: boolean;
}

/** Every field that resolves to the enum `name` owned by `kind`, in that document and in the others. */
export function enumDependents(documents: Documents, kind: JsonDocumentKind, name: string): EnumDependent[] {
  const qualified = `${DOCUMENT_FILES[kind]}#${name}`;
  const result: EnumDependent[] = [];
  for (const [owner, document] of Object.entries(documents) as Array<[JsonDocumentKind, JsonDocument | null]>) {
    for (const [field, def] of Object.entries(document?.fields ?? {})) {
      const local = owner === kind;
      if (def.type === 'enum' && (def.enum === qualified || (local && def.enum === name))) result.push({ kind: owner, field, local });
    }
  }
  return result;
}

/** Number of items, across all dependent documents, whose value for the enum field is `value`. */
export function enumUsage(documents: Documents, dependents: readonly EnumDependent[], value: string): number {
  let count = 0;
  for (const dependent of dependents) {
    const document = documents[dependent.kind];
    if (!document) continue;
    count += document.items.filter((item) => item[dependent.field] === value).length;
  }
  return count;
}

/** Number of items in a document that have a value for `field`. */
export function fieldUsage(document: JsonDocument | null, field: string): number {
  return (document?.items ?? []).filter((item) => field in item && item[field] !== undefined).length;
}

export interface SharedEnumOption {
  /** Document-qualified reference such as `QA_BOARD.json#priority`. */
  ref: string;
  values: EnumValue[];
}

/** Enums defined by the other structured documents, available for sharing. */
export function sharedEnumOptions(documents: Documents, kind: JsonDocumentKind): SharedEnumOption[] {
  const result: SharedEnumOption[] = [];
  for (const [owner, document] of Object.entries(documents) as Array<[JsonDocumentKind, JsonDocument | null]>) {
    if (owner === kind) continue;
    for (const [name, values] of Object.entries(document?.enums ?? {})) {
      result.push({ ref: `${DOCUMENT_FILES[owner]}#${name}`, values });
    }
  }
  return result;
}
