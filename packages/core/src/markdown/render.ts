/**
 * Markdown → sanitized HTML. Mermaid fenced blocks are left as
 * `<pre><code class="language-mermaid">` for the browser to render, so an
 * unparsable diagram can fail locally without affecting the rest.
 */
import { unified, type Plugin } from 'unified';
import remarkParse from 'remark-parse';
import remarkGfm from 'remark-gfm';
import remarkMath from 'remark-math';
import remarkRehype from 'remark-rehype';
import rehypeKatex from 'rehype-katex';
import rehypeSanitize, { defaultSchema } from 'rehype-sanitize';
import rehypeSlug from 'rehype-slug';
import rehypeStringify from 'rehype-stringify';
import { visit } from 'unist-util-visit';
import type { Element, Root as HastRoot } from 'hast';
import { remarkObsidian } from './remark-obsidian.js';

export interface MarkdownOptions {
  /** Resolve `[[wikilinks]]`. Null leaves the link as plain text. */
  resolveWiki?: (target: string) => string | null | undefined;
  /** Rewrite relative link and image URLs (resolved relative to the source file). Null leaves the URL unchanged. */
  resolveUrl?: (url: string) => string | null | undefined;
}

type AttributeList = NonNullable<NonNullable<typeof defaultSchema.attributes>[string]>;

/** The default schema lists `className` for some tags as an allow-list of specific values; replace it with a free class list. */
function withFreeClassName(list: AttributeList | undefined, ...extra: string[]): AttributeList {
  const kept = (list ?? []).filter((entry) => !(Array.isArray(entry) && entry[0] === 'className'));
  return [...kept, 'className', ...extra];
}

/**
 * Allow-list on top of the rehype-sanitize default: layout elements produced
 * by the Obsidian transforms, class names for styling, and inline `style` on
 * spans, which KaTeX needs for layout. No scripts, event handlers or raw HTML.
 */
export const sanitizeSchema: typeof defaultSchema = {
  ...defaultSchema,
  tagNames: [...(defaultSchema.tagNames ?? []), 'div', 'span', 'mark', 'figure', 'figcaption', 'dl', 'dt', 'dd'],
  attributes: {
    ...defaultSchema.attributes,
    '*': [...(defaultSchema.attributes?.['*'] ?? []), 'className'],
    div: withFreeClassName(defaultSchema.attributes?.div, 'dataCallout', 'dataFold', 'align'),
    p: withFreeClassName(defaultSchema.attributes?.p),
    span: withFreeClassName(defaultSchema.attributes?.span, 'style'),
    a: withFreeClassName(defaultSchema.attributes?.a, 'target', 'rel'),
    // Heading IDs from rehype-slug: they are the targets of in-document links like `[text](#a-heading)`.
    h1: withFreeClassName(defaultSchema.attributes?.h1, 'id'),
    h2: withFreeClassName(defaultSchema.attributes?.h2, 'id'),
    h3: withFreeClassName(defaultSchema.attributes?.h3, 'id'),
    h4: withFreeClassName(defaultSchema.attributes?.h4, 'id'),
    h5: withFreeClassName(defaultSchema.attributes?.h5, 'id'),
    h6: withFreeClassName(defaultSchema.attributes?.h6, 'id'),
  },
  clobber: defaultSchema.clobber,
  clobberPrefix: defaultSchema.clobberPrefix,
};

const EXTERNAL = /^[a-z][a-z0-9+.-]*:/i;

const rehypeExternalLinks: Plugin<[], HastRoot> = function () {
  return (tree) => {
    visit(tree, 'element', (node: Element) => {
      if (node.tagName !== 'a') return;
      const href = node.properties.href;
      if (typeof href === 'string' && /^https?:\/\//i.test(href)) {
        node.properties.target = '_blank';
        node.properties.rel = ['noopener', 'noreferrer'];
      }
    });
  };
};

export async function renderMarkdown(source: string, options: MarkdownOptions = {}): Promise<string> {
  const processor = unified()
    .use(remarkParse)
    .use(remarkGfm)
    .use(remarkMath)
    .use(remarkObsidian, { resolve: options.resolveWiki ?? (() => null) })
    .use(remarkRehype)
    .use(rehypeSlug)
    .use(rehypeKatex)
    .use(rehypeSanitize, sanitizeSchema)
    .use(rehypeExternalLinks)
    .use(rehypeStringify);

  const tree = processor.parse(source);
  if (options.resolveUrl) {
    const resolveUrl = options.resolveUrl;
    const rewrite = (node: { url: string }) => {
      const url = node.url;
      if (!url || url.startsWith('#') || url.startsWith('/') || EXTERNAL.test(url)) return;
      const resolved = resolveUrl(url);
      if (resolved) node.url = resolved;
    };
    visit(tree, 'image', rewrite);
    visit(tree, 'link', rewrite);
    visit(tree, 'definition', rewrite);
  }
  const hast = (await processor.run(tree)) as HastRoot;
  return processor.stringify(hast) as unknown as string;
}

/** Placeholder element used when a Mermaid block fails to parse. */
export function mermaidErrorMessage(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}
