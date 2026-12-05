# Project Manager

A local-first project management app that lives on top of plain files in a Git repository. Link a folder that holds the project files and the app gives you a Kanban board, a QA board, test cases, QA runs, an overview, and two Markdown documents. The files are the source of truth: there is no database, the app writes straight to the files, and it picks up changes made outside the app while it is open.

It works the way a desktop Git client handles repositories: you link a folder by path, the app remembers the folder in a small preferences file, and it finds the project files in that folder by itself.

The app runs on your machine, binds to `127.0.0.1`, and talks to nothing else. The app's **Projects** dialog has a setup guide with the full file format and a ready-to-paste prompt that sets the repository up for you.

## Prerequisites

| To run with Docker | To run from source |
| --- | --- |
| Docker with Compose | Node.js 22.12 or newer (tested with Node 26.14) |
| Nothing else | npm, which comes with Node |

## The files a project needs

A project is any folder with some or all of these six files, named exactly like this. The app searches the whole folder you link — the root or any subfolder (the setup guide's prompt uses a `ProjectManagerAi` folder by convention) — and **Use an existing file…** can point a tab at any file inside it. You can also start with an empty folder: a missing file can be created from its tab in the app.

| File | What it holds |
| --- | --- |
| `KANBAN.json` | Development tasks |
| `QA_BOARD.json` | QA items: defects and quality work |
| `TEST_CASES.json` | Test definitions |
| `QA_RUNS.json` | Test executions |
| `AI_ARCHITECTURE_MAP.md` | Architecture and dependencies |
| `TECHNICAL_REPORT.md` | Decisions, complexity and debt |

The four JSON files share one shape — `enums` (named lists of values), `fields` (the columns an item can have), `items` (rows with an `id` and a `title`) and `view` (which field makes the board columns). The two Markdown files are ordinary Markdown. The app's setup guide describes the format in full and includes a prompt that makes an AI create all six files for you.

To start from a complete example:

```sh
mkdir -p projects/my-project/ProjectManagerAi
cp examples/demo-project/* projects/my-project/ProjectManagerAi/
```

## Run with Docker

```sh
docker compose up -d --build
```

Then open <http://127.0.0.1:8090>.

- **A different port.** The app runs on `8090`. To use another one, run `PORT=3000 docker compose up -d --build` and open <http://127.0.0.1:3000>.
- **Which folder on your PC the app can see.** The container only sees what you mount, and by default Compose mounts your Documents folder (`~/Documents` — Compose expands `~` to the home directory on Windows, macOS and Linux alike) at `/projects`. Nothing to configure: the folder picker starts in your Documents on any machine. To mount something else, override for one run (`PMAI_PROJECTS=~ docker compose up -d --build` mounts your whole home) or set `PMAI_PROJECTS` in the environment.
- **How to link a folder.** Click **Projects**, then **Browse…** to click through to the folder and press **Use this folder** — or type the path *as the container sees it*, such as `/projects/my-project`, and click **Link**.
- **Where the list of linked folders is kept.** In the `prefs` volume (a single JSON file at `/data/prefs.json`). Remove a project in the **Projects** dialog; that only forgets the folder and never changes its files. `docker compose down -v` also erases the list.
- **Change detection.** Docker Desktop on Windows and macOS does not pass file changes from the host into the container, so the app polls the files every second (`WATCH_POLL_MS`). On Linux you can set `WATCH_POLL_MS=0` to use change events instead.
- **Exposing it further.** The app reads and writes files on your disk and has no login. Keep it on `127.0.0.1`. If you put it behind a reverse proxy, pass the hostname it is served under with `ALLOWED_HOSTS=pm.example.com`.

Stop it with `docker compose down`. Add `-v` to also forget the linked folders.

## Run from source

```sh
npm ci
npm run build
npm start
```

Then open <http://127.0.0.1:8090>. Click **Projects**, enter the folder's path as it is on this machine (for example `C:\Users\you\repos\my-project` or `/home/you/repos/my-project`), and click **Link**.

When run this way the preferences file is `data/prefs.json` inside the repository folder. It is created on first use and is not committed.

### Development

```sh
npm run dev
```

This recompiles the server when it changes and serves the frontend with live reload at <http://127.0.0.1:5173>. The API and WebSocket requests go to the server on port `8090`, so run `npm start` once in another terminal if the server is not running.

## Environment variables

| Variable | Default | Purpose |
| --- | --- | --- |
| `PORT` | `8090` | Port to listen on |
| `HOST` | `0.0.0.0` | Address to bind. Set `HOST=127.0.0.1` to refuse connections from other machines |
| `PREFS_FILE` | `data/prefs.json` | Where the list of linked folders is stored |
| `WATCH_POLL_MS` | `0` (off) | Poll files at this interval instead of using change events |
| `DEBOUNCE_MS` | `150` | Time to wait after a file changes before reloading |
| `ALLOWED_HOSTS` | empty | Extra hostnames accepted in the Host header |
| `MAX_FILE_BYTES` | `2097152` | Largest project file the app will read or write |
| `MAX_BODY_BYTES` | `8388608` | Largest request body |
