# Implementation prompt — AI-native local project manager

## 1. Assignment

Build a complete, lightweight, open-source, local-first project management web application for developers working with AI coding agents. This is a standalone repository, not a feature embedded in any particular managed project. Implement working software, tests, documentation, Docker packaging and an agent skill, rather than merely proposing an architecture.

The application is a visual project management layer over files in existing Git repositories. Humans and AI agents are equal editors of those files. The application must never dictate a project's workflow: the data defines the workflow and the application renders it.

Start by inspecting the repository, proposing a short implementation plan and identifying genuine blockers. Then implement incrementally and verify each milestone. Do not silently introduce databases, cloud services, proprietary AI dependencies or additional project documents. Prefer simple, maintainable solutions over speculative extensibility.

## 2. Non-negotiable product principles

- Files in each project repository are the single source of truth.
- No database, cloud service, account requirement, embedded AI model or AI API key.
- One Docker container serves multiple projects; one project is selected at a time and each project has one Kanban board.
- Git provides history. No application-level history, undo engine or automatic Git commits.
- Every supported data edit that an AI can make must also be possible through the UI. Users must not need to edit raw JSON or Markdown.
- AI may create, rename, reorder and remove fields, enums, columns, categories and actions, and reorganize the entire project. Selected items are context, not a restriction on the agent's edits.
- Standardize the file syntax and supported primitive types, not project-specific workflows or status labels.
- React to saved file changes live, regardless of which tool made them. Do not require agents to save incrementally or use MCP instead of editing files directly.
- Keep files compact, readable, token-efficient and easy to validate.
- No format-version property, UUID requirement, separate reference registry, boardType property or speculative migration system in the MVP.

## 3. Technology stack

Use TypeScript throughout, with shared domain types and validation logic.

| Area | Technology |
| --- | --- |
| Frontend | Svelte 5, Vite, Tailwind CSS |
| Backend | Node.js, Fastify |
| File watching | Chokidar |
| Live browser updates | WebSockets |
| Structural validation | JSON Schema, Ajv |
| Markdown | Remark and Rehype, with necessary Obsidian-compatible extensions |
| Diagrams | Mermaid.js |
| Drag and drop | FormKit Drag and Drop |
| AI integration | Official MCP TypeScript SDK |
| Tests | Vitest and Playwright |
| Packaging | Docker, Docker Compose example |

Use a supported Node LTS release and mutually compatible stable package versions. Verify Svelte 5 compatibility of drag-and-drop and Markdown dependencies before locking versions. If a library is incompatible, document the reason and choose the smallest compatible alternative. Do not use Next.js, Electron, Tauri or Kubernetes. Fastify serves the built frontend, API, WebSocket endpoint and MCP endpoint from one container.

## 4. Projects and files

Mount a configurable host directory containing multiple Git repositories into the container, for example `/projects`. The project selector discovers repositories beneath that root. Support Git worktrees where practical. Do not recursively scan dependency directories or follow paths outside the allowed root. Project switching changes the active view and subscriptions; an MCP request must explicitly identify its project and never depend on the browser's current selection.

Recognize exactly these six document types in the MVP. The following canonical filenames are proposed implementation defaults; do not silently rename existing user files.

| File | Purpose | View |
| --- | --- | --- |
| `KANBAN.json` | Development tasks and workflow | Interactive Kanban |
| `AI_ARCHITECTURE_MAP.md` | Architecture and dependencies | Rendered Markdown |
| `TECHNICAL_REPORT.md` | Technical decisions, complexity and debt | Rendered Markdown |
| `QA_BOARD.json` | QA work and quality overview | Dedicated QA board |
| `QA_RUNS.json` | Test executions and actual results | Dedicated runs view |
| `TEST_CASES.json` | Test definitions and expected results | Dedicated test catalog |

