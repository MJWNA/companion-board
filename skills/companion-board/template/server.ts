#!/usr/bin/env bun
/**
 * Companion Board — dumb mirror server.
 * Serves the UI, mirrors board-state.json over SSE, appends browser submits to tasks.json.
 * It NEVER reasons and NEVER calls an external API. The Claude session is the brain.
 */
import { watch } from "node:fs";
import { join } from "node:path";
import { rename } from "node:fs/promises";
import { renderMarkdown } from "./render.ts";

const DIR = import.meta.dir;
const config = await Bun.file(`${DIR}/companion.config.json`).json();
const ROOT = join(DIR, config.rootRel ?? config.docsRootRel ?? "..");   // project root (configurable)
const STATE = `${DIR}/board-state.json`;
const TASKS = `${DIR}/tasks.json`;
const PORT = Number(process.env.PORT ?? config.port ?? 4318);

const ITEMS = config.items ?? config.docs ?? [];
const itemBySlug = new Map<string, any>(ITEMS.map((d: any) => [d.slug, d]));

async function stateText(): Promise<string> {
  const f = Bun.file(STATE);
  if (!(await f.exists()))
    return JSON.stringify({ items: [], decisions: [], open_questions: [], tasks: [], activity: [], session_active: false, title: config.title, branding: config.branding, theme: config.theme, categories: config.categories, diagram_edges: config.diagram?.edges ?? [] });
  try { return JSON.stringify(JSON.parse(await f.text())); }
  catch { return JSON.stringify({ items: [], decisions: [], tasks: [], activity: [], error: "state not valid JSON yet" }); }
}

const STATIC: Record<string, string> = { "/": "index.html", "/app.js": "app.js", "/styles.css": "styles.css" };

const enc = new TextEncoder();
const clients = new Set<ReadableStreamDefaultController>();
let eventId = 0;

function broadcast(payload: string) {
  const frame = `id: ${++eventId}\ndata: ${payload}\n\n`;
  for (const c of clients) { try { c.enqueue(enc.encode(frame)); } catch { clients.delete(c); } }
}

// Watch the directory (robust to atomic rename) and rebroadcast when board-state.json changes.
watch(DIR, async (_e, filename) => { if (filename === "board-state.json") broadcast(await stateText()); });

// Keepalive so localhost proxies/idle don't drop the stream.
setInterval(() => { for (const c of clients) { try { c.enqueue(enc.encode(`: ping\n\n`)); } catch { clients.delete(c); } } }, 15000);

// Try the configured port; if it's taken (e.g. another repo's companion already uses it),
// fall back to an OS-assigned free port so multiple companions coexist. The real bound
// port is written to .companion-port and printed, so the browser always knows where to go.
function listen(port: number) {
  return Bun.serve({
  port,
  idleTimeout: 0,
  async fetch(req) {
    const { pathname } = new URL(req.url);

    if (STATIC[pathname]) return new Response(Bun.file(`${DIR}/${STATIC[pathname]}`));

    if (pathname === "/config")
      return Response.json({ title: config.title, branding: config.branding, theme: config.theme });

    if (pathname === "/state") return new Response(await stateText(), { headers: { "content-type": "application/json" } });

    // Server-rendered markdown (the only kind we render server-side). Code/CSV/sheets are
    // rendered client-side from /raw; images & PDFs the browser renders natively from /raw.
    if (pathname.startsWith("/render/")) {
      const slug = decodeURIComponent(pathname.slice(8));
      const d = itemBySlug.get(slug);
      if (!d) return new Response("not found", { status: 404 });
      const md = await Bun.file(join(ROOT, d.file)).text().catch(() => null);
      if (md == null) return new Response("file missing", { status: 404 });
      return new Response(renderMarkdown(md), { headers: { "content-type": "text/html; charset=utf-8" } });
    }

    // Raw bytes for any artifact — Bun sets content-type by extension, so the browser
    // renders images/PDFs natively and the client can fetch text/CSV/xlsx to render itself.
    if (pathname.startsWith("/raw/")) {
      const slug = decodeURIComponent(pathname.slice(5));
      const d = itemBySlug.get(slug);
      if (!d) return new Response("not found", { status: 404 });
      const file = Bun.file(join(ROOT, d.file));
      if (!(await file.exists())) return new Response("file missing", { status: 404 });
      return new Response(file);
    }

    if (pathname === "/events") {
      let self: ReadableStreamDefaultController;
      const stream = new ReadableStream({
        async start(c) { self = c; clients.add(c); c.enqueue(enc.encode(`id: ${++eventId}\ndata: ${await stateText()}\n\n`)); },
        cancel() { clients.delete(self); },
      });
      return new Response(stream, { headers: { "content-type": "text/event-stream", "cache-control": "no-cache", connection: "keep-alive" } });
    }

    if (pathname === "/task" && req.method === "POST") {
      let task: any;
      try { task = JSON.parse(await req.text()); } catch { return Response.json({ ok: false, error: "invalid JSON" }, { status: 400 }); }
      if (!task?.id || !task?.type) return Response.json({ ok: false, error: "id and type required" }, { status: 400 });
      const f = Bun.file(TASKS);
      const list = (await f.exists()) ? await f.json().catch(() => []) : [];
      list.push({ status: "queued", result: null, target: null, ...task });
      await Bun.write(`${TASKS}.tmp`, JSON.stringify(list, null, 2));
      await rename(`${TASKS}.tmp`, TASKS);                   // atomic rename (Bun.write copies; rename is the atomic step)
      return Response.json({ ok: true });
    }

    return new Response("not found", { status: 404 });
  },
  });
}

let server: ReturnType<typeof listen>;
try { server = listen(PORT); }
catch (e: any) {
  if (String(e?.code ?? e).includes("EADDRINUSE") || String(e).includes("in use")) {
    console.error(`port ${PORT} in use — falling back to a free port`);
    server = listen(0);                                 // 0 = OS picks a free port
  } else throw e;
}

await Bun.write(`${DIR}/.companion-port`, String(server.port));
console.log(`Companion Board → ${server.url}`);
