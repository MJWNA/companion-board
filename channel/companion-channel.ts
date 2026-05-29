#!/usr/bin/env bun
/**
 * Companion Board — Channel MCP server (the live push spine).
 *
 * A stdio MCP server with the experimental `claude/channel` capability. It watches every
 * scaffolded companion's tasks.json under the launch cwd and PUSHES each newly-queued task
 * into the running Claude Code session as a <channel source="companion"> transcript event,
 * so a submit wakes the session instantly — no Monitor-park, no polling, no 1h cap.
 *
 * The session is the brain: it claims/works the task and writes status+result back into
 * board-state.json itself (the browser sees it live over SSE). This channel is push-only;
 * it exposes one lightweight `companion_note` tool so the session can post an activity line
 * back if it wants, but the source of truth for write-back remains the JSON files.
 *
 * Launch (research preview):
 *   claude --channels plugin:companion-board
 *   claude --dangerously-load-development-channels server:companion_channel   (dev)
 *
 * NOTE: Channels require Anthropic auth (claude.ai / Console API key) and are a research
 * preview — the protocol may change. The file-queue + SessionStart drain is the fallback.
 */
import { Server } from "@modelcontextprotocol/sdk/server/index.js";
import { StdioServerTransport } from "@modelcontextprotocol/sdk/server/stdio.js";
import { ListToolsRequestSchema, CallToolRequestSchema } from "@modelcontextprotocol/sdk/types.js";
import { watch } from "node:fs";
import { readdirSync, statSync, existsSync, readFileSync } from "node:fs";
import { join, relative } from "node:path";

const CWD = process.cwd();
const IGNORE = new Set(["node_modules", ".git", ".next", "dist", "build", ".turbo", "coverage"]);

// --- discover every scaffolded companion under cwd (companion/companion.config.json) ---
function findCompanions(root: string): string[] {
  const found: string[] = [];
  const walk = (dir: string, depth: number) => {
    if (depth > 6) return;
    let names: string[];
    try { names = readdirSync(dir); } catch { return; }
    for (const name of names) {
      if (name.startsWith(".") || IGNORE.has(name)) continue;
      const abs = join(dir, name);
      let st; try { st = statSync(abs); } catch { continue; }
      if (!st.isDirectory()) continue;
      if (name === "companion" && existsSync(join(abs, "companion.config.json"))) found.push(abs);
      else walk(abs, depth + 1);
    }
  };
  walk(root, 0);
  return found;
}

const companions = findCompanions(CWD);
const seen = new Set<string>();             // task ids already pushed this run

const server = new Server(
  { name: "companion-board", version: "0.1.0" },
  {
    capabilities: {
      experimental: { "claude/channel": {} },   // <- marks this as a channel
      tools: {},                                 // companion_note (optional write-back)
    },
    instructions:
      "Companion Board planning UI. Browser submits arrive as <channel source=\"companion\"> events with a task id, type and target doc. " +
      "Claim the task by editing the companion's tasks.json (queued->claimed->working->done) and mirror status+result into board-state.json " +
      "(or run `bun run build-state.ts`); the browser updates live over SSE. Follow companion/PROTOCOL.md. Use companion_note only to post an activity line.",
  },
);

server.setRequestHandler(ListToolsRequestSchema, async () => ({
  tools: [
    {
      name: "companion_note",
      description: "Post a short activity line to a companion board's feed (optional; write-back normally goes via board-state.json).",
      inputSchema: {
        type: "object",
        properties: {
          companion: { type: "string", description: "Path to the companion dir (as given in the channel event)." },
          icon: { type: "string", description: "An emoji for the activity row, e.g. 🔧 📖 ✅" },
          text: { type: "string", description: "The activity line text." },
        },
        required: ["companion", "text"],
      },
    },
  ],
}));

server.setRequestHandler(CallToolRequestSchema, async (req) => {
  if (req.params.name === "companion_note") {
    const { companion, icon, text } = (req.params.arguments ?? {}) as any;
    const stateFile = join(companion, "board-state.json");
    try {
      const state = JSON.parse(readFileSync(stateFile, "utf8"));
      state.activity = state.activity ?? [];
      state.activity.push({ ts: new Date().toISOString(), kind: "note", icon: icon ?? "📝", text });
      // atomic write (rename), never Bun.write(dest, Bun.file(tmp)) which copies
      const tmp = stateFile + ".tmp";
      await Bun.write(tmp, JSON.stringify(state, null, 2));
      await (await import("node:fs/promises")).rename(tmp, stateFile);
      return { content: [{ type: "text", text: "noted" }] };
    } catch (e) {
      return { content: [{ type: "text", text: `could not note: ${(e as Error).message}` }], isError: true };
    }
  }
  throw new Error(`unknown tool: ${req.params.name}`);
});

// --- push newly-queued tasks into the session ---
function readTasks(companion: string): any[] {
  try { return JSON.parse(readFileSync(join(companion, "tasks.json"), "utf8")); } catch { return []; }
}
async function pushNew(companion: string) {
  for (const t of readTasks(companion)) {
    if (!t?.id || t.status !== "queued" || seen.has(t.id)) continue;
    seen.add(t.id);
    await server.notification({
      method: "notifications/claude/channel",
      params: {
        content:
          `New companion task [${t.type}]${t.target ? ` on ${t.target}` : ""}: ${t.body}\n` +
          `Claim it in ${relative(CWD, companion)}/tasks.json and work it per PROTOCOL.md.`,
        meta: {
          companion: relative(CWD, companion) || ".",
          task_id: String(t.id),
          task_type: String(t.type),
          target: t.target ?? "",
        },
      },
    });
  }
}

const transport = new StdioServerTransport();
await server.connect(transport);

// watch each companion's directory (robust to atomic rename of tasks.json) and push on change
for (const c of companions) {
  // push anything already queued at launch (covers submits made while no session was open)
  pushNew(c).catch(() => {});
  try {
    watch(c, (_e: string, filename: string | null) => { if (filename === "tasks.json") pushNew(c).catch(() => {}); });
  } catch {}
}
