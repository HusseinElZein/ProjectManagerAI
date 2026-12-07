# Project file format

A project is a folder with up to seven files. The files are the only source of truth: the app reads them, writes them, and watches them. There is no database.

The folder is searched for files with these exact names (case-sensitive). Files in the folder root are preferred; otherwise the first match within three folder levels is used. A different file can be chosen per document in the app ("Use an existing file…").

| File | Kind | Contents |
| --- | --- | --- |
| `KANBAN.json` | JSON | Development tasks. Shown as a board or list. |
| `QA_BOARD.json` | JSON | QA items: defects and quality work. |
| `TEST_CASES.json` | JSON | Test definitions. |
| `QA_RUNS.json` | JSON | Test executions, each optionally linked to a test case. |
| `AI_ARCHITECTURE_MAP.md` | Markdown | Architecture and dependencies. |
| `TECHNICAL_REPORT.md` | Markdown | Decisions, complexity and debt. |
| `archive.md` | Markdown | Archived items. Written by the app; read on the Archives tab. |

Missing files are not an error. Their page offers to create the file with a starting set of fields, or to map an existing one. `AI_ARCHITECTURE_MAP.md` is only the file's name; the app has no AI features.

## Archiving

Every item on the boards and lists has an **Archive** action. It removes the item from its document, clears references to it from the other documents, and appends one Markdown section per item to `archive.md` — creating the file with an `# Archive` heading when it does not exist. An Undo button in the corner restores the most recent archive for a few seconds. There is no restore beyond that window; the archive is plain Markdown, edited like any other file.

A complete example is in [`examples/demo-project`](../examples/demo-project).

## JSON documents

All four JSON files share one shape:

```json
{
  "enums": {
    "status": [
      { "value": "inbox", "label": "Inbox", "color": "slate", "semantic": "active" },
      { "value": "done", "label": "Done", "color": "emerald", "semantic": "completed" }
    ]
  },
  "fields": {
    "status": { "type": "enum", "enum": "status", "label": "Status" }
  },
  "items": [
    { "id": "TASK-1", "title": "Add a health check", "status": "inbox" }
  ],
  "view": {
    "groupBy": "status",
    "cardFields": ["status"]
  }
}
```

- `enums` maps a name to a list of values. A value has a `value` (what items store), and optionally `label`, `color`, `description` and `semantic`.
- `fields` defines the columns an item can have besides `id` and `title`.
- `items` is the list of rows. Every item needs an `id` and a `title`; other properties are the field values.
- `view` holds presentation settings: `groupBy` names the enum field whose values become board columns, `cardFields` lists the fields shown on cards.

`enums`, `fields` and `view` may be omitted. Unknown properties are rejected, so a typo is reported instead of silently ignored.

### IDs and names

- Item IDs match `[A-Za-z0-9][A-Za-z0-9_.-]{0,63}` and must be unique within a document. Other items can refer to them.
- Field and enum names match `[A-Za-z][A-Za-z0-9_]{0,63}`.

### Field types

| Type | Value | Options |
| --- | --- | --- |
| `text` | A string | `markdown: true` renders the value as Markdown |
| `number` | A number | |
| `date` | An ISO 8601 date or date-time string | |
| `enum` | A `value` from an enum | `enum` (required): an enum name in this file, or `OTHER_FILE.json#name` to use another document's enum |
| `reference` | `{ "document": "TEST_CASES", "id": "TC-4" }` | `document`: restrict the link to one document kind |

Every field also accepts `label`, `description` and `required`.

### Meanings

An enum value can declare what it means with `semantic`: `completed`, `active`, `blocked`, `passed` or `failed`. The overview uses these to count open and completed work, list blocked items, and compute test execution. Values without a meaning count as open.

### QA runs

`QA_RUNS.json` items have the same shape. Two optional properties give the overview more to work with:

- A field of type `reference` pointing at `TEST_CASES` (any name, such as `testCase`) enables the "Test execution" figure: how many test cases have at least one run. It says nothing about whether a run passed; that is up to the run's own status field.
- A `timestamp` property on run items (an ISO date or date-time) provides the time of the latest run.

## Markdown documents

The two Markdown files are ordinary Markdown:

- Headings, lists, tables, block quotes, images with relative paths and links.
- GitHub-flavored additions: task lists, strikethrough, autolinks, tables and footnotes.
- Math with `$…$` and `$$…$$` (KaTeX).
- Diagrams in `mermaid` code fences. A broken diagram shows its error message in place and does not break the page.
- Callouts in the Obsidian style: `> [!note] Title` on the first line of a block quote. Kinds include `note`, `info`, `tip`, `warning`, `danger`, `success` and `quote`. A trailing `-` folds the body (`> [!note]-`).
- Wikilinks to project documents: `[[KANBAN|Kanban]]` or `[[TECHNICAL_REPORT#Section]]`. In read mode they become links to that page.

## How the app writes files

- Files are written as UTF-8 with two-space indentation and a trailing newline, by writing a temporary file and renaming it over the old one, so an interrupted write cannot leave a half-written file.
- An edit is applied to the newest file content, not to what the page had loaded. If the file changed in a way that makes the edit impossible (the item no longer exists), the edit is rejected with a message.
- A file that is not valid is never written by the app. The page shows the problem and the last valid content, and edits become available again when the file is fixed.
- Removing a project from the app only forgets the folder. Files are only deleted if you delete them yourself.