Look for canonical files at the project root by default. Allow the user to select an alternative file for a supported document type within the repository, and create a missing document from the UI with explicit confirmation. Do not automatically import every Markdown file or create a seventh project report. Keep optional file mappings in application preferences rather than requiring another project document. Project data remains in the repository. Do not overwrite existing files during initialization.

## 5. Shared JSON model

All four structured files share three principal top-level properties: `enums`, `fields`, `items`. Keep this structure minimal. Only introduce additional metadata where a confirmed feature cannot otherwise be represented. In particular, do not add `version`, `boardType` or a separate `references` collection.

Each item has a required short stable `id` and `title`. All other properties are defined by the document's field definitions, except the minimal required fields for QA Runs and Test Cases described below. Use human-readable IDs such as `TASK-1`, `QA-1`, `TC-1`, `RUN-1`. IDs are unique within their document, remain unchanged on rename or move, and must not be silently reused when referenced. No UUIDs. Use the document type plus ID for cross-document identity.

### 5.1 Proposed compact encoding

The following example is a concrete starting encoding, not an instruction to hardcode its example labels. `groupBy` and `actions` are optional board settings; their exact representation was not finalized in the discussion. Prefer placing them in a small optional `view` object rather than creating many top-level properties. This is an implementation proposal to satisfy the already agreed dynamic grouping and actions requirements.

```json
{
  "enums": {
    "workflow": [
      { "value": "ready", "label": "Ready" },
      { "value": "external", "label": "Waiting for supplier", "color": "amber", "description": "External dependency", "semantic": "blocked" },
      { "value": "done", "label": "Done", "semantic": "completed" }
    ]
  },
  "fields": {
    "status": { "type": "enum", "enum": "workflow" },
    "description": { "type": "text", "markdown": true },
    "estimate": { "type": "number" }
  },
  "items": [
    { "id": "TASK-1", "title": "Review integration", "status": "external", "description": "Waiting for **API access**." }
  ],
  "view": {
    "groupBy": "status",
    "actions": [
      { "label": "Elaborate", "instruction": "Elaborate the selected tasks and update the project files as appropriate." }
    ]
  }
}
```

Prefer optional properties omitted when unused. `items` is an ordered array; use its order for stable card ordering. `fields` and `enums` are named dictionaries. A field key is stable; its display label may change. Enum values have a stable machine value and editable display label; use the value in items. Avoid additional IDs for fields and enum values when the key/value already serves that purpose.

### 5.2 Field types

Implement only five initial primitive field types: text, number, date, enum, reference. Text supports plain text or Markdown. Dates use ISO 8601; timestamps include timezone information. Enum fields reference a declared enum and are rendered as dropdowns. Reference fields are optional links to items by document and ID. Provide clear field labels, optional descriptions and optional required flags. Do not implement arbitrary executable formulas or custom code.

Additional field types such as checkbox and multiselect were discussed but are not part of the agreed minimal primitive set. Multi-item selection in the UI is required independently of field types.

### 5.3 Enums

AI and human editors may define arbitrary enum names, values, labels, order, colors and descriptions. Local definitions are the default. Support sharing an enum across documents through an explicit document-qualified reference, for example `QA_BOARD.json#priority`; define and document a single unambiguous syntax. Do not create a separate enum file. Detect missing definitions and cyclic or invalid references. Changing a shared definition updates every dependent view.

Dropdowns must show only values from the applicable definition. Renaming a label preserves the underlying value. Deleting a value in use must require reassignment or an explicit corrective edit; do not silently discard item data. UI edits that rename keys or IDs must update affected references safely or refuse with an explanation.

Optional semantic metadata may identify meanings such as completed, active, blocked, passed or failed. These are machine-readable hints for dashboard calculations, not mandatory workflow labels. Do not guess meaning from arbitrary labels. If semantic information is absent, show raw counts or mark a metric unavailable. The exact semantic vocabulary is a proposed implementation detail; keep it small and documented.

