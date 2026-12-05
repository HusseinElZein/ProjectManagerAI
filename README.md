<br />

<p align="center">
  <img src="docs/logo.svg" width="88" alt="Project Manager logo" />
</p>

<h1 align="center">Project Manager</h1>

<p align="center">
  <strong>A project management tool that lives inside your Git repository.</strong><br />
  No database. No cloud. No accounts. Just the files you already have.
</p>

<p align="center">
  Made by <strong>Hussein El-Zein</strong>&nbsp;·
  <a href="https://github.com/HusseinElZein">GitHub</a>&nbsp;·
  <a href="https://dk.linkedin.com/in/hussein-el-zein-0656b7228">LinkedIn</a>
</p>

<br />

## What it does

Point it at a repository — a **Kanban board, a QA board, test cases, QA runs, an architecture map and a technical report** appear instantly. Everything is derived from six plain files that live in your repo, next to your code:

| File | Holds |
| --- | --- |
| `KANBAN.json` | Development tasks |
| `QA_BOARD.json` | Defects and quality work |
| `TEST_CASES.json` | Test definitions |
| `QA_RUNS.json` | Test executions |
| `AI_ARCHITECTURE_MAP.md` | Architecture and dependencies |
| `TECHNICAL_REPORT.md` | Decisions, complexity and debt |

Drag cards between columns, edit anything, write Markdown — and every change is validated and written straight back to those files. Edit a file in your editor and the app updates live. Commit, diff, branch and review your project management exactly like your code.

## Why it's smart

- **The files are the database.** There is nothing to back up, export or migrate. Your project state lives where your code lives, so it version-controls, diffs and travels with the repo.
- **It remembers your repositories** like a desktop Git client: link a folder once (by clicking through folders — no path typing) and it's there after every restart.
- **It plays well with AI agents.** An AI that works in your repo can read and update the same boards. The built-in setup guide generates a ready-to-paste prompt that makes any coding agent set the whole project up — and skills that make it manage the project through the boards from then on.
- **Nothing breaks silently.** Every edit is validated before it's written; a broken file is never overwritten — the app shows what's wrong, keeps the last good view, and recovers the moment the file is fixed. Files are saved atomically, so an interrupted write can't corrupt anything.
- **Safe by design.** Runs locally, binds to loopback, no network calls. Refuses writes that would make documents invalid, and applies edits to the newest file content so concurrent changes don't clobber each other.

## How it fits together

```mermaid
flowchart LR
    repo["📁 Your repository<br/>KANBAN.json · QA_BOARD.json<br/>TEST_CASES.json · QA_RUNS.json<br/>architecture + report (Markdown)"]
    app["🧭 Project Manager<br/>boards · lists · overview<br/>live updates · validated writes"]
    you(["👤 You"])
    agent(["🤖 Your AI agent"])

    you -- "click, drag, edit" --> app
    app -- "reads & watches live" --> repo
    app -- "validates, then writes" --> repo
    agent -- "reads & updates the same files" --> repo
```

## See it

**The overview** — status of every board, blocked items, test execution. All of it derived from the files, never stored anywhere else:

![Overview](docs/screenshots/overview.png)

**The Kanban board** — drag, filter, focus on a status, open a task:

![Kanban board](docs/screenshots/kanban.png)

**Tasks open as a read-only view first** — fields rendered nicely (badges, Markdown, references); one click on **Edit** to change anything:

![Task view](docs/screenshots/task.png)

**Markdown documents with live rendering** — tables, Mermaid diagrams, math, callouts and wikilinks between the project files:

![Technical report](docs/screenshots/report.png)

**Linking a repository** — click through your folders, no path typing required:

![Folder picker](docs/screenshots/picker.png)

**The setup guide** — the full file format, a working example per file, and prompts that make an AI create everything for you:

![Setup guide](docs/screenshots/setup.png)

## Run it

### With Docker

```sh
docker compose up -d --build
```

Open <http://127.0.0.1:8090>.

