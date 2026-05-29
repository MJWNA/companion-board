# Companion Board

A Claude Code **plugin** that scaffolds a live local planning companion for *any* repository's doc set.

Open a folder of markdown docs as an interactive board: rendered docs with summaries and a category tree, a decision log + open questions on an Overview dashboard (live decision-flow diagram + task kanban), and per-section **Submit** boxes that dispatch typed tasks (note / comment / edit-doc / research / design-change / decision) to a running Claude Code session, which acts on them and writes results back **live**.

## Principle

**Session is the brain. Server is a dumb mirror. Files are the database.**
The Bun server never reasons — it serves the UI, mirrors `board-state.json` to the browser over SSE, and appends browser submits to `tasks.json`. A running Claude Code session is the only intelligence: it reads submits (pushed live via a Channel, or drained from the queue on session start), does the work, and writes status/results back. No SQLite, no WebSockets, no auth.

## Install

```bash
git clone https://github.com/MJWNA/companion-board
cd companion-board/channel && bun install && cd ..   # channel MCP server deps (MCP SDK)
```
Then register it as a Claude Code plugin (via your marketplace, or for local dev point Claude at this dir). The channel is a research-preview feature — attach it with `claude --channels plugin:companion-board` (or `--dangerously-load-development-channels server:companion_channel` during development). The scaffolded board itself works without the channel; submits then drain via the SessionStart hook.

Then, in any repo, ask Claude: *"set up a companion board for this project's docs"* (or invoke the `companion-board` skill). It will:
1. **Probe** the repo — discover the doc set, infer ordering + categories, sniff branding.
2. **Confirm + theme** — you review the doc list and the theme is mapped from the project's brand tokens.
3. **Scaffold** `<docsRoot>/companion/` and start the board at `http://localhost:4318`.

## Layout

```
companion-board/
  plugin.json                     manifest (skill + SessionStart hook + channel)
  skills/companion-board/
    SKILL.md                      operating manual
    scripts/scaffold.ts           discovery + scaffold engine (probe / apply)
    template/                     the Bun app copied into the target repo
    references/architecture.md    full design + wake model + prior-art rationale
  channel/                        Channel MCP server — pushes browser submits into a live session
  hooks/                          SessionStart hook — boots the server + drains queued tasks
```

## How tasks reach Claude

- **Live:** the Companion channel pushes each browser submit straight into the running session (two-way, no polling).
- **Queued:** with no session open, submits wait in `tasks.json` and drain on the next `SessionStart`.

See `skills/companion-board/references/architecture.md` for the full design.

## Credits

Generalised from a project-specific landing-pages planning companion. Research-informed (2026-05) by the Claude Code observability + HITL-bridge ecosystem; the dumb-mirror + file-queue design is deliberately lighter than the SQLite-server norm.