### 5.4 Validation

Use JSON Schema and Ajv for the static envelope, field definitions, enum definitions, required properties and primitive types. Add a shared semantic validation pass for dynamic item fields, enum membership, unique IDs, cross-document references and valid grouping fields. JSON Schema alone does not enforce all of these relationships.

Reject unknown item fields unless declared, with a precise error path and actionable explanation. Do not silently strip unknown properties or coerce invalid values. Validate all UI and MCP writes server-side before committing. Externally edited invalid files must remain untouched. Preserve the last valid snapshot in memory, show a prominent but non-blocking stale/error state and recover automatically after a valid edit. If there is no previous valid snapshot, show the error and a recovery path. Never treat invalid data as an empty board and overwrite it.

## 6. User experience

Build a clean, modern, responsive, Trello-inspired web UI optimized for desktop project management. Use a compact project selector, left navigation for Overview and the six supported documents, and a main content area. Keep visual noise low. Provide accessible keyboard navigation, focus states, labeled controls and meaningful empty/loading/error states. Do not make color the only status indicator.

### 6.1 Kanban

- Horizontal columns generated from the enum selected by the grouping field; no fixed Backlog/In Progress/Done columns.
- Column order, labels, descriptions and colors follow the enum definition. Allow editing them directly, including creating, renaming, reordering and removing columns.
- Cards display title and relevant configured fields; allow the user to configure which fields appear without changing source code. Open a card in a side panel or dialog for full editing.
- Drag and drop within a column changes item ordering; across columns it updates the selected grouping field's enum value and ordering. Persist changes immediately through validated writes.
- Support creating, editing, deleting and moving cards; managing fields and enums; editing descriptions; and configuring grouping and actions entirely in UI.
- Support selecting multiple cards across columns, clearing selection and running an AI action against all selected items.
- If a board has no grouping field or an item has no grouping value, show a useful configuration or unassigned state rather than inventing a stored status.

### 6.2 QA Board

Use the same enum-based grouping and drag-and-drop data mechanics as Kanban, but create a separate QA-oriented UI, not simply a renamed Kanban page. Provide quality summaries and relevant QA information, grouped according to the AI/user-defined enum. AI defines all categories, statuses, indicators and fields within the supported types. Do not hardcode frontend/backend/security groups or QA workflows. Support the same full editing and multi-selection capabilities.

### 6.3 Test Cases

Create a dedicated searchable test catalog with list/table and detail views. Each test case requires `id`, `title` and expected result (proposed key `expectedResult`, text/Markdown). All other fields are dynamic and optional, including prerequisites, steps, test environment, category, priority and links. Allow creating, editing and deleting cases and their schema definitions. Do not build a test execution engine; this is a repository-backed management and reporting interface.

### 6.4 QA Runs

Create a dedicated test execution history/results view. Each run requires `id`, `title`, a timestamp (proposed key `timestamp`) and status (proposed key `status`, referencing an AI-defined enum). Other fields are dynamic and optional, including notes, actual results, errors, environment and references to test cases or tasks. A run can represent a single test execution or a broader run, provided its structure remains within the documented model; do not introduce a complex nested execution model without need. Support chronological sorting, filtering by dynamic fields, editing and links to related items.

The AI primarily performs tests and records results, but humans can edit all run data. When an AI discovers a defect, it should create or update an appropriate Kanban task and link it to the relevant QA record where useful. Avoid duplicate tasks. Support navigating between linked records. This is agent behavior, not an automatic task-creation side effect on every failed status change.

### 6.5 Markdown documents

Render AI Architecture Map and Technical Report as readable formatted Markdown, not raw syntax. Support headings, tables, task lists, code blocks, local images/attachments, Obsidian wikilinks and callouts, and mathematical notation. Provide a usable editing mode with formatting controls and preview; raw Markdown editing may be optional. Preserve original Markdown source and avoid lossy round trips. Do not implement an Obsidian plugin ecosystem.

