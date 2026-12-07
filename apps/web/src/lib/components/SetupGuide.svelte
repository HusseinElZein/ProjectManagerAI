<script lang="ts">
  import { DOCUMENT_FILES, DOCUMENT_TITLES, type DocumentKind } from '@pm/core';
  import { notifyError, notifySuccess } from '../toasts.svelte.js';
  import Icon from './Icon.svelte';
  import Modal from './Modal.svelte';

  let { onClose }: { onClose: () => void } = $props();

  const KINDS: DocumentKind[] = ['KANBAN', 'QA_BOARD', 'TEST_CASES', 'QA_RUNS', 'AI_ARCHITECTURE_MAP', 'TECHNICAL_REPORT', 'ARCHIVE'];
  const PURPOSE: Record<DocumentKind, string> = {
    KANBAN: 'Development tasks, shown as a board grouped by status',
    QA_BOARD: 'QA items: defects and quality work',
    TEST_CASES: 'Test definitions with expected results',
    QA_RUNS: 'Test executions with actual results, linked to test cases',
    AI_ARCHITECTURE_MAP: 'Architecture, components and dependencies (plain Markdown)',
    TECHNICAL_REPORT: 'Decisions, complexity and debt (plain Markdown)',
    ARCHIVE: 'Items removed from the boards through archiving (plain Markdown)',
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

  /** A complete, valid example per file. */
  const EXAMPLES: Record<DocumentKind, string> = {
    KANBAN: `{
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
}`,
    QA_BOARD: `{
  "enums": {
    "status": [
      { "value": "open", "label": "Open", "color": "rose", "semantic": "active" },
      { "value": "investigating", "label": "Investigating", "color": "amber", "semantic": "active" },
      { "value": "waiting", "label": "Waiting for information", "color": "orange", "semantic": "blocked" },
      { "value": "verified", "label": "Verified fixed", "color": "emerald", "semantic": "completed" },
      { "value": "wontfix", "label": "Won't fix", "color": "gray" }
    ],
    "severity": [
      { "value": "minor", "label": "Minor", "color": "slate" },
      { "value": "major", "label": "Major", "color": "amber" },
      { "value": "critical", "label": "Critical", "color": "rose" }
    ]
  },
  "fields": {
    "status": { "type": "enum", "enum": "status", "label": "Status" },
    "severity": { "type": "enum", "enum": "severity", "label": "Severity" },
    "steps": { "type": "text", "markdown": true, "label": "Steps to reproduce" },
    "task": { "type": "reference", "document": "KANBAN", "label": "Task" }
  },
  "items": [
    {
      "id": "QA-1",
      "title": "Cart keeps a declined item",
      "status": "open",
      "severity": "critical",
      "steps": "1. Pay with a declined card\\n2. The item stays in the cart",
      "task": { "document": "KANBAN", "id": "TASK-1" }
    }
  ],
  "view": { "groupBy": "status", "cardFields": ["severity"] }
}`,
    TEST_CASES: `{
  "enums": {
    "category": [
      { "value": "checkout", "label": "Checkout", "color": "indigo" },
      { "value": "payments", "label": "Payments", "color": "teal" }
    ],
    "priority": [
      { "value": "high", "label": "High", "color": "amber" },
      { "value": "low", "label": "Low", "color": "slate" }
    ]
  },
  "fields": {
    "category": { "type": "enum", "enum": "category", "label": "Category" },
    "priority": { "type": "enum", "enum": "priority", "label": "Priority" },
    "expectedResult": { "type": "text", "markdown": true, "label": "Expected result" },
    "task": { "type": "reference", "document": "KANBAN", "label": "Task" }
  },
  "items": [
    {
      "id": "TC-1",
      "title": "Successful card payment",
      "category": "payments",
      "priority": "high",
      "expectedResult": "The cart is cleared and the order appears with status **paid**.",
      "task": { "document": "KANBAN", "id": "TASK-1" }
    }
  ],
  "view": { "groupBy": "category", "cardFields": ["priority"] }
}`,
    QA_RUNS: `{
  "enums": {
    "status": [
      { "value": "passed", "label": "Passed", "color": "emerald", "semantic": "passed" },
      { "value": "failed", "label": "Failed", "color": "rose", "semantic": "failed" },
      { "value": "blocked", "label": "Blocked", "color": "orange", "semantic": "blocked" },
      { "value": "skipped", "label": "Skipped", "color": "gray" }
    ]
  },
  "fields": {
    "timestamp": { "type": "date", "label": "Timestamp", "required": true },
    "status": { "type": "enum", "enum": "status", "label": "Result", "required": true },
    "actualResult": { "type": "text", "markdown": true, "label": "Actual result" },
    "testCase": { "type": "reference", "document": "TEST_CASES", "label": "Test case", "required": true },
    "task": { "type": "reference", "document": "KANBAN", "label": "Task" }
  },
  "items": [
    {
      "id": "RUN-1",
      "timestamp": "2026-12-05T14:20:00Z",
      "status": "passed",
      "actualResult": "Staging, checkout flow: cart cleared, order **paid**.",
      "testCase": { "document": "TEST_CASES", "id": "TC-1" }
    }
  ]
}`,
    AI_ARCHITECTURE_MAP: [
      '# Architecture',
      '',
      'The service is a small HTTP API with a Postgres database.',
      '',
      '```mermaid',
      'flowchart LR',
      '  Client --> API --> Database',
      '  API --> Provider[Payment provider]',
      '```',
      '',
      '> [!note] Naming',
      '> "Intent" always means a payment intent.',
      '',
      '## Components',
      '',
      '- **API** — HTTP handlers, no business logic. Tracked in [[KANBAN|the task board]].',
      '- **Payments** — idempotency keys and retries. Risks in [[TECHNICAL_REPORT#Debt]].',
      '',
    ].join('\n'),
    TECHNICAL_REPORT: [
      '# Technical report',
      '',
      '## Decisions',
      '',
      '### Idempotency keys on payment intents',
      '**Status:** decided (TASK-1). Retries replay the stored response instead of charging twice.',
      '',
      '## Complexity',
      '',
      '| Area | Complexity | Reason |',
      '| --- | --- | --- |',
      '| Payments | High | Retries and idempotency |',
      '| Cart | Low | Plain CRUD |',
      '',
      '> [!warning] Debt',
      '> The ledger export scans the whole table — tracked as TASK-5.',
      '',
    ].join('\n'),
    ARCHIVE: [
      '# Archive',
      '',
      '## TASK-9 — Replace the polling refresh',
      '',
      '- Archived: 2026-12-05T10:12:00Z',
      '- Source: KANBAN.json',
      '- Status: done',
      '- Description: Superseded by the WebSocket push; kept for reference.',
      '',
    ].join('\n'),
  };

  /**
   * The project-manager skills the prompt creates in the repository, adapted
   * from the proven Planu process. Shown here so they can be read or copied
   * on their own as well.
   */
  const SKILL_READ = `---
name: pm-boards
description: Read and track work through the ProjectManagerAi boards (ProjectManagerAi/*.json). Use at the START of every task or command in this repo — before doing the work — to check status and place the task on the board; and whenever the user asks what is tested, what is missing, what is blocked, what is next, project status, priorities, or go-live readiness, or asks to track/plan/organize work. This is the project-management entry point for this repo.
---

# Project boards — read & track everything through them

The owner tracks the whole project through the JSON files in ProjectManagerAi/:

- KANBAN.json — development tasks: the workflow statuses, priorities, and what to do next.
- QA_BOARD.json — defects and quality work: open, investigating, blocked (waiting on the owner), verified fixed, and the bug history (won't-fix stays listed).
- TEST_CASES.json — what is tested and what is expected.
- QA_RUNS.json — proof: one item per executed test run with timestamp, result and what actually happened.

Read them before acting. Never rely on memory of what the files said in an earlier session — the owner may have moved items in between. KANBAN.view.groupBy defines the board columns.

The owner tracks the whole project through the JSON files in ProjectManagerAi/:

- KANBAN.json — development tasks: the workflow statuses, priorities, and what to do next.
- QA_BOARD.json — defects and quality work: open, investigating, blocked (waiting on the owner), verified fixed, and the bug history (won't-fix stays listed).
- TEST_CASES.json — what is tested and what is expected.
- QA_RUNS.json — proof: one item per executed test run with timestamp, result and what actually happened.
- archive.md — items that left the boards through archiving. Read it for history; never bring an archived id back without being asked.

Read them before acting. Never rely on memory of what the files said in an earlier session — the owner may have moved items in between. KANBAN.view.groupBy defines the board columns.

## Placing a task on the boards

When the user gives a command or task, first locate where it fits:

- It fixes something with a status whose semantic is "completed" that broke again → it is a bug: do the work, log a QA_RUNS entry proving the fix, and add the bug to QA_BOARD.
- It belongs to an item whose status semantic is "blocked" → say what the item is blocked on. If the block is the owner's (a decision, keys, a domain), ask for it — do not build around a block the owner must lift. If the block is code, it is simply the task.
- It is new work → create a KANBAN item with an active status value; move it to the completed value only after it is tested and verified, noting the proof.
- It is a decision (pricing, product behaviour, legal, providers) → surface it as its own item and ask; do not guess and build on the guess.
- It is future work the owner explicitly defers → create it with a backlog/deferred status value; never silently dropped.

## Answering "what is our next step?" (and similar status questions)

For loose directives ("what now?", "status?", "what's missing?"), sort through the files in this order:

1. Blocked items: name what only the owner can unblock — those are the owner's own next steps, listed separately from actionable work.
2. Open tasks and QA items ordered by the priority enum: pick the highest item that is not completed and not blocked. Say in one line what it is.
3. Unverified work: items marked completed without a QA run proving it — propose verifying them first.

Recommend ONE next step (not a dump of the list). If it needs a decision, ask for the decision instead of starting to build.

## Keeping the boards true

- Never give an item a completed status that was not actually executed and verified in this or a logged run. "Covered by an automated test" is noted as such in the item's description, not recorded as a verified pass.
- When code behind a completed item changes, reset that item to an active status until it is re-run.
- Blocked items stay blocked until the block itself is gone; then move them with a note naming what unblocked them.
- History is kept, never deleted: verified and won't-fix QA items stay on the board; QA_RUNS entries are never edited or removed. When the owner asks to remove an obsolete item from a board, archive it (see pm-boards-update) instead of deleting it.
- The app's overview derives from these files — the "semantic" meanings drive the completed and blocked counts, so keep them truthful.

Related: updating the boards after work — use the pm-boards-update skill.`;

  const SKILL_UPDATE = `---
name: pm-boards-update
description: Update the ProjectManagerAi boards (ProjectManagerAi/*.json) after a test run, bug fix, deploy, decision, or any status change. Use when the user says a test run happened, asks to log/record results, reports a bug as fixed or found, makes a decision, completes or defers work, or asks to refresh/update the boards, kanban, or run log.
---

# Project boards — update procedure

Two different kinds of change:

- QA_RUNS.json — the run log: executed test passes only (a browser QA pass, an automated test sweep, a staging deploy test). Doc edits, config tweaks, decisions and small fixes do NOT get a run entry.
- KANBAN.json and QA_BOARD.json — the boards themselves: items move whenever the state changes, with or without a run.

## Writing a run entry in QA_RUNS.json

Append one item per run (ids RUN-1, RUN-2, …, newest last) when an actual test pass happened:

- timestamp — ISO 8601 date-time of the run, with an explicit timezone suffix: 2026-12-05T14:20:00Z or 2026-12-05T14:20:00+01:00 — never a timezone-less date-time like 2026-12-05T00:00:00. A plain date (2026-12-05) is also valid.
- testCase — a reference to the TEST_CASES item that was executed; split a big pass into several runs, one per case or area.
- status — the result: passed, failed, blocked or skipped.
- actualResult — Markdown recording what was actually done and seen: environment and scope ("staging, checkout flow"), setup state (database reset? keys present?), exact automated test numbers ("312 passed, 2 failed"), what PASSED and what FAILED, and for failures: symptom → root cause → the QA_BOARD item that tracks it.
- task — optional reference to the KANBAN task this run verified.

Rule of thumb: if actualResult would be shorter than two sentences, it is not a run — it is a board update only.

Honesty rule: record what was actually executed and observed. Never write "passed" for something only reasoned about. Distinguish evidence seen in a browser from evidence read from logs or a database.

Format rule: the viewer validates the whole file and rejects it on any format violation. Date values must be a plain ISO date (2026-12-05) or a date-time with an explicit timezone suffix (2026-12-05T14:20:00Z or 2026-12-05T14:20:00+01:00) — never a timezone-less date-time (2026-12-05T00:00:00). After every edit, re-validate all the JSON files (parse and check every field value against the format) and only report done when they all pass.

## Updating the boards (every change, with or without a run)

- Move every task the work verified to the completed status value, with the date and a reference to the run that proved it in the description.
- Move tasks the work disproved back to an active status — a code change under a completed task always resets that task.
- Update blocked items only when the block itself changed; name the unblocking fact in the description.
- New work → active; explicitly deferred work → the backlog value; decisions → their own item awaiting the owner.
- Newly found bugs become QA_BOARD items with the failing evidence in steps; mark one verified (or won't fix) only after the fix is proven — open bugs stay open.
- Keep the files consistent in the same change: when a run happens, the run entry and the board moves land together.
- Do not delete history: verified and won't-fix items stay on the boards, past runs stay in the log. When the owner asks to take an obsolete item off a board, archive it (below) instead of deleting it.
- Do not write run entries for small changes (doc edits, config, decisions, single fixes) — the board note is enough.
- Do not duplicate test case detail: runs reference TEST_CASES items; the case holds the steps, the run holds the outcome.

## Archiving an item (ProjectManagerAi/archive.md)

When something should leave a board but its history matters — obsolete work, a won't-fix defect, an item superseded by a better one — archive it instead of deleting it. The app's Archive button does exactly this too, so keep the format identical:

1. If ProjectManagerAi/archive.md does not exist, create it with the single heading "# Archive".
2. Remove the item from its JSON file and append one section per archived item:

   ## TASK-12 — Rate-limit checkout

   - Archived: 2026-12-05T14:20:00Z
   - Source: KANBAN.json
   - <field>: <value> — one bullet per field the item had

3. In the same change, remove references pointing at the archived id from the other JSON files (delete the reference property).
4. Never reuse an archived id and never edit or reorder existing sections — append only.`;

  /**
   * Prompt text a user can hand to an AI coding agent that works in the
   * repository. It carries the whole format, per-file examples and the two
   * project-manager skills, so the agent cannot guess.
   */
  const aiPrompt = `Turn this repository into a ProjectManagerAI project. First read the code, README, issue tracker and existing docs to learn the real current work, known defects and main features — the files below must describe this repository's actual state, not generic sample data. Then create a folder named "ProjectManagerAi" in the repository root and create these seven files inside it (UTF-8), and finish by verifying them.

IMPORTANT: the enums, statuses, fields and file names inside the files are proven defaults, not requirements. Keep the JSON shape exactly, but adapt everything inside it to whatever makes sense for THIS project: its own workflow statuses, its own priority scale, its own categories and fields. Add, rename or drop enums and fields freely.

FILES TO CREATE (all inside the ProjectManagerAi folder)

1. KANBAN.json — development tasks: what is open, in progress and recently shipped here.
2. QA_BOARD.json — known defects and quality work.
3. TEST_CASES.json — test definitions for the main features, with expected results.
4. QA_RUNS.json — test executions. Create it with an empty "items" list; runs are recorded later.
5. AI_ARCHITECTURE_MAP.md — Markdown: components and their responsibilities, how they depend on each other, external services, and a mermaid diagram of the main flow.
6. TECHNICAL_REPORT.md — Markdown: technical decisions made and why, complexity per area (use a table), and known debt and risks (use callouts). Reference tasks by ID.
7. archive.md — the archive of items removed from the boards. Create it with the single heading "# Archive" and nothing else. See ARCHIVING below for how it is used.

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
- "fields" defines the columns besides "id" and "title". Types: "text" (string; "markdown": true to render as Markdown), "number", "date" (ISO string: a plain date "2026-12-05", or a date-time with an explicit timezone suffix "2026-12-05T15:30:00Z" / "2026-12-05T15:30:00+01:00" — a timezone-less date-time such as "2026-12-05T00:00:00" is INVALID and the whole file is rejected), "enum" (requires "enum": "<enum name in this file>" or "OTHER_FILE.json#<name>" to reuse another file's enum, e.g. "QA_BOARD.json#priority"), "reference" (value shape { "document": "KANBAN", "id": "TASK-1" }; "document": "<KIND>" restricts the link to that file). Every field may also have "label" and "required": true.
- "items": one object per row. Required: "id" (letters/digits then a dash and number, e.g. TASK-1, QA-3, TC-12 — unique within the file and stable forever; never renumber later) and "title". Then one property per field. An omitted optional field is fine.
- "view": "groupBy" names the enum field whose values become the board columns; "cardFields" lists the fields shown on a card. "enums", "fields" and "view" are optional but strongly recommended.
- No properties beyond this shape, no comments, valid JSON that parses. An enum field's value must be a declared value; a reference must point to an existing item id in the target file.

PER-FILE REQUIREMENTS AND EXAMPLES

KANBAN.json — workflow statuses with completed/blocked semantics, a priority scale, sizes if useful; fields "status", "priority", "size", "area" (enum of the codebase's main areas), "description" (text, markdown), "qa" (reference to QA_BOARD). view: groupBy "status", cardFields ["priority", "size", "area"]. Example:

${'{ "enums": { "status": [ { "value": "todo", "label": "To do", "color": "slate", "semantic": "active" }, { "value": "doing", "label": "Doing", "color": "blue", "semantic": "active" }, { "value": "blocked", "label": "Blocked", "color": "rose", "semantic": "blocked" }, { "value": "done", "label": "Done", "color": "emerald", "semantic": "completed" } ], "priority": [ { "value": "low", "label": "Low", "color": "slate" }, { "value": "high", "label": "High", "color": "amber" } ] }, "fields": { "status": { "type": "enum", "enum": "status", "label": "Status" }, "priority": { "type": "enum", "enum": "priority", "label": "Priority" }, "description": { "type": "text", "markdown": true, "label": "Description" } }, "items": [ { "id": "TASK-1", "title": "Add a health check", "status": "todo", "priority": "high" } ], "view": { "groupBy": "status", "cardFields": ["priority"] } }'}

QA_BOARD.json — statuses for reported → investigating → fix-ready → verified (completed), a waiting-on-someone value (blocked), optionally won't-fix for history; "severity" and "category" enums; fields "status", "severity", "category", "steps" (text, markdown — how to reproduce), "task" (reference to KANBAN). view: groupBy "status". Example:

${'{ "enums": { "status": [ { "value": "open", "label": "Open", "color": "rose", "semantic": "active" }, { "value": "waiting", "label": "Waiting for information", "color": "orange", "semantic": "blocked" }, { "value": "verified", "label": "Verified fixed", "color": "emerald", "semantic": "completed" } ], "severity": [ { "value": "minor", "label": "Minor", "color": "slate" }, { "value": "critical", "label": "Critical", "color": "rose" } ] }, "fields": { "status": { "type": "enum", "enum": "status", "label": "Status" }, "severity": { "type": "enum", "enum": "severity", "label": "Severity" }, "steps": { "type": "text", "markdown": true, "label": "Steps to reproduce" }, "task": { "type": "reference", "document": "KANBAN", "label": "Task" } }, "items": [ { "id": "QA-1", "title": "Cart keeps a declined item", "status": "open", "severity": "critical", "steps": "1. Pay with a declined card. 2. The item stays in the cart.", "task": { "document": "KANBAN", "id": "TASK-1" } } ], "view": { "groupBy": "status", "cardFields": ["severity"] } }'}

TEST_CASES.json — a "category" enum for the main features, "priority"; fields "category", "priority", "precondition" (text), "expectedResult" (text, markdown), "task" (reference to KANBAN). Example:

${'{ "enums": { "category": [ { "value": "checkout", "label": "Checkout", "color": "indigo" }, { "value": "payments", "label": "Payments", "color": "teal" } ], "priority": [ { "value": "high", "label": "High", "color": "amber" } ] }, "fields": { "category": { "type": "enum", "enum": "category", "label": "Category" }, "priority": { "type": "enum", "enum": "priority", "label": "Priority" }, "expectedResult": { "type": "text", "markdown": true, "label": "Expected result" }, "task": { "type": "reference", "document": "KANBAN", "label": "Task" } }, "items": [ { "id": "TC-1", "title": "Successful card payment", "category": "payments", "priority": "high", "expectedResult": "The cart is cleared and the order appears as **paid**.", "task": { "document": "KANBAN", "id": "TASK-1" } } ], "view": { "groupBy": "category", "cardFields": ["priority"] } }'}

QA_RUNS.json — fields "timestamp" (date, required), "status" (enum with passed semantic passed, failed semantic failed, plus blocked/skipped), "actualResult" (text, markdown — what was really executed and seen), "testCase" (reference to TEST_CASES, required), "task" (reference to KANBAN). items: []. Example item for later: {"id":"RUN-1","timestamp":"2026-12-05T14:20:00Z","status":"passed","actualResult":"Staging, checkout flow: cart cleared, order **paid**.","testCase":{"document":"TEST_CASES","id":"TC-1"}}

AI_ARCHITECTURE_MAP.md and TECHNICAL_REPORT.md — ordinary Markdown. Use headings, tables, task lists, "> [!warning] Title" callouts, and wikilinks between the documents: [[KANBAN|Kanban]], [[TEST_CASES#Section]], [[QA_BOARD|QA Board]]. Include at least one mermaid code fence in the architecture map.

ARCHIVING (archive.md)

When something should leave a board but its history matters — obsolete work, a won't-fix defect, an item superseded by a better one — archive it instead of deleting it. The app's Archive button does exactly this too, so keep the format identical:

1. If ProjectManagerAi/archive.md does not exist, create it with the single heading "# Archive".
2. Remove the item from its JSON file and append one section per archived item to archive.md:

## TASK-12 — Rate-limit checkout

- Archived: 2026-12-05T14:20:00Z
- Source: KANBAN.json
- <field>: <value> — one bullet per field the item had, using the field's key

3. In the same change, remove references pointing at the archived id from the other JSON files (delete the reference property).
4. Never reuse an archived id and never edit or reorder existing sections — append only. The id stays reserved forever.

CREATE THE PROJECT-MANAGER SKILLS

So that every future coding session in this repo works through these boards, create these two skill files in the format and location your coding agent uses for skills — NOT inside the ProjectManagerAi folder. For Claude Code that is .claude/skills/<name>/SKILL.md; for Cursor .cursor/rules/<name>.mdc; for other agents use their skills/rules location, or skills/<name>.md in the repository root. The content is the same either way:

---
name: pm-boards
description: Read and track work through the ProjectManagerAi boards (ProjectManagerAi/*.json). Use at the START of every task or command in this repo — before doing the work — to check status and place the task on the board; and whenever the user asks what is tested, what is missing, what is blocked, what is next, project status, priorities, or go-live readiness, or asks to track/plan/organize work. This is the project-management entry point for this repo.
---

# Project boards — read & track everything through them

The owner tracks the whole project through the JSON files in ProjectManagerAi/:

- KANBAN.json — development tasks: the workflow statuses, priorities, and what to do next.
- QA_BOARD.json — defects and quality work: open, investigating, blocked (waiting on the owner), verified fixed, and the bug history (won't-fix stays listed).
- TEST_CASES.json — what is tested and what is expected.
- QA_RUNS.json — proof: one item per executed test run with timestamp, result and what actually happened.
- archive.md — items that left the boards through archiving. Read it for history; never bring an archived id back without being asked.

Read them before acting. Never rely on memory of what the files said in an earlier session — the owner may have moved items in between. KANBAN.view.groupBy defines the board columns.

Placing a task on the boards — when the user gives a command or task, first locate where it fits:

- It fixes something with a status whose semantic is "completed" that broke again → it is a bug: do the work, log a QA_RUNS entry proving the fix, and add the bug to QA_BOARD.
- It belongs to an item whose status semantic is "blocked" → say what the item is blocked on. If the block is the owner's (a decision, keys, a domain), ask for it — do not build around a block the owner must lift. If the block is code, it is simply the task.
- It is new work → create a KANBAN item with an active status value; move it to the completed value only after it is tested and verified, noting the proof.
- It is a decision (pricing, product behaviour, legal, providers) → surface it as its own item and ask; do not guess and build on the guess.
- It is future work the owner explicitly defers → create it with a backlog/deferred status value; never silently dropped.

Answering "what is our next step?" — for loose directives ("what now?", "status?", "what's missing?"), sort through the files in this order:

1. Blocked items: name what only the owner can unblock — those are the owner's own next steps, listed separately from actionable work.
2. Open tasks and QA items ordered by the priority enum: pick the highest item that is not completed and not blocked. Say in one line what it is.
3. Unverified work: items marked completed without a QA run proving it — propose verifying them first.

Recommend ONE next step (not a dump of the list). If it needs a decision, ask for the decision instead of starting to build.

Keeping the boards true:

- Never give an item a completed status that was not actually executed and verified in this or a logged run. "Covered by an automated test" is noted as such in the item's description, not recorded as a verified pass.
- When code behind a completed item changes, reset that item to an active status until it is re-run.
- Blocked items stay blocked until the block itself is gone; then move them with a note naming what unblocked them.
- History is kept, never deleted: verified and won't-fix QA items stay on the board; QA_RUNS entries are never edited or removed. When the owner asks to remove an obsolete item from a board, archive it (pm-boards-update) instead of deleting it.

Related: updating the boards after work — use the pm-boards-update skill.

Second skill file, same location convention (pm-boards-update):

---
name: pm-boards-update
description: Update the ProjectManagerAi boards (ProjectManagerAi/*.json) after a test run, bug fix, deploy, decision, or any status change. Use when the user says a test run happened, asks to log/record results, reports a bug as fixed or found, makes a decision, completes or defers work, or asks to refresh/update the boards, kanban, or run log.
---

# Project boards — update procedure

Two different kinds of change:

- QA_RUNS.json — the run log: executed test passes only (a browser QA pass, an automated test sweep, a staging deploy test). Doc edits, config tweaks, decisions and small fixes do NOT get a run entry.
- KANBAN.json and QA_BOARD.json — the boards themselves: items move whenever the state changes, with or without a run.

Writing a run entry in QA_RUNS.json — append one item per run (ids RUN-1, RUN-2, …, newest last) when an actual test pass happened:

- timestamp — ISO 8601 date-time of the run, with an explicit timezone suffix: 2026-12-05T14:20:00Z or 2026-12-05T14:20:00+01:00 — never a timezone-less date-time like 2026-12-05T00:00:00. A plain date (2026-12-05) is also valid.
- testCase — a reference to the TEST_CASES item that was executed; split a big pass into several runs, one per case or area.
- status — the result: passed, failed, blocked or skipped.
- actualResult — Markdown recording what was actually done and seen: environment and scope ("staging, checkout flow"), setup state (database reset? keys present?), exact automated test numbers ("312 passed, 2 failed"), what PASSED and what FAILED, and for failures: symptom → root cause → the QA_BOARD item that tracks it.
- task — optional reference to the KANBAN task this run verified.

Rule of thumb: if actualResult would be shorter than two sentences, it is not a run — it is a board update only.
Honesty rule: record what was actually executed and observed. Never write "passed" for something only reasoned about. Distinguish evidence seen in a browser from evidence read from logs or a database.
Format rule: the viewer validates the whole file and rejects it on any format violation. Date values must be a plain ISO date (2026-12-05) or a date-time with an explicit timezone suffix (2026-12-05T14:20:00Z or 2026-12-05T14:20:00+01:00) — never a timezone-less date-time (2026-12-05T00:00:00). After every edit, re-validate all the JSON files (parse and check every field value against the format) and only report done when they all pass.

Updating the boards (every change, with or without a run):

- Move every task the work verified to the completed status value, with the date and a reference to the run that proved it in the description.
- Move tasks the work disproved back to an active status — a code change under a completed task always resets that task.
- Update blocked items only when the block itself changed; name the unblocking fact in the description.
- New work → active; explicitly deferred work → the backlog value; decisions → their own item awaiting the owner.
- Newly found bugs become QA_BOARD items with the failing evidence in steps; mark one verified (or won't fix) only after the fix is proven — open bugs stay open.
- Keep the files consistent in the same change: when a run happens, the run entry and the board moves land together.
- Do not delete history: verified and won't-fix items stay on the boards, past runs stay in the log. When the owner asks to take an obsolete item off a board, archive it (see ARCHIVING at the top of this prompt) instead of deleting it.
- Do not write run entries for small changes (doc edits, config, decisions, single fixes) — the board note is enough.
- Do not duplicate test case detail: runs reference TEST_CASES items; the case holds the steps, the run holds the outcome.

WIRE THE SKILLS INTO EVERY SESSION

Register the two skills so coding agents actually load them: add a section "Project boards" to the repo's agent instruction files that exist — AGENTS.md, CLAUDE.md, .cursor/rules, .github/copilot-instructions.md (create AGENTS.md if none exist) — saying: "At the start of every task read the pm-boards skill and follow it. After any test run, fix, decision or status change read and follow the pm-boards-update skill."

VERIFY BEFORE FINISHING

- Every JSON file parses: node -e "JSON.parse(require('fs').readFileSync('ProjectManagerAi/KANBAN.json','utf8'))" for each.
- Every enum value used by an item is declared in that file's (or the referenced file's) enums.
- Every reference points to an existing item id in the target file.
- Every required field is present on every item.
- Every date field is a valid ISO date or a date-time WITH a timezone suffix (Z or +01:00) — a timezone-less date-time such as 2026-12-05T00:00:00 makes the viewer reject the whole file.
- The seven files are inside the ProjectManagerAi folder, and the two skill files are in the agent's own skills location.
- Commit the repository.`;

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

  const EXAMPLE_LABEL: Record<DocumentKind, string> = {
    KANBAN: 'KANBAN.json — the task board',
    QA_BOARD: 'QA_BOARD.json — defects and quality work',
    TEST_CASES: 'TEST_CASES.json — test definitions',
    QA_RUNS: 'QA_RUNS.json — the run log',
    AI_ARCHITECTURE_MAP: 'AI_ARCHITECTURE_MAP.md — architecture',
    TECHNICAL_REPORT: 'TECHNICAL_REPORT.md — decisions and debt',
    ARCHIVE: 'archive.md — archived items',
  };
</script>

{#snippet codeBox(text: string, what: string, label: string, maxHeight = 'max-h-72')}
  <!-- The copy button sits in its own row above the text so it never covers it. -->
  <div>
    <div class="mb-1.5 flex justify-end">
      <button class="btn bg-neutral-800 px-2 py-1 text-xs" type="button" onclick={() => copy(text, what)}>
        {copied === what ? 'Copied' : label}
      </button>
    </div>
    <pre class="{maxHeight} overflow-y-auto rounded-xl border border-neutral-800/80 bg-[#0e0e10] p-4 font-mono text-xs leading-relaxed whitespace-pre-wrap text-neutral-300">{text}</pre>
  </div>
{/snippet}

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
        <code class="font-mono text-xs">[[wikilinks]]</code> between the documents. The enums and fields are yours to
        choose — whatever statuses and columns make sense for the project.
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

      <h4 class="mt-4 text-xs font-semibold text-neutral-200">A complete working example per file (all copyable)</h4>
      {#each KINDS as kind (kind)}
        <details class="mt-2">
          <summary class="cursor-pointer text-sm font-medium text-neutral-300 select-none">{EXAMPLE_LABEL[kind]}</summary>
          <div class="mt-2">{@render codeBox(EXAMPLES[kind], `ex-${kind}`, 'Copy example')}</div>
        </details>
      {/each}
    </section>

    <section>
      <h3 class="text-sm font-semibold">3. Let an AI set the repository up</h3>
      <p class="mt-1 text-sm text-muted">
        The prompt below carries the whole format, a working example per file and the two project-manager skills, so the
        agent does not have to guess. Paste it into your coding agent (Copilot, Cursor, Claude Code, …) inside the
        repository. It reads the repository first, fills the files with its real tasks and defects, adapts the enums and
        fields to whatever fits the project, creates the two skills that make it manage the project through these files,
        wires them into its instruction files, and verifies what it wrote.
      </p>
      <div class="mt-3">{@render codeBox(aiPrompt, 'prompt', 'Copy prompt', 'max-h-96')}</div>

      <h4 class="mt-4 text-xs font-semibold text-neutral-200">The two skills the prompt creates (also copyable on their own)</h4>
      <details class="mt-2">
        <summary class="cursor-pointer text-sm font-medium text-neutral-300 select-none">pm-boards — read and track everything through the boards</summary>
        <div class="mt-2">{@render codeBox(SKILL_READ, 'skill-read', 'Copy skill')}</div>
      </details>
      <details class="mt-2">
        <summary class="cursor-pointer text-sm font-medium text-neutral-300 select-none">pm-boards-update — log runs and keep the boards true</summary>
        <div class="mt-2">{@render codeBox(SKILL_UPDATE, 'skill-update', 'Copy skill')}</div>
      </details>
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
  /* Keep the prompt and examples selectable even though buttons sit on top of them. */
  pre {
    user-select: text;
  }
</style>
