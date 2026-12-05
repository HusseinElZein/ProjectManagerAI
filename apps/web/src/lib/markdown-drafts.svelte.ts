/**
 * Unsaved Markdown drafts, kept outside the page component so that navigating
 * to another page or project never silently throws away someone's writing.
 */
import type { DocumentKind } from '@pm/core';

export interface MarkdownDraft {
  text: string;
  /** Revision the draft started from. */
  baseRevision: string | null;
}

class MarkdownDrafts {
  private drafts = $state<Record<string, MarkdownDraft>>({});

  private key(project: string | null, kind: DocumentKind): string {
    return `${project ?? ''}:${kind}`;
  }

  get(project: string | null, kind: DocumentKind): MarkdownDraft | null {
    return this.drafts[this.key(project, kind)] ?? null;
  }

  set(project: string | null, kind: DocumentKind, draft: MarkdownDraft | null): void {
    const key = this.key(project, kind);
    if (draft === null) {
      delete this.drafts[key];
      this.drafts = { ...this.drafts };
      return;
    }
    this.drafts = { ...this.drafts, [key]: draft };
  }
}

export const markdownDrafts = new MarkdownDrafts();