Mermaid is an explicit requirement: render Mermaid fenced code blocks as diagrams, including architecture, flow and sequence diagrams. Support Mermaid in both Markdown documents and Markdown-valued JSON fields. Re-render on file changes. A malformed diagram shows a local error without breaking the rest of the document. No Excalidraw support required. Resolve local links relative to the source file within the project root. Sanitize Markdown/HTML and use safe Mermaid settings; never execute arbitrary embedded scripts.

### 6.6 Project overview

Automatically derive a project manager dashboard from the six existing files. Do not require the AI to maintain an overall report or create an additional file. Show task totals and status distribution, completion where semantic metadata permits, blockers, QA results, test case counts and relevant complexity indicators where the data supports them. Show links to source items and documents. Do not fabricate coverage percentages, progress, complexity scores or risks from arbitrary text. Test coverage requires a defined denominator and meaningful case/run links; otherwise show counts or unavailable. No AI inference service is required. Recompute when relevant files change.

## 7. File handling and live synchronization

Use a shared repository service for reading, validating and writing all supported files. Chokidar watches relevant files and their parent directories, including atomic replacements, additions and deletions. Debounce burst events only enough to avoid excessive reads. WebSockets publish project-scoped updates to browsers; reconnecting clients reload current snapshots. Watch external edits from any agent or editor, not just MCP writes.

Use content hashes or equivalent transient revisions for optimistic concurrency. These are runtime metadata, not stored JSON version properties. A UI write carries the revision it was based on. Serialize application writes per file, re-read before saving and reject stale edits or safely reapply nonconflicting targeted changes. Never silently overwrite external changes. Use atomic replacement where supported, preserve file permissions and handle bind-mount behavior. No database or persistent history.

External editors do not participate in application locks, so perfect cross-process atomic compare-and-swap is not guaranteed. Minimize the race window, detect conflicts where possible, and document the limitation rather than claiming lossless concurrent editing. For changes spanning multiple files, validate the intended changes before writing, serialize app-originated writes and report partial failures explicitly; do not promise filesystem-wide transactions.

Maintain stable UI selection, scroll and open panels across updates when possible. Use subtle transitions to make moved/new cards apparent. A dirty editor must not lose unsaved user input when an external change arrives; surface a conflict and offer reload or retry. Never require the agent to save in small increments. Display only changes actually written to disk.

## 8. MCP and AI actions

Provide a local, agent-agnostic MCP server using the official TypeScript SDK, preferably Streamable HTTP served by the same container. No CLI integration, embedded chat, agent launcher, terminal output viewer or provider-specific AI dependency. Agents may also edit files directly.

Expose a small coherent tool set covering project discovery, reading documents, inspecting field/enum definitions, creating/updating/deleting items, updating schemas/enums and board settings, and validating documents. Support full structured document replacement where appropriate with revision checks. Include project identity in every project-scoped operation. Reuse the same domain services and validation as the UI. Document tool inputs, outputs, errors and example client configurations. Never expose unrestricted filesystem or shell execution tools.

### 8.1 Sending work from UI to AI

Users can select one or more items across columns and choose a dynamic action such as elaborate, estimate, split, prioritize, analyze dependencies, implement or a custom instruction. These are examples, not fixed actions. Actions are editable by both AI and human, and may be stored in optional view settings. The selected items provide context; the agent is free to update any project document while following the schema.

Important integration limitation: an MCP server does not automatically inject prompts into an existing coding-agent session. Do not claim universal push-to-agent support. Implement a minimal agent-neutral handoff mechanism: a transient project-scoped request queue exposed through MCP tools to list/read/acknowledge pending requests. Each request includes project, action instruction, selected document/item IDs and relevant context. Display whether a request is pending or acknowledged; do not claim the agent is executing it merely because it was queued. An agent must explicitly retrieve requests or use a client-supported notification mechanism. Offer copying the generated prompt as a fallback. No persistent queue database or CLI. Document that transient requests are lost on container restart.

