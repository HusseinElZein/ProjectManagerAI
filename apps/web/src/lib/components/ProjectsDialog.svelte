<script lang="ts">
  import { router } from '../router.svelte.js';
  import { store } from '../store.svelte.js';
  import { notifySuccess } from '../toasts.svelte.js';
  import Confirm from './Confirm.svelte';
  import FolderBrowserDialog from './FolderBrowserDialog.svelte';
  import Icon from './Icon.svelte';
  import Modal from './Modal.svelte';
  import SetupGuide from './SetupGuide.svelte';

  let { onClose }: { onClose: () => void } = $props();

  let path = $state('');
  let busy = $state(false);
  let removing = $state<{ id: string; name: string } | null>(null);
  let guideOpen = $state(false);
  let browsing = $state(false);

  const example = 'C:\\Users\\you\\projects\\checkout-service';

  async function link() {
    const target = path.trim();
    if (target === '' || busy) return;
    busy = true;
    const id = await store.link(target);
    busy = false;
    if (id) {
      notifySuccess(`Linked ${target}`);
      path = '';
      router.go(id, 'overview');
      onClose();
    }
  }

  async function unlink() {
    if (!removing) return;
    const id = removing.id;
    await store.unlink(id);
    if (store.project === id) store.open(null);
    notifySuccess(`Removed ${removing.name} from the list. Its files were not changed.`);
    removing = null;
  }
</script>

<Modal title="Projects" {onClose} width="max-w-xl">
  <div class="space-y-5">
    <form
      class="space-y-2"
      onsubmit={(event) => {
        event.preventDefault();
        void link();
      }}
    >
      <label class="label" for="pm-link-path">Link a folder</label>
      <div class="flex gap-2">
        <input id="pm-link-path" class="input min-w-0 flex-1 font-mono text-xs" placeholder={example} bind:value={path} disabled={busy} required autocomplete="off" spellcheck="false" />
        <button class="btn shrink-0" type="button" disabled={busy} onclick={() => (browsing = true)} title="Browse folders">
          <Icon name="search" size={14} />Browse…
        </button>
        <button class="btn btn-primary shrink-0" type="submit" disabled={busy || path.trim() === ''}>
          <Icon name="plus" />{busy ? 'Linking…' : 'Link'}
        </button>
      </div>
      <button class="btn btn-ghost -mb-1 text-xs" type="button" onclick={() => (guideOpen = true)}>
        <Icon name="info" size={14} />Not set up yet? Open the setup guide
      </button>
      <p class="text-xs text-muted">
        The folder is searched for <code class="font-mono">KANBAN.json</code>, <code class="font-mono">QA_BOARD.json</code>,
        <code class="font-mono">TEST_CASES.json</code>, <code class="font-mono">QA_RUNS.json</code>,
        <code class="font-mono">AI_ARCHITECTURE_MAP.md</code> and <code class="font-mono">TECHNICAL_REPORT.md</code> — at
        its root or inside it, for example in a <code class="font-mono">ProjectManagerAi</code> folder; files that are
        missing can be created from their page.
      </p>
    </form>

    <div>
      <h3 class="mb-2 text-sm font-medium">Linked projects</h3>
      {#if store.projects.length === 0}
        <p class="rounded-xl border border-dashed border-line px-4 py-6 text-center text-sm text-muted">No projects linked yet.</p>
      {:else}
        <ul class="space-y-1">
          {#each store.projects as project (project.id)}
            <li class="flex items-center gap-3 rounded-xl px-3 py-2 transition-colors {store.project === project.id ? 'bg-neutral-800/70' : 'hover:bg-neutral-900'}">
              <button class="min-w-0 flex-1 text-left" type="button" onclick={() => { router.go(project.id, 'overview'); onClose(); }}>
                <span class="block truncate text-sm font-medium">{project.name}</span>
                <span class="block truncate font-mono text-xs text-muted" title={project.path}>{project.path}</span>
              </button>
              {#if project.unavailable}
                <span class="badge bg-red-500/15 text-red-400" title={project.unavailable}>unavailable</span>
              {/if}
              <button class="btn btn-ghost px-2 text-neutral-400 hover:text-red-400" type="button" aria-label="Remove {project.name} from the list" onclick={() => (removing = { id: project.id, name: project.name })}>
                <Icon name="x" size={14} />
              </button>
            </li>
          {/each}
        </ul>
      {/if}
    </div>
  </div>
</Modal>

{#if browsing}
  <FolderBrowserDialog initialPath={path} onChoose={(chosen) => { path = chosen; browsing = false; }} onClose={() => (browsing = false)} />
{/if}

{#if guideOpen}
  <SetupGuide onClose={() => (guideOpen = false)} />
{/if}

{#if removing}
  <Confirm
    title="Remove {removing.name}?"
    message="The folder disappears from this list. Nothing inside it is changed or deleted."
    confirmLabel="Remove"
    onConfirm={unlink}
    onCancel={() => (removing = null)}
  />
{/if}
