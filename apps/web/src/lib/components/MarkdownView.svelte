<script lang="ts">
  import { tick } from 'svelte';
  import { renderMarkdown, type DocumentKind } from '@pm/core';
  import { store } from '../store.svelte.js';
  import { router, pageFor } from '../router.svelte.js';
  import { renderDiagrams, urlResolver, wikiResolver, type LinkContext } from '../markdown.js';

  let {
    source,
    documentKind = null,
    inline = false,
    class: className = '',
  }: { source: string; documentKind?: DocumentKind | null; inline?: boolean; class?: string } = $props();

  let element: HTMLElement | undefined = $state();
  let html = $state('');
  // Guards against out-of-order async renders; also keys Mermaid element IDs so they stay unique.
  let renderId = 0;

  $effect(() => {
    const text = source;
    const kind = documentKind;
    const my = ++renderId;
    void (async () => {
      let rendered: string;
      try {
        const context: LinkContext | null =
          kind && store.project !== null
            ? {
                documentFile: store.state(kind)?.file ?? '',
                hrefFor: (document) => router.href(store.project, pageFor(document)),
                fileUrl: (relative) => store.fileUrl(relative),
                resolveRelative: (file, target) => store.resolveRelative(file, target),
              }
            : null;
        rendered = await renderMarkdown(text, {
          resolveWiki: context ? wikiResolver(context) : undefined,
          resolveUrl: context ? urlResolver(context) : undefined,
        });
      } catch (error) {
        const message = error instanceof Error ? error.message : String(error);
        rendered = `<p class="mermaid-error">Markdown could not be rendered: ${escapeHtml(message)}</p>`;
      }
      if (my !== renderId) return;
      html = rendered;
      await tick();
      if (my !== renderId || !element) return;
      try {
        await renderDiagrams(element, my);
      } catch {
        // Diagram errors are shown inline; nothing else to do.
      }
    })();
  });

  function escapeHtml(text: string): string {
    return text.replace(/[&<>"']/g, (character) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[character] ?? character);
  }
</script>

{#if inline}
  <span bind:this={element} class="inline break-words text-sm [&_p]:my-0.5 [&_ul]:my-0.5 [&_ol]:my-0.5 {className}">{@html html}</span>
{:else}
  <div bind:this={element} class="md {className}">{@html html}</div>
{/if}