The exact reverse communication protocol and compatibility with the user's particular coding agent were not settled. Verify actual MCP client support before implementing optional notifications or sampling; neither is a universal way to trigger a coding session. Keep this integration isolated and do not invent unsupported client APIs. Demonstrate the handoff with a compatible MCP client or protocol-level integration test, and clearly describe any remaining manual step.

## 9. Agent skill and specification

Ship a portable agent skill in the standalone open-source repository, for example `skills/project-manager/SKILL.md`, plus concise format documentation and examples. The skill is for external coding agents; it is not an embedded AI. Provide instructions for installing or referencing it from a managed repository. Avoid assuming a single agent vendor.

The skill must teach agents to discover the six files, inspect existing definitions before editing, create valid JSON, preserve IDs, use declared enum values, define new fields/enums when needed, maintain valid references, and validate after changes. Explain the required fields for each document, the shared enum syntax, Mermaid/Markdown support, and how to handle QA defects and link related tasks. Instruct agents to avoid overwriting unrelated changes, read the current file before editing, preserve existing data, and not invent test results. Agents are free to choose when and how often to save. They may use direct file editing or MCP. They must not be constrained to selected tasks when broader changes are useful. Include instructions for retrieving pending AI action requests where the client supports it.

Keep the skill concise and link to detailed schemas/examples instead of duplicating the full application specification. Include valid sample files for all six document types in a demo project. Do not automatically install the skill into arbitrary repositories without consent.

## 10. Repository organization

Use a small TypeScript monorepo or equivalent simple workspace structure. Suggested layout (adapt if justified):

```text
apps/web/                 Svelte frontend
apps/server/              Fastify, filesystem, WebSockets, MCP
packages/core/            Shared types, schemas, semantic validation
schemas/                  JSON Schema definitions if not in core
skills/project-manager/   SKILL.md and references
examples/demo-project/    Six example project files
tests/                    Integration and end-to-end tests
Dockerfile
compose.yaml
README.md
```

Avoid duplicate schema sources. Share domain logic rather than creating parallel UI and MCP implementations. Keep modules small and use strict TypeScript. Document API contracts and decisions where necessary. Use a lockfile and reproducible builds. The project is intended for open source; propose a permissive license such as MIT, but do not assume the owner has approved a license or invent copyright ownership.

## 11. Docker and security

Provide a multi-stage Docker build, production dependencies only in the runtime image, a non-root runtime user, health endpoint and a Compose example. Serve frontend/API/WebSocket/MCP from a single container. Mount only the intended project root read/write, never the entire host filesystem or Docker socket. Example configuration:

```yaml
services:
  project-manager:
    build: .
    ports:
      - "127.0.0.1:8080:8080"
    environment:
      PROJECT_ROOT: /projects
    volumes:
      - "./projects:/projects"
```

Make the port and root configurable. Explain host UID/GID and permissions, including Linux bind mounts and Docker Desktop. Bind the host port to loopback by default. Validate HTTP Origin/Host and MCP transport requests as appropriate; protect write endpoints against cross-origin requests. Prevent traversal, symlink escapes, arbitrary file access, unsafe HTML, command injection and resource exhaustion. Limit request/file sizes reasonably. Do not expose the unauthenticated local service to the public internet; remote or multi-user deployment is out of scope. Use safe logging without leaking file contents unnecessarily.

## 12. Quality assurance and acceptance criteria

Use Vitest for unit and integration tests and Playwright for browser flows. Test the actual Dockerized application as well as local development. Include fixtures with nonstandard statuses, custom fields, shared enums, Mermaid and invalid data. No fabricated test passes: run tests and report actual results and blockers.

The MVP is accepted when all of the following are demonstrated:

