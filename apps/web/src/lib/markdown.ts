/** Markdown link resolution and Mermaid rendering for the browser. */
import { isDocumentKind, type DocumentKind } from '@pm/core';
import GithubSlugger from 'github-slugger';

export interface LinkContext {
  /** Project-relative path of the document being rendered. */
  documentFile: string;
  /** In-app link to a document. */
  hrefFor(document: DocumentKind): string;
  /** URL of a project file (image, attachment). */
  fileUrl(relative: string): string;
  /** Resolves a relative target against a document's directory; null when it escapes the project. */
  resolveRelative(documentFile: string, target: string): string | null;
}

/** The id prefix rehype-sanitize gives heading ids (DOM-clobbering protection). */
const ID_PREFIX = 'user-content-';

/** Wikilink targets: a document name (`[[KANBAN]]`, `[[TECHNICAL_REPORT#Risks]]`) or a project file (`![[assets/a.png]]`). */
export function wikiResolver(context: LinkContext): (target: string) => string | null {
  return (rawTarget) => {
    const [namePart, heading] = rawTarget.split('#');
    const name = (namePart ?? '').trim();
    if (!name) return null;
    const document = name.replace(/\.(json|md|markdown)$/i, '').replace(/[\s-]+/g, '_').toUpperCase();
    if (isDocumentKind(document)) {
      const href = context.hrefFor(document);
      // A heading target becomes a fragment on the document's URL; the Markdown
      // view scrolls to it after the route has rendered.
      return heading && heading.trim() ? `${href}#${ID_PREFIX}${new GithubSlugger().slug(heading.trim())}` : href;
    }
    const relative = context.resolveRelative(context.documentFile, name);
    return relative ? context.fileUrl(relative) : null;
  };
}

export function urlResolver(context: LinkContext): (url: string) => string | null {
  return (url) => {
    const relative = context.resolveRelative(context.documentFile, url);
    return relative ? context.fileUrl(relative) : null;
  };
}

let mermaidModule: Promise<typeof import('mermaid')['default']> | null = null;

async function loadMermaid(): Promise<typeof import('mermaid')['default']> {
  mermaidModule ??= import('mermaid').then((module) => module.default);
  return mermaidModule;
}

/**
 * Replaces Mermaid fenced blocks in a rendered document with diagrams.
 * A block that fails to parse becomes a local error box; other blocks and
 * the surrounding document are unaffected. Diagrams are rendered with
 * Mermaid's strict security level, so labels are never executed as markup.
 */
export async function renderDiagrams(container: HTMLElement, batch: number): Promise<void> {
  const blocks = Array.from(container.querySelectorAll<HTMLElement>('code.language-mermaid'));
  if (blocks.length === 0) return;
  let mermaid: Awaited<ReturnType<typeof loadMermaid>>;
  try {
    mermaid = await loadMermaid();
  } catch (error) {
    appendError(blocks[0]?.parentElement ?? null, 'The diagram renderer could not be loaded.', error);
    return;
  }
  mermaid.initialize({
    startOnLoad: false,
    securityLevel: 'strict',
    suppressErrorRendering: true,
    theme: 'dark',
    fontFamily: 'Inter, ui-sans-serif, system-ui, sans-serif',
    themeVariables: { background: '#0e0e10', primaryColor: '#2a2a30', primaryTextColor: '#ededed', primaryBorderColor: '#3f3f46', lineColor: '#52525b', secondaryColor: '#1b1b1f', tertiaryColor: '#131316', fontSize: '14px' },
  });
  for (const [index, code] of blocks.entries()) {
    const pre = code.parentElement;
    if (!pre) continue;
    pre.hidden = true;
    try {
      const { svg } = await mermaid.render(`pm-mermaid-${batch}-${index}`, code.textContent ?? '');
      const frame = document.createElement('div');
      frame.className = 'mermaid-frame';
      frame.innerHTML = svg;
      pre.after(frame);
    } catch (error) {
      appendError(pre, 'This diagram could not be rendered.', error);
    }
  }
}

function appendError(anchor: HTMLElement | null, message: string, error: unknown): void {
  if (!anchor) return;
  const box = document.createElement('div');
  box.className = 'mermaid-error';
  box.textContent = `${message}\n${error instanceof Error ? error.message : String(error)}`;
  anchor.after(box);
}
