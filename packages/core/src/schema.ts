/**
 * JSON Schema (Ajv) for the static envelope: top-level properties, field and
 * enum definitions, view settings, and the `id`/`title` item properties.
 * Relationships between these parts are checked by the semantic pass in
 * validate.ts; JSON Schema alone cannot express them.
 */
import { Ajv, type ValidateFunction } from 'ajv';
import {
  ENUM_VALUE_PATTERN,
  FIELD_TYPES,
  ID_PATTERN,
  JSON_DOCUMENT_KINDS,
  NAME_PATTERN,
  SEMANTICS,
} from './types.js';

const COLOR_PATTERN = /^[a-z0-9][a-z0-9-]{0,31}$/;

const enumValueSchema = {
  type: 'object',
  properties: {
    value: { type: 'string', pattern: ENUM_VALUE_PATTERN.source, maxLength: 64 },
    label: { type: 'string', minLength: 1, maxLength: 200 },
    color: { type: 'string', pattern: COLOR_PATTERN.source },
    description: { type: 'string', maxLength: 4000 },
    semantic: { type: 'string', enum: [...SEMANTICS] },
  },
  required: ['value'],
  additionalProperties: false,
} as const;

const fieldSchema = {
  type: 'object',
  properties: {
    type: { type: 'string', enum: [...FIELD_TYPES] },
    enum: { type: 'string', minLength: 1, maxLength: 200 },
    document: { type: 'string', enum: [...JSON_DOCUMENT_KINDS] },
    label: { type: 'string', minLength: 1, maxLength: 200 },
    description: { type: 'string', maxLength: 4000 },
    required: { type: 'boolean' },
    markdown: { type: 'boolean' },
  },
  required: ['type'],
  additionalProperties: false,
} as const;

const viewSchema = {
  type: 'object',
  properties: {
    groupBy: { type: 'string', minLength: 1 },
    cardFields: { type: 'array', items: { type: 'string', minLength: 1 }, maxItems: 50 },
    layout: { type: 'string', enum: ['kanban', 'list'] },
  },
  additionalProperties: false,
} as const;

export const documentSchema = {
  type: 'object',
  properties: {
    enums: {
      type: 'object',
      propertyNames: { pattern: NAME_PATTERN.source },
      additionalProperties: { type: 'array', maxItems: 200, items: enumValueSchema },
    },
    fields: {
      type: 'object',
      propertyNames: { pattern: NAME_PATTERN.source },
      additionalProperties: fieldSchema,
    },
    items: {
      type: 'array',
      maxItems: 5000,
      items: {
        type: 'object',
        properties: {
          id: { type: 'string', pattern: ID_PATTERN.source, maxLength: 64 },
          title: { type: 'string', minLength: 1, maxLength: 500 },
        },
        required: ['id', 'title'],
        maxProperties: 64,
      },
    },
    view: viewSchema,
  },
  required: ['items'],
  additionalProperties: false,
} as const;

export interface EnvelopeIssue {
  /** JSON pointer such as `/items/3/status`. */
  path: string;
  message: string;
}

const ajv = new Ajv({ allErrors: true, strict: false });

const validateDocumentShape: ValidateFunction = ajv.compile(documentSchema);

/** Turns an Ajv error into a JSON-pointer path and an actionable message. */
function clarify(error: { instancePath: string; keyword: string; params: Record<string, unknown> }): EnvelopeIssue {  const params = error.params;
  const at = (path: string, message: string): EnvelopeIssue => ({
    path: path || '/',
    message,
  });
  switch (error.keyword) {
    case 'required': {
      const missing = Array.isArray(params.missingProperty) ? params.missingProperty : [params.missingProperty];
      return at(error.instancePath, `missing required ${missing.map((key) => `"${String(key)}"`).join(', ')}`);
    }
    case 'additionalProperties':
      return at(`${error.instancePath}/${String(params.additionalProperty)}`, 'unknown property — it is not part of the supported format');
    case 'enum':
      return at(error.instancePath, `must be one of ${(params.allowedValues as unknown[]).map((value) => JSON.stringify(value)).join(', ')}`);
    case 'pattern':
      return at(error.instancePath, `must match ${String(params.pattern)}`);
    case 'minLength':
      return at(error.instancePath, 'must not be empty');
    case 'maxLength':
      return at(error.instancePath, `is longer than the maximum of ${String(params.limit)} characters`);
    case 'maxItems':
      return at(error.instancePath, `has more than the maximum of ${String(params.limit)} entries`);
    case 'maxProperties':
      return at(error.instancePath, `has more than the maximum of ${String(params.limit)} properties`);
    case 'type':
      return at(error.instancePath, `must be of type ${String(params.type)}`);
    case 'propertyNames':
      // Merged with its pattern error in validateEnvelope.
      return at(`${error.instancePath}/${String(params.propertyName)}`, 'is not a valid name');
    default:
      return at(error.instancePath, `is invalid (${error.keyword.replace(/([A-Z])/g, ' $1').toLowerCase()})`);
  }
}

type AjvIssue = { instancePath: string; keyword: string; schemaPath: string; params: Record<string, unknown> };

const isPropertyNameRule = (error: AjvIssue): boolean => /\/propertyNames(\/|$)/.test(error.schemaPath);

/** Validates only the static envelope. Returns an empty array when the shape is valid. */
export function validateEnvelope(data: unknown): EnvelopeIssue[] {
  if (validateDocumentShape(data)) return [];
  const errors = (validateDocumentShape.errors ?? []) as AjvIssue[];
  // A bad property name arrives as two errors: `propertyNames` (knows the name) and `pattern` (knows the rule). Merge them.
  const namePatterns = new Map<string, string>();
  for (const error of errors) {
    if (error.keyword === 'pattern' && isPropertyNameRule(error)) {
      namePatterns.set(error.schemaPath.replace(/\/pattern$/, ''), String(error.params.pattern));
    }
  }
  // Keep one message per path; Ajv often reports several keywords for the same location.
  const seen = new Set<string>();
  const issues: EnvelopeIssue[] = [];
  for (const error of errors) {
    if (isPropertyNameRule(error)) {
      if (error.keyword !== 'propertyNames') continue;
      const pattern = namePatterns.get(error.schemaPath);
      if (!pattern) continue;
      const path = `${error.instancePath}/${String(error.params.propertyName)}`;
      if (seen.has(path)) continue;
      seen.add(path);
      issues.push({ path, message: `name must match ${pattern}` });
      continue;
    }
    const issue = clarify(error);
    if (seen.has(issue.path)) continue;
    seen.add(issue.path);
    issues.push(issue);
  }
  return issues;
}
