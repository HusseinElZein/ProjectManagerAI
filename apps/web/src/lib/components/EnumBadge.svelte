<script lang="ts">
  import { SEMANTIC_GLYPH, SEMANTIC_LABEL, toneClass } from '../format.js';
  import type { EnumValue } from '@pm/core';

  let { entry, size = 'sm' }: { entry: EnumValue; size?: 'xs' | 'sm' } = $props();
  const glyph = $derived(entry.semantic ? SEMANTIC_GLYPH[entry.semantic] : null);
</script>

<span
  class="badge {toneClass(entry.color)} {size === 'xs' ? 'px-1 py-0 text-[11px]' : ''}"
  title={[entry.semantic ? SEMANTIC_LABEL[entry.semantic] : '', entry.description ?? ''].filter(Boolean).join(' — ')}
>
  {#if glyph}<span aria-hidden="true">{glyph}</span>{/if}
  {entry.label ?? entry.value}
</span>
