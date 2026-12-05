<script lang="ts">
  import { DOCUMENT_FILES, DOCUMENT_TITLES, type DocumentKind } from '@pm/core';
  import { notifyError, notifySuccess } from '../toasts.svelte.js';
  import Icon from './Icon.svelte';
  import Modal from './Modal.svelte';

  let { onClose }: { onClose: () => void } = $props();

  const KINDS: DocumentKind[] = ['KANBAN', 'QA_BOARD', 'TEST_CASES', 'QA_RUNS', 'AI_ARCHITECTURE_MAP', 'TECHNICAL_REPORT'];
  const PURPOSE: Record<DocumentKind, string> = {
    KANBAN: 'Development tasks, shown as a board grouped by status',
    QA_BOARD: 'QA items: defects and quality work',
    TEST_CASES: 'Test definitions with expected results',
    QA_RUNS: 'Test executions with actual results, linked to test cases',
    AI_ARCHITECTURE_MAP: 'Architecture, components and dependencies (plain Markdown)',
    TECHNICAL_REPORT: 'Decisions, complexity and debt (plain Markdown)',
  };

  const SEMANTICS = [
    { name: 'completed', meaning: 'This value means the work is finished' },
    { name: 'active', meaning: 'Ordinary ongoing work (the default)' },
    { name: 'blocked', meaning: 'Waiting on something; the overview lists these items' },
    { name: 'passed', meaning: 'For run statuses: the test passed' },
    { name: 'failed', meaning: 'For run statuses: the test failed' },
  ];

  const FIELD_TYPES = [
    { type: 'text', value: 'A string', options: '"markdown": true renders the value as Markdown' },
    { type: 'number', value: 'A number', options: '' },
    { type: 'date', value: 'An ISO string such as "2026-12-05" or "2026-12-05T15:30:00Z"', options: '' },
    { type: 'enum', value: 'One of the declared enum "value"s', options: '"enum": "name", or "QA_BOARD.json#name" to reuse another file\'s enum' },
    { type: 'reference', value: '{ "document": "KANBAN", "id": "TASK-1" }', options: '"document": "KANBAN" restricts the link to that file' },
  ];

  const EXAMPLE = `{
  "enums": {
    "status": [
      { "value": "todo", "label": "To do", "color": "slate", "semantic": "active" },
      { "value": "doing", "label": "Doing", "color": "blue", "semantic": "active" },
      { "value": "blocked", "label": "Blocked", "color": "rose", "semantic": "blocked" },
      { "value": "done", "label": "Done", "color": "emerald", "semantic": "completed" }
    ],
    "priority": [
      { "value": "low", "label": "Low", "color": "slate" },
      { "value": "high", "label": "High", "color": "amber" }
    ]
  },
  "fields": {
    "status": { "type": "enum", "enum": "status", "label": "Status" },
    "priority": { "type": "enum", "enum": "priority", "label": "Priority" },
    "description": { "type": "text", "markdown": true, "label": "Description" },
    "qa": { "type": "reference", "document": "QA_BOARD", "label": "QA record" }
  },
  "items": [
    {
      "id": "TASK-1",
      "title": "Add a health check endpoint",
      "status": "doing",
      "priority": "high",
      "description": "Return **200** with the current revision."
    }
  ],
  "view": { "groupBy": "status", "cardFields": ["priority"] }
}`;

  /**
   * Prompt text a user can hand to an AI coding agent that works in the
   * repository. It carries the whole format so the agent cannot guess.
   */
  const aiPrompt = `Turn this repository into a ProjectManagerAI project. First read the code, README, issue tracker and existing docs to learn the real current work, known defects and main features — the files below must describe this repository's actual state, not generic sample data. Then create a folder named "ProjectManagerAi" in the repository root and create these six files inside it (UTF-8), and finish by verifying them.

FILES TO CREATE (all inside the ProjectManagerAi folder)

1. KANBAN.json — development tasks: what is open, in progress and recently shipped here.
2. QA_BOARD.json — known defects and quality work.
3. TEST_CASES.json — test definitions for the main features, with expected results.
4. QA_RUNS.json — test executions. Create it with an empty "items" list; runs are recorded later.
5. AI_ARCHITECTURE_MAP.md — Markdown: components and their responsibilities, how they depend on each other, external services, and a mermaid diagram of the main flow.
6. TECHNICAL_REPORT.md — Markdown: technical decisions made and why, complexity per area (use a table), and known debt and risks (use callouts). Reference tasks by ID.

THE SHAPE SHARED BY THE FOUR JSON FILES

{
  "enums": {
    "status": [
      { "value": "todo", "label": "To do", "color": "slate", "semantic": "active", "description": "Not started" },
      { "value": "done", "label": "Done", "color": "emerald", "semantic": "completed" }
    ]
  },
  "fields": {
    "status": { "type": "enum", "enum": "status", "label": "Status" },
    "description": { "type": "text", "markdown": true, "label": "Description" },
    "task": { "type": "reference", "document": "KANBAN", "label": "Task" }
  },
  "items": [
    { "id": "TASK-1", "title": "Add a health check", "status": "todo", "description": "Return **200**." }
  ],
  "view": { "groupBy": "status", "cardFields": ["status"] }
}

RULES

- "enums" is optional. Each value: "value" (what items store, lowercase snake_case), "label" (display), "color" (one of: slate, gray, zinc, neutral, stone, red, orange, amber, yellow, lime, green, emerald, teal, cyan, sky, blue, indigo, violet, purple, fuchsia, pink, rose), optional "description", and optional "semantic" — exactly one of: completed (work finished), active (ongoing), blocked (waiting on something), passed, failed (for run statuses). Mark every value that means "finished" as completed and every "waiting on someone" value as blocked; the overview uses these meanings.
- "fields" defines the columns besides "id" and "title". Types: "text" (string; "markdown": true to render as Markdown), "number", "date" (ISO string such as "2026-12-05" or "2026-12-05T15:30:00Z"), "enum" (requires "enum": "<enum name in this file>" or "OTHER_FILE.json#<name>" to reuse another file's enum, e.g. "QA_BOARD.json#priority"), "reference" (value shape { "document": "KANBAN", "id": "TASK-1" }; "document": "<KIND>" restricts the link to that file). Every field may also have "label" and "required": true.
- "items": one object per row. Required: "id" (letters/digits then a dash and number, e.g. TASK-1, QA-3, TC-12 — unique within the file and stable forever; never renumber later) and "title". Then one property per field. An omitted optional field is fine.
- "view": "groupBy" names the enum field whose values become the board columns; "cardFields" lists the fields shown on a card. "enums", "fields" and "view" are optional but strongly recommended.
- No properties beyond this shape, no comments, valid JSON that parses. An enum field's value must be a declared value; a reference must point to an existing item id in the target file.

PER-FILE REQUIREMENTS

- KANBAN.json: enums "status" (workflow with completed/blocked semantics), "priority", "size" (S/M/L); fields "status", "priority", "size", "area" (enum of the codebase's main areas), "description" (text, markdown), "qa" (reference to QA_BOARD). view: groupBy "status", cardFields ["priority", "size", "area"].
- QA_BOARD.json: enums "status" (reported → investigating → fix-ready → verified, plus a waiting-on-someone value with semantic blocked and verified with completed), "severity" (low/minor/major/critical), "category" (functional, regression, performance, usability, …); fields "status", "severity", "category", "steps" (text, markdown — how to reproduce), "task" (reference to KANBAN, when the defect relates to a task). view: groupBy "status".
- TEST_CASES.json: enums "category" (the main features), "priority"; fields "category", "priority", "precondition" (text), "expectedResult" (text, markdown), "task" (reference to KANBAN). No "view" needed.
- QA_RUNS.json: fields "timestamp" (date, required), "status" (enum with passed semantic passed, failed semantic failed, skipped, blocked semantic blocked), "actualResult" (text, markdown), "testCase" (reference to TEST_CASES, required), "task" (reference to KANBAN). items: [].
- AI_ARCHITECTURE_MAP.md and TECHNICAL_REPORT.md: ordinary Markdown. Use headings, tables, task lists, "> [!warning] Title" callouts, and wikilinks between the documents: [[KANBAN|Kanban]], [[TEST_CASES#Section]], [[QA_BOARD|QA Board]]. Include at least one mermaid code fence in the architecture map.

VERIFY BEFORE FINISHING

- Every JSON file parses: node -e "JSON.parse(require('fs').readFileSync('ProjectManagerAi/KANBAN.json','utf8'))" for each.
- Every enum value used by an item is declared in that file's (or the referenced file's) enums.
- Every reference points to an existing item id in the target file.
- Every required field is present on every item.
- The six files are inside the ProjectManagerAi folder.
- Commit the repository with the new ProjectManagerAi folder.`;

  let copied = $state<string | null>(null);

  async function copy(text: string, what: string) {
    try {
      await navigator.clipboard.writeText(text);
      copied = what;
      notifySuccess('Copied to the clipboard');
      setTimeout(() => (copied = null), 2000);
    } catch {
      notifyError('The clipboard is not available here; select the text and copy it manually.');
    }
  }
