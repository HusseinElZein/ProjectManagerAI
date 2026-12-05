/**
 * Full validation of a structured document: JSON Schema envelope plus the
 * semantic pass for dynamic item fields, enum membership, unique IDs,
 * cross-document references and grouping fields.
 *
 * Errors make a document invalid (never rendered as data). Warnings describe
 * dangling links or unusable view settings that must not hide the data.
 */
import { validateEnvelope } from './schema.js';
import {
  BUILT_IN_ITEM_FIELDS,
  DOCUMENT_FILES,
  NAME_PATTERN,
  type EnumValue,
  type FieldDef,
  type FieldType,
  type JsonDocument,
  type JsonDocumentKind,
  type Reference,
  isJsonObject,
  kindForFile,
} from './types.js';

export type IssueSeverity = 'error' | 'warning';

export interface Issue {
  severity: IssueSeverity;
  /** JSON pointer such as `/items/3/status`, or `/` for the whole document. */
  path: string;
  message: string;
}

export interface JsonValidation {
  /** The parsed document when no error-severity issue was found; otherwise null. */
  document: JsonDocument | null;
  issues: Issue[];
}

/** Last valid versions of the other structured documents, used to resolve shared enums and references. */
export type SiblingDocuments = Partial<Record<JsonDocumentKind, JsonDocument | null>>;

export interface ValidationContext {
  documents?: SiblingDocuments;
}

export interface EnumReference {
  /** Enum name. */
  name: string;
  /** Document owning the enum, or null for a local definition. */
  document: JsonDocumentKind | null;
}

/**
 * Single syntax for enum references:
 * - `priority` — local definition in the same document's `enums`.
 * - `QA_BOARD.json#priority` — definition in another document, named by its canonical filename.
 */
export function parseEnumReference(ref: string): EnumReference | null {
  const hash = ref.indexOf('#');
  if (hash === -1) {
    return NAME_PATTERN.test(ref) ? { name: ref, document: null } : null;
  }
  if (ref.indexOf('#', hash + 1) !== -1) return null;
  const file = ref.slice(0, hash);
  const name = ref.slice(hash + 1);
  const kind = kindForFile(file);
  if (!kind || !NAME_PATTERN.test(name)) return null;
  return { name, document: kind };
}

export interface ResolvedEnum {
  /** Owning document. */
  kind: JsonDocumentKind;
  name: string;
  values: EnumValue[] | null;
  /** False when the definition is local to the document being validated. */
  shared: boolean;
}

/**
 * Resolves the enum definition a field points at. `values` is null when the
 * definition cannot be found in the given documents.
 */
export function resolveEnum(
  kind: JsonDocumentKind,
  document: JsonDocument,
  ref: string,
  context: ValidationContext,
): ResolvedEnum | null {
  const parsed = parseEnumReference(ref);
  if (!parsed) return null;
  if (parsed.document === null || parsed.document === kind) {
    return { kind, name: parsed.name, values: document.enums?.[parsed.name] ?? null, shared: parsed.document !== null };
  }
  const source = context.documents?.[parsed.document] ?? null;
  return { kind: parsed.document, name: parsed.name, values: source?.enums?.[parsed.name] ?? null, shared: true };
}

/** A resolved enum whose definition exists. */
export type DefinedEnum = Omit<ResolvedEnum, 'values'> & { values: EnumValue[] };

/** Enum values for a field, or null when the field is not an enum field or its definition is missing. */
export function enumForField(
  kind: JsonDocumentKind,
  document: JsonDocument,
  field: string,
  context: ValidationContext = {},
): DefinedEnum | null {
  const def = document.fields?.[field];
  if (!def || def.type !== 'enum' || !def.enum) return null;
  const resolved = resolveEnum(kind, document, def.enum, context);
  return resolved?.values ? { ...resolved, values: resolved.values } : null;
}

/** ISO 8601 date, or a date-time that carries a timezone (`Z` or an offset). */
export function isIsoDateOrDateTime(value: string): boolean {
  if (/^\d{4}-\d{2}-\d{2}$/.test(value)) return !Number.isNaN(Date.parse(value));
  return /^\d{4}-\d{2}-\d{2}[Tt]\d{2}:\d{2}/.test(value) && !Number.isNaN(Date.parse(value)) && /([zZ]|[+-]\d{2}:?\d{2})$/.test(value);
}

export function isReference(value: unknown): value is Reference {
  if (!isJsonObject(value)) return false;
  const keys = Object.keys(value);
  return (
    keys.every((key) => key === 'document' || key === 'id') &&
    typeof value.document === 'string' &&
    typeof value.id === 'string' &&
    value.id.length > 0
  );
}

/** Fields every document of a kind must declare. Items are then checked for required values like any other field. */
export const REQUIRED_FIELD_DEFINITIONS: Record<JsonDocumentKind, ReadonlyArray<readonly [name: string, type: FieldType]>> = {
  KANBAN: [],
  QA_BOARD: [],
  TEST_CASES: [['expectedResult', 'text']],
  QA_RUNS: [
    ['timestamp', 'date'],
    ['status', 'enum'],
  ],
};

