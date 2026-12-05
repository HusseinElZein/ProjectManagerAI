/** Display helpers shared by all pages. */
import { DOCUMENT_FILES, type EnumValue, type FieldDef, type Reference, type Semantic } from '@pm/core';

const TONES = new Set([
  'slate', 'gray', 'zinc', 'neutral', 'stone', 'red', 'orange', 'amber', 'yellow', 'lime', 'green', 'emerald',
  'teal', 'cyan', 'sky', 'blue', 'indigo', 'violet', 'purple', 'fuchsia', 'pink', 'rose',
]);

export const TONE_NAMES = [...TONES];

/** CSS classes for an enum color. Unknown or missing colors fall back to a neutral badge. */
export function toneClass(color: string | null | undefined): string {
  return color && TONES.has(color) ? `tone tone-${color}` : 'bg-surface-3 text-muted border-line';
}

/** Text used as a column stripe so a status is never conveyed by color alone. */
export const SEMANTIC_GLYPH: Record<Semantic, string> = {
  completed: '✓',
  active: '●',
  blocked: '⊘',
  passed: '✓',
  failed: '✕',
};

export const SEMANTIC_LABEL: Record<Semantic, string> = {
  completed: 'Completed',
  active: 'Active',
  blocked: 'Blocked',
  passed: 'Passed',
  failed: 'Failed',
};

export function fieldLabel(name: string, def: FieldDef | undefined): string {
  return def?.label ?? name;
}

export function formatDate(value: string): string {
  const time = Date.parse(value);
  if (Number.isNaN(time)) return value;
  const dateOnly = /^\d{4}-\d{2}-\d{2}$/.test(value);
  return new Intl.DateTimeFormat(undefined, {
    year: 'numeric',
    month: 'short',
    day: 'numeric',
    ...(dateOnly ? {} : { hour: '2-digit', minute: '2-digit' }),
  }).format(new Date(time));
}

export function formatRelative(iso: string): string {
  const diff = Date.now() - Date.parse(iso);
  const seconds = Math.round(diff / 1000);
  if (seconds < 45) return 'just now';
  const minutes = Math.round(seconds / 60);
  if (minutes < 45) return `${minutes} min ago`;
  const hours = Math.round(minutes / 60);
  if (hours < 22) return `${hours} h ago`;
  return formatDate(iso);
}

export function isReference(value: unknown): value is Reference {
  return (
    typeof value === 'object' &&
    value !== null &&
    !Array.isArray(value) &&
    typeof (value as Reference).document === 'string' &&
    typeof (value as Reference).id === 'string'
  );
}

/** Short human-readable text for a field value, used in tables, chips and search. */
export function displayValue(def: FieldDef | undefined, value: unknown, enumValues?: EnumValue[] | null): string {
  if (value === undefined || value === null || value === '') return '—';
  if (!def) return String(value);
  switch (def.type) {
    case 'enum': {
      const match = enumValues?.find((entry) => entry.value === value);
      return match?.label ?? String(value);
    }
    case 'reference':
      return isReference(value) ? `${value.id}` : String(value);
    case 'date':
      return typeof value === 'string' ? formatDate(value) : String(value);
    default:
      return String(value);
  }
}

export function documentFile(kind: string): string {
  return DOCUMENT_FILES[kind as keyof typeof DOCUMENT_FILES] ?? kind;
}

/** Truncates text for cards and tables. */
export function truncate(text: string, max = 120): string {
  const clean = text.replace(/\s+/g, ' ').trim();
  return clean.length > max ? `${clean.slice(0, max - 1)}…` : clean;
}

/** Plain-text approximation of Markdown for previews and search. */
export function markdownToText(markdown: string): string {
  return truncate(
    markdown
      .replace(/```[\s\S]*?```/g, ' [code] ')
      .replace(/!\[\[[^\]]*\]\]/g, '')
      .replace(/!?\[\[([^\]|]*)(?:\|([^\]]*))?\]\]/g, (_match, target: string, label?: string) => label ?? target)
      .replace(/!?\[([^\]]*)\]\([^)]*\)/g, '$1')
      .replace(/<[^>]+>/g, '')
      .replace(/[*_#>`|]/g, '')
      .replace(/\n+/g, ' ')
      .trim(),
    400,
  );
}