</script>

<Modal title="Setting up a project" {onClose} width="max-w-3xl">
  <div class="space-y-6">
    <section>
      <h3 class="text-sm font-semibold">1. What a project is</h3>
      <p class="mt-1 text-sm text-muted">
        A project is a Git repository (or any folder) holding some or all of these six files. The prompt in step 3 asks an
        AI to put them in a folder named <code class="font-mono text-xs">ProjectManagerAi</code>, but that is only a
        convention — the app searches the whole folder you link, so the files can sit anywhere in it, at the root or in any
        subfolder, and <strong>Use an existing file…</strong> can point a tab at any file. You do not need all six to
        start, and missing ones can be added at any time.
      </p>
      <ul class="mt-3 divide-y divide-neutral-800/80 overflow-hidden rounded-xl border border-neutral-800/80">
        {#each KINDS as kind (kind)}
          <li class="flex items-baseline gap-3 px-3 py-2 text-sm">
            <code class="w-44 shrink-0 font-mono text-xs text-neutral-200">{DOCUMENT_FILES[kind]}</code>
            <span class="text-muted">{PURPOSE[kind]}</span>
          </li>
        {/each}
      </ul>
    </section>

    <section>
      <h3 class="text-sm font-semibold">2. The format, briefly</h3>
      <p class="mt-1 text-sm text-muted">
        The four JSON files share one shape: <code class="font-mono text-xs">enums</code> (named lists of values),
        <code class="font-mono text-xs">fields</code> (the columns an item can have),
        <code class="font-mono text-xs">items</code> (rows with an <code class="font-mono text-xs">id</code> and a
        <code class="font-mono text-xs">title</code>) and <code class="font-mono text-xs">view</code> (which field makes
        the board columns). The two Markdown files are ordinary Markdown with tables, callouts, math, diagrams and
        <code class="font-mono text-xs">[[wikilinks]]</code> between the documents.
      </p>

      <div class="mt-3 grid gap-3 md:grid-cols-2">
        <div class="rounded-xl border border-neutral-800/80 p-3">
          <h4 class="text-xs font-semibold text-neutral-200">What a value means</h4>
          <p class="mt-1 text-xs text-muted">An enum value can declare a meaning; the overview builds on it.</p>
          <ul class="mt-2 space-y-1.5">
            {#each SEMANTICS as entry (entry.name)}
              <li class="text-xs"><code class="font-mono text-neutral-200">{entry.name}</code> <span class="text-muted">— {entry.meaning}</span></li>
            {/each}
          </ul>
        </div>
        <div class="rounded-xl border border-neutral-800/80 p-3">
          <h4 class="text-xs font-semibold text-neutral-200">Field types</h4>
          <ul class="mt-2 space-y-1.5">
            {#each FIELD_TYPES as entry (entry.type)}
              <li class="text-xs">
                <code class="font-mono text-neutral-200">{entry.type}</code>
                <span class="text-muted">— {entry.value}{entry.options ? `; ${entry.options}` : ''}</span>
              </li>
            {/each}
          </ul>
        </div>
      </div>

      <details class="mt-3">
        <summary class="cursor-pointer text-sm font-medium text-neutral-300 select-none">A complete working example: <code class="font-mono text-xs">KANBAN.json</code> (copyable)</summary>
        <p class="mt-2 text-xs text-muted">
          A minimal Kanban file. The other three JSON files follow the same shape; the two Markdown files are free-form.
        </p>
        <div class="relative mt-3">
          <pre class="max-h-72 overflow-y-auto rounded-xl border border-neutral-800/80 bg-[#0e0e10] p-4 font-mono text-xs leading-relaxed text-neutral-300">{EXAMPLE}</pre>
          <button class="btn absolute top-2.5 right-2.5 bg-neutral-800 px-2 py-1 text-xs" type="button" onclick={() => copy(EXAMPLE, 'example')}>
            {copied === 'example' ? 'Copied' : 'Copy example'}
          </button>
        </div>
      </details>
    </section>

    <section>
      <h3 class="text-sm font-semibold">3. Let an AI set the repository up</h3>
      <p class="mt-1 text-sm text-muted">
        The prompt below carries the whole format, so the agent does not have to guess. Paste it into your coding agent
        (Copilot, Cursor, Claude Code, …) inside the repository. It reads the repository first and fills the files with
        its real tasks, defects and features, then verifies what it wrote. Each missing file's tab in the app also has a
        smaller prompt for generating just that one file later.
      </p>
      <div class="relative mt-3">
        <pre class="max-h-96 overflow-y-auto rounded-xl border border-neutral-800/80 bg-[#0e0e10] p-4 font-mono text-xs leading-relaxed whitespace-pre-wrap text-neutral-300">{aiPrompt}</pre>
        <button class="btn absolute top-2.5 right-2.5 bg-neutral-800 px-2 py-1 text-xs" type="button" onclick={() => copy(aiPrompt, 'prompt')}>
          {copied === 'prompt' ? 'Copied' : 'Copy prompt'}
        </button>
      </div>
    </section>

    <section>
      <h3 class="text-sm font-semibold">4. Or let the app create the files</h3>
      <p class="mt-1 text-sm text-muted">
        Opening a tab whose file is missing offers <strong>Create file</strong> with a sensible starting structure — no
        items, just fields and columns you can change. You can also point a tab at an existing file with another name or
        location via <strong>Use an existing file…</strong>.
      </p>
    </section>

    <section>
      <h3 class="text-sm font-semibold">5. Link the folder here</h3>
      <p class="mt-1 text-sm text-muted">
        In the Projects dialog, enter the folder's path as this machine (or the container) sees it and click
        <strong>Link</strong>. The app finds the files by itself and remembers the folder for next time, like a desktop
        Git client. From then on every edit in the app writes straight to those files, and every edit made outside the
        app appears here on its own.
      </p>
    </section>
  </div>

  {#snippet footer()}
    <button class="btn btn-primary" type="button" onclick={onClose}>Got it</button>
  {/snippet}
</Modal>

<style>
  /* Keep the prompt and example selectable even though buttons sit on top of them. */
  pre {
    user-select: text;
  }
</style>
