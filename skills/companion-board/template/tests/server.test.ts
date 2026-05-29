import { test, expect, beforeAll, afterAll } from "bun:test";
import { mkdtempSync, mkdirSync, writeFileSync, cpSync } from "node:fs";
import { join } from "node:path";
import { tmpdir } from "node:os";

// Spin the server up in an isolated temp project so the test never touches real board state.
const COMPANION_SRC = join(import.meta.dir, "..");       // the real companion/ (where server.ts lives)
const PORT = "4393";
let proc: any;
let cdir: string;

beforeAll(async () => {
  const root = mkdtempSync(join(tmpdir(), "cb-srv-"));
  writeFileSync(join(root, "README.md"), "# Server Test\n\n> hermetic fixture\n");
  cdir = join(root, "companion");
  mkdirSync(cdir);
  for (const f of ["server.ts", "render.ts", "build-state.ts"]) cpSync(join(COMPANION_SRC, f), join(cdir, f));
  writeFileSync(join(cdir, "companion.config.json"), JSON.stringify({
    title: "Srv Test", branding: { eyebrow: "e", heading: "h" }, rootRel: "..", categories: ["Overview"],
    items: [{ slug: "readme", title: "R", category: "Overview", file: "README.md", kind: "markdown" }],
    decisions: [], open_questions: [], diagram: { edges: [] }, theme: { tokens: {}, sharpEdges: true },
  }));
  Bun.spawnSync(["bun", "run", "build-state.ts"], { cwd: cdir });   // build state before serving, as in real use
  proc = Bun.spawn(["bun", "run", "server.ts"], { cwd: cdir, env: { ...process.env, PORT }, stdout: "ignore", stderr: "ignore" });
  for (let i = 0; i < 25; i++) {
    try { if ((await fetch(`http://localhost:${PORT}/state`)).ok) return; } catch {}
    await Bun.sleep(150);
  }
});
afterAll(() => proc?.kill());

test("GET /config returns title + branding + theme", async () => {
  const c = await (await fetch(`http://localhost:${PORT}/config`)).json();
  expect(c.title).toBe("Srv Test");
  expect(c.branding.heading).toBe("h");
});

test("GET /state returns an items array carrying kinds", async () => {
  const s = await (await fetch(`http://localhost:${PORT}/state`)).json();
  expect(Array.isArray(s.items)).toBe(true);
  expect(s.items[0].kind).toBe("markdown");
});

test("GET /render renders markdown to HTML", async () => {
  const html = await (await fetch(`http://localhost:${PORT}/render/readme`)).text();
  expect(html).toContain("<h1>");
});

test("GET /raw serves the source bytes with a content-type", async () => {
  const r = await fetch(`http://localhost:${PORT}/raw/readme`);
  expect(r.ok).toBe(true);
  expect(r.headers.get("content-type")).toContain("markdown");
});

test("POST /task appends to the queue (server stays a dumb mirror)", async () => {
  const r = await fetch(`http://localhost:${PORT}/task`, {
    method: "POST", headers: { "content-type": "application/json" },
    body: JSON.stringify({ id: "t-srv-1", type: "note", body: "hello" }),
  });
  expect((await r.json()).ok).toBe(true);
  const tasks = await Bun.file(join(cdir, "tasks.json")).json();
  expect(tasks.some((t: any) => t.id === "t-srv-1" && t.status === "queued")).toBe(true);
});

test("POST /task rejects malformed payloads", async () => {
  const r = await fetch(`http://localhost:${PORT}/task`, { method: "POST", headers: { "content-type": "application/json" }, body: "{}" });
  expect((await r.json()).ok).toBe(false);
});

test("unknown routes 404", async () => {
  expect((await fetch(`http://localhost:${PORT}/nope`)).status).toBe(404);
});
