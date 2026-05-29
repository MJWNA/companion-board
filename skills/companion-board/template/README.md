# Companion Board

Local planning UI for this project. Renders the project's files (markdown, text, code, CSV, spreadsheets, PDFs, images), tracks decisions, and lets you dispatch typed tasks to a running Claude Code session.

## Run
```bash
bun install               # first time only
bun run build-state.ts    # generate board-state.json from companion.config.json
bun run server.ts         # serves http://localhost:4318 (port in .companion-port)
```
Open the printed URL. A `SessionStart` hook also starts it automatically each session.

## Configure
Everything is driven by `companion.config.json`:
- `items` / `categories` — the project files (each with a `kind`) and their grouping (paths are relative to `rootRel`).
- `decisions` / `open_questions` — the trackers shown on Overview.
- `diagram.edges` — pairs of decision IDs that draw the live decision-flow diagram (omit/empty to hide it).
- `theme` — `tokens` (CSS custom properties), `fonts` (display/body/mono + a Google Fonts href), `sharpEdges` (true = zero border-radius).
- `branding` — `eyebrow` + `heading` shown in the masthead.

## How it talks to Claude
- The browser writes tasks to `tasks.json` (append-only) via the server.
- A running Claude session acts on them — pushed live via the Companion channel, or drained from the queue on session start — and writes status + results back into `board-state.json`, which the browser sees live over SSE.
- No session open = tasks wait in the queue; the next session drains them. See `PROTOCOL.md`.

## Files
`server.ts` mirror · `build-state.ts` state generator · `render.ts` markdown · `app.js`/`index.html`/`styles.css` UI · `companion.config.json` config · `PROTOCOL.md` session loop.
