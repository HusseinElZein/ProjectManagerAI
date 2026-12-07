/** Hash-based routing: `#/p/<project>/<page>[?item=<id>]`. Works without server-side routes and survives reloads. */
import { DOCUMENT_TITLES, type DocumentKind } from '@pm/core';

export type Page = 'overview' | 'kanban' | 'qa' | 'cases' | 'runs' | 'architecture' | 'report' | 'archives';

export interface PageDefinition {
  id: Page;
  label: string;
  /** Document the page shows, or null for the derived overview. */
  kind: DocumentKind | null;
}

export const PAGES: readonly PageDefinition[] = [
  { id: 'overview', label: 'Overview', kind: null },
  { id: 'kanban', label: 'Kanban', kind: 'KANBAN' },
  { id: 'qa', label: 'QA Board', kind: 'QA_BOARD' },
  { id: 'cases', label: 'Test Cases', kind: 'TEST_CASES' },
  { id: 'runs', label: 'QA Runs', kind: 'QA_RUNS' },
  { id: 'architecture', label: 'Architecture Map', kind: 'AI_ARCHITECTURE_MAP' },
  { id: 'report', label: 'Technical Report', kind: 'TECHNICAL_REPORT' },
  { id: 'archives', label: 'Archives', kind: 'ARCHIVE' },
];

export function pageFor(kind: DocumentKind): Page {
  return PAGES.find((page) => page.kind === kind)?.id ?? 'overview';
}

export function pageTitle(page: Page): string {
  const definition = PAGES.find((candidate) => candidate.id === page);
  return definition?.kind ? DOCUMENT_TITLES[definition.kind] : (definition?.label ?? page);
}

const PAGE_IDS = new Set<string>(PAGES.map((page) => page.id));

class Router {
  project = $state<string | null>(null);
  page = $state<Page>('overview');
  /** Item to open on the current page, if any. */
  item = $state<string | null>(null);

  constructor() {
    if (typeof window === 'undefined') return;
    window.addEventListener('hashchange', () => this.parse());
    this.parse();
  }

  private parse(): void {
    let pathname = '';
    let item: string | null = null;
    try {
      const url = new URL(window.location.hash.replace(/^#/, '') || '/', 'http://local');
      pathname = url.pathname;
      item = url.searchParams.get('item');
    } catch {
      pathname = '/';
    }
    const segments = pathname.split('/').filter(Boolean);
    const [, project, page] = segments;
    this.project = segments[0] === 'p' && project ? decodeURIComponent(project) : null;
    this.page = page && PAGE_IDS.has(page) ? (page as Page) : 'overview';
    this.item = item;
  }

  href(project: string | null, page: Page, item: string | null = null): string {
    const base = project === null ? '#/' : `#/p/${encodeURIComponent(project)}/${page}`;
    return item === null ? base : `${base}?item=${encodeURIComponent(item)}`;
  }

  go(project: string | null, page: Page, item: string | null = null): void {
    window.location.hash = this.href(project, page, item).slice(1);
  }

  openItem(document: DocumentKind, id: string): void {
    this.go(this.project, pageFor(document), id);
  }
}

export const router = new Router();
