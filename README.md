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
  <a href="LICENSE"><img src="https://img.shields.io/badge/license-MIT-blue.svg" alt="License: MIT" /></a>
  <a href="https://github.com/HusseinElZein/ProjectManagerAI/releases/latest"><img src="https://img.shields.io/github/v/release/HusseinElZein/ProjectManagerAI?sort=semver" alt="GitHub release" /></a>
  <a href="https://github.com/HusseinElZein/ProjectManagerAI/packages/container/projectmanagerai"><img src="https://img.shields.io/badge/docker-ghcr.io-2496ED?logo=docker&logoColor=white" alt="Docker image on GHCR" /></a>
  <img src="https://img.shields.io/badge/storage-files%20in%20your%20repo-8ab4f8" alt="Storage: files in your repo" />
  <img src="https://img.shields.io/badge/architecture-local--first-34d399" alt="Local-first" />
  <img src="https://img.shields.io/badge/AI-independent-a78bfa" alt="AI independent" />
</p>

<p align="center">
  Made by <strong>Hussein El-Zein</strong>&nbsp;&nbsp;·&nbsp;
  <a href="https://github.com/HusseinElZein">GitHub</a>&nbsp;&nbsp;·&nbsp;
  <a href="https://dk.linkedin.com/in/hussein-el-zein-0656b7228">LinkedIn</a>
</p>

<p align="center">
  <img src="docs/screenshots/ai-live-board.svg" width="880" alt="An AI agent writes two lines into KANBAN.json and the Kanban board shows the new card the moment the file is saved" />
</p>

<p align="center">
  Your AI coding agent edits <code>KANBAN.json</code> → the board shows the new card the moment the file is saved.<br />
  No refresh, no import, no sync button. The files in your repo are the whole system.
</p>

<br />

## Quick start

**Docker (recommended)** — one command, no clone, no build. Mount the folder that contains your repositories; the examples use your home folder. Only files inside the mounted folder are available to the app, so choose a parent folder that includes the repos you want to manage.

```sh
docker run --pull always -d --name project-manager \
  -p 127.0.0.1:8090:8090 \
  -v "$HOME:/projects" \
  -v project-manager-data:/data \
  ghcr.io/husseinelzein/projectmanagerai:latest
```

**If you are on Windows, use this command in PowerShell.** Set `$projects` to the folder containing your repositories; use forward slashes if you change the path (for example, `D:/Repos`):

```powershell
$projects = $env:USERPROFILE
docker run --pull always -d --name project-manager `
  -p 127.0.0.1:8090:8090 `
  --mount "type=bind,source=$projects,target=/projects" `
  -v project-manager-data:/data `
  ghcr.io/husseinelzein/projectmanagerai:latest
```

Avoid mounting an entire drive unless you intend to give the app access to everything on it.

Then open <http://127.0.0.1:8090>, click **Projects → Browse**, pick the folder you want to manage, and start creating tasks. That's it — no AI, no setup wizard, no account.

