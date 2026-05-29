---
name: companion-board
description: Scaffold a live local planning companion for ANY repository's doc set. Renders a markdown doc set with summaries + a category tree, tracks a decision log and open questions on an Overview dashboard (with a live decision-flow diagram + task kanban), and lets you dispatch typed tasks (note / comment / edit-doc / research / design-change / decision) from the browser to a running Claude Code session. Use when the user wants a "companion", "companion board", "planning companion", "companion HTML", "doc board", "planning UI", "live planning dashboard", "a UI to plan/track this project's docs", or wants to turn a folder of markdown docs into an interactive board they can open and send work from. Works in any workspace, themeable per project. The Bun server is a dumb mirror; the Claude session is the brain.
---

# Companion Board

A repo-agnostic generalisation of the landing-pages planning companion. It scaffolds a self-contained Bun web app into `<docsRoot>/companion/` that renders a project's docs and dispatches typed tasks back to a live Claude Code session.

## Core principle (do not violate)

**Session is the brain. Server is a dumb mirror. Files are the database.**
- The Bun server NEVER reasons and NEVER calls an external API. It serves the UI, mirrors `board-state.json` to the browser over SSE, and appends browser submits to `tasks.json`.
- The Claude session is the only intelligence — it reads submits, does the work, and writes status/results back into `board-state.json`.
- No SQLite, no WebSockets, no auth. Flat JSON + SSE + Bun.

## When to use / not use

Use when a user wants an openable, live planning UI over a folder of markdown docs in any repo. Do NOT use for production app UI, dashboards backed by a database, or read-only doc viewers (those don't need the task-dispatch loop).

## Workflow

### 1. Locate the doc set
Confirm the target repo (usually cwd) and the docs root. Default: `docs/` if it exists, else the repo root. Ask the user if ambiguous.

### 2. Probe (discover, propose — no writes)
Run the scaffold engine's probe from the repo root:
```bash
bun ${CLAUDE_SKILL_DIR}/scripts/scaffold.ts probe <docsRoot> > /tmp/companion.config.json
```
It auto-discovers markdown (README first, then numbered `NN-*.md`, then alpha), infers categories from sub-folders (flat files → "Overview"), pulls each doc's `# H1` as its title, and seeds a default "Editorial Blueprint" theme + branding (from `package.json` name if present). Decisions / open questions / diagram edges start empty.

### 3. Confirm + enrich (the human-in-the-loop step)
Show the user the proposed doc list, categories, and branding. Then **enrich the config before applying**:
- **Theme:** if the repo has brand tokens, set them. Read `tailwind.config.*`, `**/globals.css` (`:root{ --… }`), a logo/favicon, or an existing brand doc, and map the primary/accent/paper/ink colours into `theme.tokens` (`--navy` = primary surface ink, `--gold` = accent, `--paper`/`--paper-2` = backgrounds, `--ink` = display type). Set `theme.fonts` if the project has known fonts. Set `theme.sharpEdges` (true = zero border-radius). Honour any project brand rules (e.g. a "no rounded corners" rule → `sharpEdges:true`).
- **Trackers:** if the docs already encode decisions/ADRs/open questions, seed `decisions[]` (`{id,label,status: decided|recommended|open,note}`), `open_questions[]`, and `diagram.edges` (pairs of decision IDs that draw the live flow). Otherwise leave empty — the session fills them as work happens.
- **Branding:** set `branding.eyebrow` + `branding.heading` to something project-appropriate.
Edit `/tmp/companion.config.json` to reflect all of the above.

### 4. Apply (scaffold + config + build)
```bash
bun ${CLAUDE_SKILL_DIR}/scripts/scaffold.ts apply <docsRoot> /tmp/companion.config.json
cd <docsRoot>/companion && bun install && bun run build-state.ts
```
This copies the template into `<docsRoot>/companion/` (runtime state + node_modules excluded), writes the confirmed config, and builds the initial board state.

### 5. Run it
```bash
cd <docsRoot>/companion && bun run server.ts    # prints the localhost URL; port also in .companion-port
```
Tell the user the URL. (Once the plugin's SessionStart hook is installed, the server boots automatically each session and drains any queued tasks — see the plugin hook.)

### 6. Work the loop
Read `<docsRoot>/companion/PROTOCOL.md` and follow it: claim a task (`queued→claimed→working→done`), do the work by `type`, write `result` + rebuild `board-state.json` (the browser sees it live). Tasks arrive live via the Companion channel (if attached) or are drained from `tasks.json` on session start. See `references/architecture.md` for the full design and the wake-mechanism details.

## Gotchas (baked into the template — keep them)
- **Atomic writes:** state/queue files use `rename()` from `node:fs/promises`, never `Bun.write(dest, Bun.file(tmp))` (which copies, defeating atomicity).
- **No upward `bun add`:** the scaffolded app is self-contained with its own `package.json` + local `node_modules`. Never `bun add` from inside a submodule of an orchestration workspace — it pollutes the root. `bun install` inside `<docsRoot>/companion/` only.
- **Watch the directory, not the file** (SSE file-watch survives atomic renames); emit numeric `id:` per SSE event; keepalive ping ~15s.

## Bundled
- `scripts/scaffold.ts` — discovery + scaffold engine (probe / apply)
- `template/` — the Bun app copied into the target repo
- `references/architecture.md` — full design, wake model, prior-art rationale
