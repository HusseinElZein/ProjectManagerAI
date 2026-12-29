<script lang="ts">
  // Truncated text that shows its full content in a small non-modal popover on click.
  let { text, class: className = '' }: { text: string; class?: string } = $props();

  let trigger: HTMLElement | undefined = $state();
  let open = $state(false);
  let truncated = $state(false);
  let pos = $state({ top: 0, left: 0, width: 0 });

  $effect(() => {
    void text;
    if (!trigger) return;
    const measure = () => { truncated = (trigger?.scrollWidth ?? 0) > (trigger?.clientWidth ?? 0); };
    measure();
    const observer = new ResizeObserver(measure);
    observer.observe(trigger);
    return () => observer.disconnect();
  });

  // Moved to <body> so no column or card stacking context can cover it.
  function portal(node: HTMLElement) {
    document.body.appendChild(node);
    return { destroy: () => node.remove() };
  }

  function toggle(event: Event) {
    event.stopPropagation();
    if (!trigger || !truncated) return;
    if (!open) {
      const rect = trigger.getBoundingClientRect();
      const width = Math.min(Math.max(rect.width, 280), 360, window.innerWidth - 16);
      pos = { top: rect.top, left: Math.max(8, Math.min(rect.left, window.innerWidth - width - 8)), width };
    }
    open = !open;
  }

  $effect(() => {
    if (!open) return;
    const close = () => (open = false);
    const onKey = (event: KeyboardEvent) => { if (event.key === 'Escape') open = false; };
    const onDown = (event: MouseEvent) => {
      const target = event.target as Node;
      if (!trigger?.contains(target) && !(target instanceof Element && target.closest('[data-reveal-popover]'))) open = false;
    };
    document.addEventListener('mousedown', onDown);
    document.addEventListener('keydown', onKey);
    window.addEventListener('scroll', close, true);
    window.addEventListener('resize', close);
    return () => {
      document.removeEventListener('mousedown', onDown);
      document.removeEventListener('keydown', onKey);
      window.removeEventListener('scroll', close, true);
      window.removeEventListener('resize', close);
    };
  });
</script>

<span class="block min-w-0 {className}">
  <button
    bind:this={trigger}
    type="button"
    class="block w-full truncate rounded text-left {truncated ? 'cursor-pointer hover:bg-neutral-800/60' : 'cursor-default'}"
    aria-expanded={truncated ? open : undefined}
    tabindex={truncated ? 0 : -1}
    onclick={toggle}
  >{text}</button>
</span>
{#if open}
  <div
    use:portal
    data-reveal-popover
    class="fixed z-[1000] max-h-[60vh] overflow-y-auto rounded-lg border border-line bg-surface p-2 text-xs leading-relaxed break-words whitespace-pre-wrap text-neutral-100 shadow-xl"
    style="top: {pos.top}px; left: {pos.left}px; width: {pos.width}px"
    role="tooltip"
    onclick={() => (open = false)}
  >{text}</div>
{/if}
