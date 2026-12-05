import { describe, expect, it } from 'vitest';
import { renderMarkdown } from '../src/index.js';

const render = (source: string) => renderMarkdown(source);

describe('renderMarkdown', () => {
  it('renders GFM tables, task lists and Mermaid blocks', async () => {
    const html = await render('# Title\n\n| A | B |\n| - | - |\n| 1 | 2 |\n\n- [x] done\n\n```mermaid\nflowchart LR\n  A --> B\n```\n');
    expect(html).toContain('<h1 id="user-content-title">Title</h1>');
    expect(html).toContain('<table>');
    expect(html).toContain('<td>2</td>');
    expect(html).toContain('type="checkbox"');
    expect(html).toMatch(/<code class="language-mermaid">flowchart LR/);
  });

  it('leaves a malformed Mermaid diagram as an isolated block instead of failing the document', async () => {
    const html = await render('Before\n\n```mermaid\nthis is ][ not mermaid\n```\n\nAfter');
    expect(html).toContain('<p>Before</p>');
    expect(html).toContain('<p>After</p>');
    expect(html).toContain('language-mermaid');
  });

  it('strips scripts, event handlers and script URLs', async () => {
    const html = await render([
      '<script>alert(1)</script>',
      '<img src="x.png" onerror="alert(1)">',
      '[bad](javascript:alert(1))',
      '<a href="jAvAsCrIpT:alert(1)">x</a>',
      '<iframe src="https://evil.example"></iframe>',
      '<div onclick="alert(1)" style="position:fixed">raw</div>',
    ].join('\n\n'));
    expect(html).not.toMatch(/<script|<iframe|onclick|onerror|javascript:/i);
  });

  it('opens external links safely and rewrites relative ones', async () => {
    const html = await renderMarkdown('[site](https://example.com) [doc](docs/x.md) ![img](./assets/a.png)', {
      resolveUrl: (url) => `/api/file?path=${encodeURIComponent(url)}`,
    });
    expect(html).toContain('href="https://example.com"');
    expect(html).toContain('target="_blank"');
    expect(html).toContain('rel="noopener noreferrer"');
    expect(html).toContain('href="/api/file?path=docs%2Fx.md"');
    expect(html).toContain('src="/api/file?path=.%2Fassets%2Fa.png"');
  });

  it('renders wikilinks and embeds, and leaves unresolved ones as text', async () => {
    const html = await renderMarkdown('See [[KANBAN#Tasks|the board]] and ![[assets/diagram.png]]. Missing: [[Nowhere]].', {
      resolveWiki: (target) => (target.startsWith('KANBAN') ? '#/p/kanban' : target.endsWith('.png') ? `/img/${target}` : null),
    });
    expect(html).toContain('<a href="#/p/kanban" class="wikilink">the board</a>');
    expect(html).toContain('src="/img/assets/diagram.png"');
    expect(html).toContain('[[Nowhere]]');
    expect(html).not.toContain('href="/img/assets');
  });

  it('renders Obsidian callouts with their type and folding marker', async () => {
    const html = await render('> [!warning]- Watch out\n> Body **text**\n> more');
    expect(html).toMatch(/<div class="callout callout-warning" data-callout="warning" data-fold="-">/);
    expect(html).toContain('callout-title');
    expect(html).toContain('Watch out');
    expect(html).toContain('<strong>text</strong>');
  });

  it('gives headings sanitized ids so in-document links have targets', async () => {
    const html = await render('## 1. Getting started\n\nSee [the next section](#2-details) and [the top](#1-getting-started).\n\n## 2. Details\n');
    expect(html).toContain('<h2 id="user-content-1-getting-started"');
    expect(html).toContain('<h2 id="user-content-2-details"');
    expect(html).toContain('href="#2-details"');
  });

  it('renders mathematical notation', async () => {
    const html = await render('Inline $a^2 + b^2 = c^2$ and a block:\n\n$$\n\\int_0^1 x\\,dx\n$$');
    expect(html.match(/class="katex"/g)?.length).toBe(2);
  });
});