export function validateJsonDocument(kind: JsonDocumentKind, data: unknown, context: ValidationContext = {}): JsonValidation {
  const envelope = validateEnvelope(data);
  if (envelope.length > 0) {
    return { document: null, issues: envelope.map((issue) => ({ severity: 'error', ...issue })) };
  }
  const doc = data as unknown as JsonDocument;
  const issues: Issue[] = [];
  const error = (path: string, message: string) => {
    issues.push({ severity: 'error', path, message });
  };
  const warn = (path: string, message: string) => {
    issues.push({ severity: 'warning', path, message });
  };
  const fields = doc.fields ?? {};

  for (const [name, def] of Object.entries(fields)) {
    const path = `/fields/${name}`;
    if ((BUILT_IN_ITEM_FIELDS as readonly string[]).includes(name)) {
      error(path, `"${name}" is built in and cannot be declared as a field`);
    }
    if (def.type === 'enum') {
      if (!def.enum) {
        error(path, 'enum fields must declare "enum"');
      } else {
        const parsed = parseEnumReference(def.enum);
        if (!parsed) {
          error(path, `"${def.enum}" is not a valid enum reference — use a local name or FILE.json#name`);
        } else if (parsed.document === null || parsed.document === kind) {
          if (!doc.enums?.[parsed.name]) error(path, `enum "${parsed.name}" is not defined in this document's "enums"`);
        } else {
          const file = DOCUMENT_FILES[parsed.document];
          const source = context.documents?.[parsed.document] ?? null;
          if (!source) warn(path, `cannot check "${def.enum}": ${file} is missing or invalid`);
          else if (!source.enums?.[parsed.name]) error(path, `"${def.enum}" is not defined in ${file}`);
        }
      }
    } else if (def.enum !== undefined) {
      error(path, '"enum" is only valid on enum fields');
    }
    if (def.document !== undefined && def.type !== 'reference') {
      error(path, '"document" is only valid on reference fields');
    }
    if (def.markdown !== undefined && def.type !== 'text') {
      error(path, '"markdown" is only valid on text fields');
    }
  }

  for (const [name, values] of Object.entries(doc.enums ?? {})) {
    const seen = new Set<string>();
    values.forEach((entry, index) => {
      if (seen.has(entry.value)) error(`/enums/${name}/${index}`, `duplicate value "${entry.value}" in enum "${name}"`);
      seen.add(entry.value);
    });
  }

  for (const [name, type] of REQUIRED_FIELD_DEFINITIONS[kind]) {
    if (fields[name]?.type !== type) {
      error(
        `/fields/${name}`,
        `${DOCUMENT_FILES[kind]} must declare the field "${name}" of type ${type}`,
      );
    }
  }

  const seenIds = new Set<string>();
  doc.items.forEach((item, index) => {
    const base = `/items/${index}`;
    if (!isJsonObject(item)) return;
    if (seenIds.has(item.id)) error(`${base}/id`, `duplicate item ID "${item.id}" — IDs must be unique within the document`);
    seenIds.add(item.id);
    for (const key of Object.keys(item)) {
      if ((BUILT_IN_ITEM_FIELDS as readonly string[]).includes(key)) continue;
      const value = item[key];
      const valuePath = `${base}/${key}`;
      const def: FieldDef | undefined = fields[key];
      if (!def) {
        error(valuePath, `unknown field "${key}" — declare it under "fields" or remove the value`);
        continue;
      }
      if (value === null || value === undefined) {
        error(valuePath, 'must not be null — omit the property to leave the field empty');
        continue;
      }
      switch (def.type) {
        case 'text':
          if (typeof value !== 'string') error(valuePath, 'must be text');
          break;
        case 'number':
          if (typeof value !== 'number' || !Number.isFinite(value)) error(valuePath, 'must be a finite number');
          break;
        case 'date':
          if (typeof value !== 'string' || !isIsoDateOrDateTime(value)) {
            error(valuePath, 'must be an ISO 8601 date (2026-01-31) or date-time with timezone (2026-01-31T10:00:00Z)');
          }
          break;
        case 'enum': {
          if (typeof value !== 'string') {
            error(valuePath, 'must be one of the enum values');
            break;
          }
          const resolved = def.enum ? resolveEnum(kind, doc, def.enum, context) : null;
          if (resolved?.values && !resolved.values.some((entry) => entry.value === value)) {
            const expected = resolved.values.map((entry) => entry.value).join(', ');
            error(valuePath, `"${value}" is not a value of enum "${def.enum}" (expected: ${expected})`);
          }
          break;
        }
        case 'reference': {
          if (!isReference(value)) {
            error(valuePath, 'must be a reference like {"document": "KANBAN", "id": "TASK-1"}');
            break;
          }
          if (def.document && value.document !== def.document) {
            error(valuePath, `must reference an item in ${def.document}`);
            break;
          }
          const target = value.document === kind ? doc : (context.documents?.[value.document] ?? null);
          if (!target) {
            warn(valuePath, `cannot verify reference to ${value.document}/${value.id}: ${DOCUMENT_FILES[value.document] ?? value.document} is missing or invalid`);
          } else if (!target.items.some((candidate) => candidate.id === value.id)) {
            warn(valuePath, `broken reference: ${DOCUMENT_FILES[value.document] ?? value.document} has no item "${value.id}"`);
          }
          break;
        }
      }
    }
    for (const [name, def] of Object.entries(fields)) {
      if (def.required && (item[name] === undefined || item[name] === '')) {
        error(base, `"${name}" is required`);
      }
    }
  });

  if (doc.view) {
    const groupBy = doc.view.groupBy;
    if (groupBy !== undefined) {
      const def = fields[groupBy];
      if (!def) warn('/view/groupBy', `grouping field "${groupBy}" is not defined — the board is shown ungrouped`);
      else if (def.type !== 'enum') warn('/view/groupBy', `"${groupBy}" is not an enum field — the board is shown ungrouped`);
    }
    for (const name of doc.view.cardFields ?? []) {
      if (!fields[name] && !(BUILT_IN_ITEM_FIELDS as readonly string[]).includes(name)) {
        warn('/view/cardFields', `"${name}" is not a defined field`);
      }
    }
  }

  return { document: issues.some((issue) => issue.severity === 'error') ? null : doc, issues };
}

export function hasErrors(issues: Issue[]): boolean {
  return issues.some((issue) => issue.severity === 'error');
}