> **Prefer Docker Compose or building from source?** Clone the repo and use `docker compose up -d --build` — see [Run it](#run-it).

**Or clone and run:**

```sh
git clone https://github.com/HusseinElZein/ProjectManagerAI.git
cd ProjectManagerAI
docker compose up -d --build
```
## What it does

Point it at a repository — a **Kanban board, a QA board, test cases, QA runs, an architecture map and a technical report** appear instantly. Everything is derived from plain files that live in your repo, next to your code:

| File | Holds |
| --- | --- |
| `KANBAN.json` | Development tasks |
| `QA_BOARD.json` | Defects and quality work |
| `TEST_CASES.json` | Test definitions |
| `QA_RUNS.json` | Test executions |
| `AI_ARCHITECTURE_MAP.md` | Architecture and dependencies |
| `TECHNICAL_REPORT.md` | Decisions, complexity and debt |
| `archive.md` | Archived items, created on first archive |

Drag cards between columns, edit anything, write Markdown — and every change is validated and written straight back to those files. Edit a file in your editor and the app updates live. Commit, diff, branch and review your project management exactly like your code.

Every item also has an **Archive** action: it removes the item from its board or list and appends a readable summary to `archive.md` (shown in the **Archives** tab), with an **Undo** button for a few seconds. Boards can be searched by ID, title and text such as the description, and a board can be switched between kanban columns and a category-grouped list in *Schema → Board settings* — cards and rows can be dragged between categories in either view.

Drag cards between columns, edit anything, write Markdown — and every change is validated and written straight back to those files. Edit a file in your editor and the app updates live. Commit, diff, branch and review your project management exactly like your code.

## Who it's for

- **Developers who want lightweight project management** without signing up for yet another external service.
- **Developers who want their project data version-controlled** — next to the code it describes, in the same commits, branches and reviews.
- **Developers using AI coding agents** who want to see and steer what their agent is doing through real boards.
- **Anyone who prefers local, self-hosted, privacy-conscious tools** — no cloud, no telemetry, no accounts.
- **Individuals and teams** who want tasks, QA, test cases and technical documentation in one place without maintaining a separate system.

AI is never required. Project Manager is a complete project management tool on its own — see [Use it your way](#use-it-your-way).

## Use it your way

**Manual project management.** Manage the entire project through the visual interface: create tasks, move cards, customize workflows, fields and statuses, track QA, run test cases and maintain documentation. No AI required.

**AI-assisted project management.** Let your existing coding agent maintain the project files while you monitor progress, review its changes and manage priorities through the app.

**Combined workflow.** You and your agent work on the same project files at the same time — the app updates live as either of you edits.

> Built for developers. Enhanced by AI. Dependent on neither cloud services nor AI providers.
> Whether you manage your project manually, collaborate with an AI coding agent, or combine both approaches, your repository remains the single source of truth.

## Bring your own AI

Project Manager ships **no AI model, no API keys and no provider lock-in**. It works with any coding agent that can read and edit local files — for example:

- GitHub Copilot
- Claude Code
- Cursor
- OpenAI Codex
- Gemini CLI
- OpenCode
- — or any other file-capable coding agent

The built-in **setup guide** (in the app) generates a ready-to-paste prompt that has your agent create and fill all the project files — the boards, docs and the archive — for your repository, plus two reusable skills (`pm-boards` and `pm-boards-update`) that keep the agent working through the boards from then on.

Don't use AI? Ignore this section entirely — the app is fully functional without it.

## Why it's smart

- **The files are the database.** There is nothing to back up, export or migrate. Your project state lives where your code lives, so it version-controls, diffs and travels with the repo.
- **It remembers your repositories** like a desktop Git client: link a folder once (by clicking through folders — no path typing) and it's there after every restart.
- **It plays well with AI agents** — if you want it to. An AI that works in your repo can read and update the same boards. The setup guide generates the prompt and skills that make this a one-paste setup.
- **Nothing breaks silently.** Every edit is validated before it's written; a broken file is never overwritten — the app shows what's wrong, keeps the last good view, and recovers the moment the file is fixed. Files are saved atomically, so an interrupted write can't corrupt anything.
- **Safe by design.** Runs locally, no network calls. Refuses writes that would make documents invalid, and applies edits to the newest file content so concurrent changes don't clobber each other.

## Lightweight architecture

The architecture is the product: it introduces no infrastructure you don't already have.

- No database
- No cloud dependency
- No user accounts
- No AI dependency — AI is optional
- No API keys required by Project Manager
- No external project management service
- No AI execution or orchestration infrastructure
- Project data lives directly inside your Git repository
- Live synchronization between the app and the files on disk
- Dynamic fields, enums, statuses and workflows — defined per project, in the files
- One small self-hosted application, distributed through Docker

Your project data stays portable, human-readable and version-controlled, forever.

## How it fits together

```mermaid
flowchart LR
    repo["📁 Your repository<br/>KANBAN.json · QA_BOARD.json<br/>TEST_CASES.json · QA_RUNS.json<br/>architecture + report (Markdown)"]
    app["🎨 Project Manager<br/>boards · lists · overview<br/>live updates · validated writes"]
    you(["👤 You"])
    agent(["🤖 Your AI agent (optional)"])

    you -->|"click, drag, edit"| app
    app -->|"reads & watches live"| app
    app -->|"validates, then writes"| repo
    agent -->|"reads & updates the same files"| repo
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

## What it is not

- Not an AI coding agent
- Not an AI agent orchestration platform
- Not an enterprise project management suite
- Not a cloud-based collaboration service
- Not a replacement for your existing coding agent

It is a lightweight, standalone, interactive project management application that works directly with the files inside your Git repository. AI integration enhances the experience — it never becomes a dependency.

## Run it

### With Docker

A prebuilt image is published on GHCR — `docker run` (see [Quick start](#quick-start)) needs nothing else. To build from source instead:

```sh
docker compose up -d --build
```

Open <http://127.0.0.1:8090>.

- **Which folder the app can see:** Compose mounts your home folder at `/projects` by default. The app can only browse and edit files inside this mounted folder. If your repositories are elsewhere, set `PMAI_PROJECTS` to their parent folder before starting Compose; in PowerShell, for example: `$env:PMAI_PROJECTS = 'D:/Repos'; docker compose up -d --build`.
- **A different port:** `PORT=3000 docker compose up -d --build` — `127.0.0.1:3000`.
- **Link a folder:** click **Projects**, then **Browse** to click through the folder and press **Use this folder** — or type the path *as the container sees it*, such as `/projects/my-project`.
- **Remembered everywhere:** the list of linked folders is kept in a small JSON file in the `prefs` volume. It survives restarts and rebuilds; `docker compose down -v` erases it.
- **Change detection:** the app polls files every second by default so edits appear even on systems that drop file-change notifications. On Linux, set `WATCH_POLL_MS=0` to rely on native change events instead.
- **Keep it local:** the app writes to your disk and has no login — keep it on `127.0.0.1`. Behind a reverse proxy, pass `ALLOWED_HOSTS=pm.example.com`.

<details>
<summary><strong>Optional: connect your coding agent</strong></summary>

Open the in-app **setup guide**: it shows the complete file format, a working example per file, and a ready-to-paste prompt that has your agent create all the project files — the boards, docs and the archive — for your repository, plus two reusable skills (`pm-boards` and `pm-boards-update`) that keep the agent working through the boards from then on. This step is entirely optional; the app works fully without it.

</details>

<details>
<summary><strong>Configuration reference</strong></summary>

| Variable | Default | Purpose |
| --- | --- | --- |
| `PORT` | `8090` | Port to listen on |
| `HOST` | `0.0.0.0` | Address to bind; set `127.0.0.1` to refuse other machines |
| `PREFS_FILE` | `data/prefs.json` | Where linked folders are stored |
| `WATCH_POLL_MS` | `1000` | Poll files at this interval as a fallback for missed change events; set to `0` to disable polling |
| `DEBOUNCE_MS` | `150` | Wait after a file change before reloading |
| `ALLOWED_HOSTS` | empty | Extra hostnames accepted in the Host header |
| `MAX_FILE_BYTES` | `2097152` | Largest project file read or written |
| `MAX_BODY_BYTES` | `8388608` | Largest request body |

</details>

### From source

Requires Node.js 22.12 or newer.

```sh
npm ci
npm run build
npm start
```

Open <http://127.0.0.1:8090> and link a folder. Preferences land in `data/prefs.json`.

For development: `npm run dev` recompiles the server on change and serves the frontend with live reload at <http://127.0.0.1:5173>.

## The project files

The project files sit in the folder you link — at its root or inside it (the setup guide's prompt uses a `ProjectManagerAi` folder by convention) — and **Use an existing file↗** can point a tab at any file. Start with an empty folder if you like: a missing file can be created from its tab with a sensible starting structure, and nothing is ever overwritten. `archive.md` is different: the app creates it on the first archive and appends to it whenever an item is archived.

The four JSON files share one shape — `enums` (named lists of values, with colors and optional meanings such as *completed* or *blocked*), `fields` (the columns an item can have: text, number, date, enum or references to items in the other files), `items` (rows with a stable `id` and a `title`) and `view` (which enum makes the board columns).

The Markdown files are ordinary Markdown: tables, task lists, math, Mermaid diagrams, callouts, and `[wikilinks](wikilinks)` between the documents.

Details live in [`docs/format.md`](docs/format.md), and a complete working project is in [`examples/demo-project`](examples/demo-project) — point the app at that folder to explore every feature immediately.

## License

Free to use under the [MIT License](LICENSE).

Made by **Hussein El-Zein** · [GitHub (@HusseinElZein)](https://github.com/HusseinElZein) · [LinkedIn](https://dk.linkedin.com/in/hussein-el-zein-0656b7228)
