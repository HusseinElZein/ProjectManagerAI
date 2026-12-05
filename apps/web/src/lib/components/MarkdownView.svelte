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

  /** Finds a heading by id; sanitized ids carry the `user-content-` prefix. */
  function findHeading(id: string): HTMLElement | null {
    const clean = decodeURIComponent(id);
    return document.getElementById(clean) ?? document.getElementById(`user-content-${clean}`);
  }

  function scrollToHeading(id: string): void {
    const target = findHeading(id);
    target?.scrollIntoView({ behavior: 'smooth', block: 'start' });
  }

  /**
   * In-document anchors (`[text](#a-heading)`) must not reach the hash router:
   * they scroll to the heading here, and the URL fragment is swapped silently so
   * the route is untouched. Wikilinks with a fragment (`[[KANBAN#Field]]`) first
   * let the router render the target document, then scroll once it exists.
   */
  function handleClick(event: MouseEvent): void {
    const anchor = (event.target as HTMLElement).closest('a');
    if (!anchor) return;
    const href = anchor.getAttribute('href') ?? '';
    if (!href.startsWith('#')) return;
    const fragment = href.slice(1);
    if (fragment.startsWith('/p/')) {
      const section = fragment.slice(fragment.indexOf('#') + 1);
      event.preventDefault();
      window.location.hash = `#${fragment.slice(0, fragment.indexOf('#'))}`;
      const deadline = Date.now() + 4000;
      const timer = window.setInterval(() => {
        const target = findHeading(section);
        if (target || Date.now() > deadline) {
          window.clearInterval(timer);
          if (target) scrollToHeading(section);
        }
      }, 150);
    } else {
      event.preventDefault();
      history.replaceState(null, '', `#${fragment}`);
      scrollToHeading(fragment);
    }
  }
</script>

{#if inline}
  <!-- svelte-ignore a11y_click_events_have_key_events, a11y_no_static_element_interactions -->
  <span bind:this={element} class="inline break-words text-sm [&_p]:my-0.5 [&_ul]:my-0.5 [&_ol]:my-0.5 {className}" onclick={handleClick}>{@html html}</span>
{:else}
  <!-- svelte-ignore a11y_click_events_have_key_events, a11y_no_static_element_interactions -->
  <div bind:this={element} class="md {className}" onclick={handleClick}>{@html html}</div>
{/if}
