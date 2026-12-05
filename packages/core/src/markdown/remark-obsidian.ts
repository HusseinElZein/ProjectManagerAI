/**
 * Two small mdast transforms for Obsidian-compatible syntax:
 * - wikilinks `[[Target#Heading|Label]]` and embeds `![[assets/image.png]]`
 * - callouts: a blockquote whose first line is `[!type]+ Title`
 *
 * They are deliberately tiny and written in-house so the whole Markdown
 * pipeline stays on one generation of the unified ecosystem.
 */
import { visit } from 'unist-util-visit';
import type { Blockquote, Paragraph, PhrasingContent, Root, Text } from 'mdast';

export interface WikiLinkOptions {
  /**
   * Maps a wikilink target (already `#`-joined with its heading) to a URL.
   * Return null to leave the link as plain, unresolved text.
   */
  resolve: (target: string) => string | null | undefined;
}

const WIKI_LINK = /(!?)\[\[([^\]\n#|]+)(?:#([^\]\n|]*))?(?:\|([^\]\n]*))?\]\]/g;

/** Inline content types that cannot hold a link or image. */
function isLinkLikeParent(type: string): boolean {
  return type === 'link' || type === 'linkReference' || type === 'image' || type === 'imageReference';
}

export function remarkObsidian(this: unknown, options: WikiLinkOptions) {
  return (tree: Root) => {
    visit(tree, 'text', (node: Text, index, parent) => {
      if (!parent || typeof index !== 'number' || isLinkLikeParent(parent.type)) return;
      if (!node.value.includes('[[')) return;
      const value = node.value;
      const replacement: PhrasingContent[] = [];
      let last = 0;
      WIKI_LINK.lastIndex = 0;
      for (const match of value.matchAll(WIKI_LINK)) {
        const at = match.index;
        if (at === undefined) continue;
        if (at > last) replacement.push({ type: 'text', value: value.slice(last, at) });
        const raw = match[0];
        const embed = match[1] ?? '';
        const target = match[2] ?? '';
        const heading = match[3];
        const alias = match[4];
        const key = heading ? `${target}#${heading}` : target;
        const href = options.resolve(key.trim());
        const label = (alias ?? (heading ? `${target} › ${heading}` : target)).trim();
        if (href && embed) {
          replacement.push({ type: 'image', url: href, alt: alias?.trim() || target.trim() });
        } else if (href) {
          replacement.push({
            type: 'link',
            url: href,
            children: [{ type: 'text', value: label }],
            data: { hProperties: { className: ['wikilink'] } },
          });
        } else {
          replacement.push({ type: 'text', value: raw });
        }
        last = at + raw.length;
      }
      if (replacement.length === 0) return;
      if (last < value.length) replacement.push({ type: 'text', value: value.slice(last) });
      parent.children.splice(index, 1, ...replacement);
      return ['skip', index + replacement.length];
    });

    visit(tree, 'blockquote', (node: Blockquote, index, parent) => {
      if (!parent || typeof index !== 'number') return;
      const first: Paragraph | undefined = node.children[0] as Paragraph | undefined;
      if (!first || first.type !== 'paragraph') return;
      const lead = first.children[0];
      if (!lead || lead.type !== 'text') return;
      const match = /^\[!([A-Za-z][A-Za-z0-9-]*)\]([+-]?)[ \t]*([^\n]*)(?:\n|$)/.exec(lead.value);
      if (!match) return;
      const type = (match[1] ?? 'note').toLowerCase();
      const fold = match[2] ?? '';
      const title = (match[3] ?? '').trim();
      const remainder = lead.value.slice(match[0].length);
      const leadRest: PhrasingContent[] = remainder.trim()
        ? [{ type: 'text', value: remainder.replace(/^\s*\n/, '') }, ...first.children.slice(1)]
        : first.children.slice(1);
      while (leadRest.length > 0 && leadRest[0]?.type === 'text' && leadRest[0].value.trim() === '') leadRest.shift();

      const titleParagraph: Paragraph = {
        type: 'paragraph',
        data: { hProperties: { className: ['callout-title'] } },
        children: [{ type: 'text', value: title || type.charAt(0).toUpperCase() + type.slice(1) }],
      };
      const body: Blockquote = {
        type: 'blockquote',
        children: [
          ...(leadRest.length > 0 ? [{ type: 'paragraph', children: leadRest } as Paragraph] : []),
          ...node.children.slice(1),
        ],
      };
      // A custom mdast node: remark-rehype renders unknown types using `hName` as the element name.
      const callout = {
        type: 'callout',
        data: {
          hName: 'div',
          hProperties: {
            className: ['callout', `callout-${type}`],
            dataCallout: type,
            ...(fold ? { dataFold: fold } : {}),
          },
        },
        children: [titleParagraph, body],
      };
      (parent.children as unknown as unknown[])[index] = callout;
      return 'skip';
    });
  };
}
