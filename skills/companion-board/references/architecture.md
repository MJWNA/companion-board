# Companion Board — Architecture & Rationale

Full design reference for the `companion-board` skill. The SKILL.md is the operating manual; this is the "why".

## The two-file contract

Everything flows through two JSON files in `<root>/companion/`, both gitignored (runtime state, not source):

- **`board-state.json`** (session → UI): the whole render state — items (files of any kind) + summaries, decisions, open_questions, diagram_edges, tasks, activity, branding, theme. The session rewrites it atomically; the server's `fs.watch` pushes it over SSE.
- **`tasks.json`** (UI → session): an append-only queue. The server only appends; the session is the sole mutator of task status.

```
 Terminal Claude (brain)              Bun server (dumb mirror)        Browser (you)
 writes board-state.json ──────────▶ fs.watch → push over SSE ─────▶ tabs/diagram/feed update live
 reads task (channel push OR queue) ◀── append task ◀── POST /task ◀── you Submit in a section
 claim → work → write status+result into board-state.json ──SSE──▶ kanban + feed tick
```

## The two-layer wake model (the key generalisation)

The original project companion relied solely on the `Monitor` tool: an idle session parked watching `tasks.json`. The failure mode — *"I submitted and the session did nothing"* — was that a submit only woke a session **actively parked**, and `Monitor` has a hard ~1-hour cap + firehose auto-stop. The generalised design inverts the spine:

1. **Primary — Channels (push).** A Channel MCP server (plugin `channel/`) watches the queue and pushes each new browser submit straight into the running session as a `<channel source="companion">` transcript message. No polling, no cap, two-way (the session replies via the channel's `reply` tool). This is the official Anthropic primitive purpose-built for "browser form → live session".
2. **Fallback — file queue.** When no channel is attached, submits sit in `tasks.json` and drain on `SessionStart` (the plugin hook reports "N tasks queued" and the session processes them). Durable, replayable, survives restarts.
3. **Optional — Monitor park.** A session running without the channel may still park on `Monitor` watching `tasks.json` for a live feel, accepting the ~1h cap (re-arm in a loop). Documented, not the default.

`session_active` in `board-state.json` reflects the tier so the UI shows "🟢 live" vs "🟡 queued" honestly.

## Task types

`note` · `comment` · `edit-doc` · `research` · `design-change` · `decision`. Status lifecycle: `queued → claimed → working → done`, plus `error` and `needs-input` (the session asks a question back through the channel — borrowed from LangGraph's richer HITL contract).

## Stack (no build step)

| Layer | Choice | Note |
|---|---|---|
| Runtime | Bun (pin recent) | `Bun.serve` SSE + static + `fs.watch`; `Bun.markdown` server-side GFM |
| Live | Datastar-class morphing | Template uses Idiomorph directly (morph-by-ID, focus/scroll-safe). Datastar is the heavier-batteries option; audit nothing depends on Datastar **Pro** (paywalled at v1.0). Fallback: htmx SSE + Idiomorph. |
| Diagrams | Mermaid v11 | Render once, then patch CSS node classes for live status (`data-processed` skip-rerender). Keep the SVG subtree out of the morph target. |
| Code | highlight.js | CDN |
| Styles | Hand-rolled, token-driven | `theme.tokens` override CSS custom properties; `body.sharp` gates zero-border-radius |

## SSE robustness (encoded in template/server.ts)
- **Watch the directory, not the file** — survives editors' temp-file+rename atomic saves (the Bun `fs.watch` rename gotcha). Debounce; re-stat on rename.
- Emit numeric `id:` per event for `Last-Event-ID` replay; `: ping` keepalive ~15s.
- On (re)connect the browser gets a full `/state` snapshot first frame and morphs it in, so a dropped connection self-heals without flicker.

## Inherited gotchas (do not regress)
1. `Bun.write(dest, Bun.file(tmp))` **copies**, it does not rename — breaks atomicity. Use `rename()` from `node:fs/promises`.
2. Never `bun add` inside a submodule of an orchestration workspace — it walks up and pollutes the root with `bun.lock`/`@types/bun`. The scaffolded app is self-contained.
3. Channels is research-preview — guard against protocol drift; the file-queue fallback is the safety net.

## Discovery heuristics (scripts/scaffold.ts)
- **Files (any kind):** walk the root (skip `node_modules`/`.git`/`companion`/build dirs), collect every renderable file and classify by extension into a `kind` (markdown/text/code/csv/sheet/pdf/image; unknown → binary, skipped). Default scope = planning artifacts (md/text/csv/sheet/pdf/image); `--code` adds source files. Order: README → `^\d+` numbered → alpha. Cap at `--max` (default 200), warn on drop.

## Render matrix (per kind)
The server is a dumb byte-pipe: `/render/:slug` returns server-rendered HTML for **markdown only** (`Bun.markdown`); `/raw/:slug` returns raw bytes for everything (Bun sets content-type by extension). The client (`app.js → openItem`) renders by kind:

| kind | how |
|---|---|
| markdown | fetch `/render` → inject HTML |
| code / text | fetch `/raw` as text → `<pre><code>` + highlight.js (code) |
| csv | fetch `/raw` → in-browser RFC-4180 parse → `<table>` |
| sheet (xlsx/xls/ods) | fetch `/raw` arraybuffer → SheetJS (CDN ESM, client-side) → `<table>` per sheet |
| image | `<img src="/raw/:slug">` (browser renders natively) |
| pdf | `<iframe src="/raw/:slug">` (browser renders natively) |
| binary | download link |

Keeping sheet/csv parsing client-side preserves the zero-dependency, dumb-mirror server (no `xlsx` npm dep in the template).
- **Categories:** top-level sub-folder name (title-cased); flat files → "Overview".
- **Title:** first `# H1` in the file, else humanised filename.
- **Branding:** `package.json` name if present.
- **Theme:** default Editorial Blueprint; the session enriches from `tailwind.config.*` / `globals.css` / brand docs at confirm time. Best-effort + human confirmation — never silently guess a brand and ship it.

## Prior art that shaped this (2026-05 research)
- **Dumb mirror + file queue** is under-explored — most observability tools (disler/claude-code-hooks-multi-agent-observability, agents-observe) run a stateful SQLite server and are read-only. The closest write-back analog (ek33450505/claude-code-dashboard) reinvents `tasks.json` as a SQLite `task_queue` — we drop the DB.
- **Channels** (code.claude.com/docs/en/channels) is the official generalisation of the loop; its `fakechat` example is literally "browser form on localhost → running session".
- **Auto-discovery is the differentiator** — docsify hand-maintains a sidebar; md-viewer-py flat-scans; none infer structure. log4brains' "metadata from text + git history" and obsidian-kanban's `##`=column/`- [ ]`=card conventions are the schema prior art for any future ADR/kanban expansion.
