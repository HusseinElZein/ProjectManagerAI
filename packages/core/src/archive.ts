/**
 * Formatting of archived items. Archiving removes an item from its document
 * and appends a readable Markdown section to the project's archive file. The
 * archive is write-towards: there is no restore, so the text favors human
 * reading over round-trip fidelity.
 */
import { DOCUMENT_FILES, type FieldDef, type Item, type JsonDocumentKind, isJsonObject } from './types.js';
import { isReference } from './validate.js';

/** Heading written when the archive file is created. */
export const ARCHIVE_HEADER = '# Archive\n';

function oneLine(value: string): string {
  return value.replace(/\s+/g, ' ').trim();
}

function fieldValue(def: FieldDef | undefined, value: unknown): string {
  if (typeof value === 'string') return oneLine(value);
  if (typeof value === 'number' || typeof value === 'boolean') return String(value);
  if (isReference(value)) return `${DOCUMENT_FILES[value.document]} · ${value.id}`;
  if (isJsonObject(value)) return oneLine(JSON.stringify(value));
  return String(value);
}

/**
 * One archived item as a Markdown section: a heading with id and title, when
 * and from where it was archived, and every field value it carried.
 */
export function archiveSection(kind: JsonDocumentKind, item: Item, fields: Record<string, FieldDef> = {}, archivedAt = new Date().toISOString()): string {
  const lines = [`## ${item.id} — ${oneLine(item.title)}`, '', `- Archived: ${archivedAt}`, `- Source: ${DOCUMENT_FILES[kind]}`];
  for (const [name, value] of Object.entries(item)) {
    if (name === 'id' || name === 'title') continue;
    const label = fields[name]?.label ?? name;
    lines.push(`- ${label}: ${fieldValue(fields[name], value)}`);
  }
  return lines.join('\n');
}

/** Full content of a freshly created archive file with the given sections appended. */
export function createArchiveContent(sections: string[]): string {
  if (sections.length === 0) return `${ARCHIVE_HEADER}\n`;
  return `${ARCHIVE_HEADER}\n${sections.join('\n\n')}\n`;
}

/** Sections appended to existing archive content, keeping its original text untouched. */
export function appendArchiveContent(existing: string, sections: string[]): string {
  const base = existing.endsWith('\n') ? existing : `${existing}\n`;
  return `${base}\n${sections.join('\n\n')}\n`;
}