1. One container starts and serves the application; a user can choose between at least two mounted Git projects without cross-project data leakage.
2. Each of the six document types is recognized, missing documents can be initialized explicitly, and existing files are not overwritten on discovery.
3. An externally edited valid JSON file updates the browser automatically without refresh. Invalid JSON or semantic errors preserve the last valid view and show actionable errors; valid edits recover automatically.
4. A user can create arbitrary fields/enums, edit their values and see generated controls. Shared enums update dependent documents. Invalid enum values and duplicate IDs are detected.
5. Kanban columns derive from the chosen enum. Dragging a card persists the correct value and order. Column editing and card editing work without raw JSON.
6. QA Board uses the same grouping mechanics with its own QA-specific UI and arbitrary categories. Test Cases and QA Runs have their own editable views and required fields are validated.
7. A QA defect can be represented as a Kanban task and linked to its test case/run. References resolve correctly and broken references are reported.
8. The dashboard recomputes from project files, shows only supported metrics and does not require an additional report file.
9. Markdown documents and item descriptions render Mermaid, tables, links and supported Obsidian syntax. Malformed Mermaid does not break the page. Local file access is confined to the project root.
10. Multi-select works across columns. A dynamic AI action generates a project-scoped request with all selected IDs and instructions. MCP retrieval and acknowledgment work; the UI accurately distinguishes pending from acknowledged. Copy-prompt fallback works.
11. MCP and UI writes use identical validation. A stale UI write does not silently overwrite a newer external edit. Project switching and WebSocket reconnection work.
12. All supported data and schema edits are accessible through the UI. Git diffs reflect the actual persisted changes. No database, extra report, format-version field, internal history, CLI integration or AI API key is required.
13. Automated tests cover path traversal, invalid references, malformed files, concurrency conflicts, project isolation and Markdown sanitization.
14. README documents Docker startup, project layout, file formats, MCP setup and limitations, skill usage, development commands and tests.

## 13. Implementation sequence

1. Establish the workspace, shared schemas, semantic validation, fixtures and documented minimal encoding.
2. Build project discovery, safe file access, validated writes, concurrency handling and file watching.
3. Build frontend shell, project selection and dynamic field/enum editors.
4. Implement Kanban and dedicated QA views, then test catalog and run history.
5. Implement Markdown/Obsidian rendering and Mermaid, then the derived overview dashboard.
6. Implement MCP tools, dynamic AI actions and the agent skill. Verify real transport behavior.
7. Package with Docker, run unit/integration/E2E tests, verify example projects and finish documentation.

At each milestone, keep the application runnable. Do not add speculative features to compensate for unclear requirements. Where a decision is not specified, choose the simplest approach consistent with the requirements, record it, and flag material limitations. Ask for clarification only when a choice materially changes the product or risks existing data.

## 14. Explicit scope boundaries and open implementation decisions

Confirmed: six document types, JSON for four structured documents, Markdown for two narrative documents, dynamic schemas/enums, short stable item IDs, enum-driven Kanban and QA grouping, full UI editing, live updates, automatic overview, Docker, MCP, Mermaid and portable agent skill.

Proposed defaults requiring implementation verification: exact filenames and casing, JSON encoding of view settings and shared references, timestamp/expected-result property names, semantic vocabulary, file mapping preferences, repository layout, license and concrete dependency versions. The sample encoding is deliberately compact; do not treat incidental example fields as universal requirements.

Reverse MCP handoff is a known integration constraint, not a solved universal capability. The transient queue and copy fallback are proposed minimal mechanisms. Verify the intended coding client's actual behavior and document what can and cannot be automated. Full automatic agent activation, multi-user access, internal history, arbitrary custom renderers, Obsidian plugins and test execution orchestration are outside the MVP.

Deliver the implemented repository, runnable Docker configuration, documented schemas and examples, portable skill, automated tests and a concise final report of what works, what was tested, decisions made and any unresolved limitations.