- **Which folder the app can see:** by default Compose mounts your home folder (`~` — resolved on Windows, macOS and Linux alike) at `/projects`, so the folder picker starts on your PC with nothing to configure. To mount something narrower, override for one run: `PMAI_PROJECTS=~/repos docker compose up -d --build`.
- **A different port:** `PORT=3000 docker compose up -d --build` → <http://127.0.0.1:3000>.
- **Link a folder:** click **Projects**, then **Browse…** to click through to the folder and press **Use this folder** — or type the path *as the container sees it*, such as `/projects/my-project`.
- **Remembered everywhere:** the list of linked folders is kept in a small JSON file in the `prefs` volume. It survives restarts and rebuilds; `docker compose down -v` erases it.
- **Change detection:** Docker Desktop on Windows/macOS does not pass file changes into the container, so the app polls the files every second (`WATCH_POLL_MS`). On Linux, set `WATCH_POLL_MS=0` to use change events.
- **Keep it local:** the app writes to your disk and has no login — keep it on `127.0.0.1`. Behind a reverse proxy, pass `ALLOWED_HOSTS=pm.example.com`.

### From source

Requires Node.js 22.12 or newer.

```sh
npm ci
npm run build
npm start
```

Open <http://127.0.0.1:8090> and link a folder. Preferences land in `data/prefs.json`.

For development: `npm run dev` recompiles the server on change and serves the frontend with live reload at <http://127.0.0.1:5173>.

| Variable | Default | Purpose |
| --- | --- | --- |
| `PORT` | `8090` | Port to listen on |
| `HOST` | `0.0.0.0` | Address to bind; set `127.0.0.1` to refuse other machines |
| `PREFS_FILE` | `data/prefs.json` | Where linked folders are stored |
| `WATCH_POLL_MS` | `0` | Poll files at this interval instead of using change events |
| `DEBOUNCE_MS` | `150` | Wait after a file changes before reloading |
| `ALLOWED_HOSTS` | empty | Extra hostnames accepted in the Host header |
| `MAX_FILE_BYTES` | `2097152` | Largest project file read or written |
| `MAX_BODY_BYTES` | `8388608` | Largest request body |

## The project files

The six files can sit in the folder you link — at its root or inside it (the setup guide's prompt uses a `ProjectManagerAi` folder by convention) — and **Use an existing file…** can point a tab at any file. Start with an empty folder if you like: a missing file can be created from its tab with a sensible starting structure, and nothing is ever overwritten.

The four JSON files share one shape — `enums` (named lists of values, with colors and optional meanings such as *completed* or *blocked*), `fields` (the columns an item can have: text, number, date, enum or references to items in the other files), `items` (rows with a stable `id` and a `title`) and `view` (which enum makes the board columns). The two Markdown files are ordinary Markdown: tables, task lists, math, Mermaid diagrams, callouts, and `[[wikilinks]]` between the documents.

The built-in **setup guide** in the app shows a complete working example per file and includes a prompt that makes an AI coding agent create and fill all six files for your repository — plus two skills that make it run the project through these boards from then on.

## Example files

Minimal, complete versions of each file — copy them as a starting point and adjust freely.

### `KANBAN.json`

```json
{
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
}
```

### `QA_BOARD.json`

```json
{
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
      "steps": "1. Pay with a declined card\n2. The item stays in the cart",
      "task": { "document": "KANBAN", "id": "TASK-1" }
    }
  ],
  "view": { "groupBy": "status", "cardFields": ["severity"] }
}
```

### `TEST_CASES.json`

```json
{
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
}
```

### `QA_RUNS.json`

```json
{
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
      "testCase": { "document": "TEST_CASES", "id": "TC-1" },
      "task": { "document": "KANBAN", "id": "TASK-1" }
    }
  ]
}
```

### `AI_ARCHITECTURE_MAP.md`

````markdown
# Architecture

The service is a small HTTP API with a Postgres database.

```mermaid
flowchart LR
  Client --> API --> Database
  API --> Provider[Payment provider]
```

> [!note] Naming
> "Intent" always means a payment intent.

## Components

- **API** — HTTP handlers, no business logic. Tracked in [[KANBAN|the task board]].
- **Payments** — idempotency keys and retries. Risks in [[TECHNICAL_REPORT#Debt]].
````

### `TECHNICAL_REPORT.md`

````markdown
# Technical report

## Decisions

### Idempotency keys on payment intents
**Status:** decided (TASK-1). Retries replay the stored response instead of charging twice.

## Complexity

| Area | Complexity | Reason |
| --- | --- | --- |
| Payments | High | Retries and idempotency |
| Cart | Low | Plain CRUD |

> [!warning] Debt
> The ledger export scans the whole table — tracked as TASK-5.
````

## License

Free to use under the [MIT License](LICENSE).

Made by **Hussein El-Zein** — [GitHub (@HusseinElZein)](https://github.com/HusseinElZein) · [LinkedIn](https://dk.linkedin.com/in/hussein-el-zein-0656b7228)
