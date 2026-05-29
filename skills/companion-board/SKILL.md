---
name: companion-board
description: Scaffold a live local planning companion for ANY project — codebase, research, real-life project, planning effort, or any mix. Renders the project's files of ANY type (markdown, text, source code, CSV, Excel/spreadsheets, PDFs, images) with summaries + a category tree, tracks a decision log and open questions on an Overview dashboard (live decision-flow diagram + task kanban), and lets you dispatch typed tasks (note / comment / edit / research / design-change / decision) from the browser to a running Claude Code session. Use when the user wants a "companion", "companion board", "project companion", "planning companion", "companion HTML", "planning UI", "live planning dashboard", "a UI to plan/track this project", or wants to turn a folder of project files into an interactive board they can open and send work from. Works in any workspace, themeable per project, not limited to markdown. The Bun server is a dumb mirror; the Claude session is the brain.
---

# Companion Board

A repo-agnostic **project companion** generalised from the landing-pages planning companion. It scaffolds a self-contained Bun web app into `<root>/companion/` that renders a project's files (any type — see the kind matrix below) and dispatches typed tasks back to a live Claude Code session.

**It is NOT a markdown viewer.** The project can be code, research, a real-life project (leases/photos/sheets), planning, or a mix. Renderable kinds: `markdown` (→HTML), `text`/`code` (→highlighted), `csv` (→table), `sheet` (xlsx/xls/ods →table via SheetJS client-side), `pdf` (→inline iframe), `image` (→inline img), `binary` (→download link).

## Core principle (do not violate)

**Session is the brain. Server is a dumb mirror. Files are the database.**
- The Bun server NEVER reasons and NEVER calls an external API. It serves the UI, mirrors `board-state.json` to the browser over SSE, and appends browser submits to `tasks.json`.
- The Claude session is the only intelligence — it reads submits, does the work, and writes status/results back into `board-state.json`.
- No SQLite, no WebSockets, no auth. Flat JSON + SSE + Bun.

## When to use / not use

Use when a user wants an openable, live planning UI over a folder of project files (any type) in any repo or project. Do NOT use for production app UI, dashboards backed by a database, or read-only file viewers (those don't need the task-dispatch loop).

## Workflow

### 1. Locate the project files
Confirm the target project (usually cwd) and the root to scan. Default: `docs/` if it exists, else the repo root. Ask the user what the project IS (codebase / research / real-life / planning) and which folder holds the files that matter — that frames the right root.

### 2. Probe (discover, propose — no writes)
Run the scaffold engine's probe from the project root:
```bash
bun ${CLAUDE_SKILL_DIR}/scripts/scaffold.ts probe <root> > /tmp/companion.config.json
# add --code to include source files; --max=N to raise the file cap (default 200)
```
It auto-discovers project files of every renderable kind (README first, then numbered, then alpha), classifies each by `kind` (markdown/text/code/csv/sheet/pdf/image), infers categories from sub-folders (flat files → "Overview"), pulls a markdown `# H1` as its title (else humanised filename), and seeds a default "Editorial Blueprint" theme + branding (from `package.json` name if present). Decisions / open questions / diagram edges start empty.

**Default scope is planning artifacts** (docs/text/csv/sheets/pdf/images) — NOT every source file, since a board flooded with thousands of code files is useless. For a coding project, either pass `--code` (if the user wants the source browsable) or add specific key files (the spec, the schema, a few entrypoints) to `items` by hand. The renderer handles every kind regardless. If the probe warns it dropped files past `--max`, narrow the root or raise the cap.

### 3. Confirm + enrich (the human-in-the-loop step)
Show the user the proposed file list (with kinds), categories, and branding. Then **enrich the config before applying**:
- **Theme:** if the repo has brand tokens, set them. Read `tailwind.config.*`, `**/globals.css` (`:root{ --… }`), a logo/favicon, or an existing brand doc, and map the primary/accent/paper/ink colours into `theme.tokens` (`--navy` = primary surface ink, `--gold` = accent, `--paper`/`--paper-2` = backgrounds, `--ink` = display type). Set `theme.fonts` if the project has known fonts. Set `theme.sharpEdges` (true = zero border-radius). Honour any project brand rules (e.g. a "no rounded corners" rule → `sharpEdges:true`).
- **Trackers:** if the project files already encode decisions/ADRs/open questions, seed `decisions[]` (`{id,label,status: decided|recommended|open,note}`), `open_questions[]`, and `diagram.edges` (pairs of decision IDs that draw the live flow). Otherwise leave empty — the session fills them as work happens.
- **Branding:** set `branding.eyebrow` + `branding.heading` to something project-appropriate.
Edit `/tmp/companion.config.json` to reflect all of the above.

### 4. Apply (scaffold + config + build)
```bash
bun ${CLAUDE_SKILL_DIR}/scripts/scaffold.ts apply <root> /tmp/companion.config.json
cd <root>/companion && bun install && bun run build-state.ts
```
This copies the template into `<root>/companion/` (runtime state + node_modules excluded), writes the confirmed config, and builds the initial board state.

### 5. Run it
```bash
cd <root>/companion && bun run server.ts    # prints the localhost URL; port also in .companion-port
```
Tell the user the URL. (Once the plugin's SessionStart hook is installed, the server boots automatically each session and drains any queued tasks — see the plugin hook.)

### 6. Work the loop
Read `<root>/companion/PROTOCOL.md` and follow it: claim a task (`queued→claimed→working→done`), do the work by `type`, write `result` + rebuild `board-state.json` (the browser sees it live). Tasks arrive live via the Companion channel (if attached) or are drained from `tasks.json` on session start. See `references/architecture.md` for the full design and the wake-mechanism details.

## Gotchas (baked into the template — keep them)
- **Atomic writes:** state/queue files use `rename()` from `node:fs/promises`, never `Bun.write(dest, Bun.file(tmp))` (which copies, defeating atomicity).
- **No upward `bun add`:** the scaffolded app is self-contained with its own `package.json` + local `node_modules`. Never `bun add` from inside a submodule of an orchestration workspace — it pollutes the root. `bun install` inside `<root>/companion/` only.
- **Watch the directory, not the file** (SSE file-watch survives atomic renames); emit numeric `id:` per SSE event; keepalive ping ~15s.

## Bundled
- `scripts/scaffold.ts` — discovery + scaffold engine (probe / apply)
- `template/` — the Bun app copied into the target repo
- `references/architecture.md` — full design, wake model, prior-art rationale
