# Companion Board — Session Protocol (read when working this board)

The Bun server is a dumb mirror. YOU (the Claude session) are the brain. Loop:

## On session start
1. The `SessionStart` hook rebuilds `board-state.json` and starts the server (idempotent).
2. If `tasks.json` has `status:"queued"` items, tell the user "N tasks queued — draining now" and process them oldest-first.

## How tasks arrive
- **Live (preferred):** the Companion channel pushes each browser submit straight into this session as a `<channel source="companion">` message. Act on it immediately, then reply through the channel's `reply` tool — your write-back lands in `board-state.json`.
- **Queued (fallback):** if no channel is attached, submits sit in `tasks.json` until a session drains them (on start, or when you explicitly check).

## Processing a task (→ work → board-state.json)
For each task:
1. **Claim it:** set its `status` to `"claimed"` then `"working"` in `tasks.json` AND mirror into `board-state.json.tasks` (rebuild via `bun run build-state.ts`, or edit state directly). Add an `activity` entry (`{ts, kind, icon, text}`).
2. **Do the work by `type`:**
   - `note` — append the note to the relevant doc or a notes file; no research.
   - `comment` — record against the doc; reply in chat / via channel.
   - `edit-doc` — edit the `target` doc per the body; re-summarise.
   - `research` — run the research (forked agents / Context7), write findings to `research/<id>.md`, set the task `result` to a 1–2 line summary + the file path, surface it in the Research tab.
   - `design-change` — apply or propose the change; record result.
   - `decision` — update the matching `decisions[]`/`open_questions[]` entry in `companion.config.json` (so it persists a rebuild) and in state.
3. **Finish:** set `status:"done"`, write `result`, rebuild/refresh `board-state.json` (the server pushes it → UI updates). Archive done tasks out of `tasks.json` periodically so the queue file stays small.

## Waiting for new submits (live tier, no channel)
When idle and no channel is attached, you may **park on the `Monitor` tool watching `tasks.json`** and set `session_active:true`. On a submit, Monitor wakes you → drain. Note Monitor's ~1h cap — re-arm in a loop, or prefer the channel. When you stop watching, set `session_active:false` so the UI shows "🟡 queued".

## Safety
- Append-only from the server; you are the only mutator of task status.
- Always write `board-state.json` atomically (build-state.ts does tmp+rename).
- Never block the user's chat turn while parked — yield with a clear "I'm watching the companion; submit when ready."
