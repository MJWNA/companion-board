#!/usr/bin/env bun
/**
 * Companion Board — SessionStart hook.
 *
 * Finds every scaffolded companion under cwd, ensures its Bun server is running (idempotent —
 * reuses a live one via .companion-port), rebuilds board-state.json, counts queued tasks, and
 * reports it all back as additionalContext so the session knows to drain the queue.
 *
 * Written in Bun (not bash) so it has no `jq` dependency and can spawn the server portably.
 * Reads the SessionStart stdin JSON, emits the hookSpecificOutput JSON contract on stdout.
 */
import { readdirSync, statSync, existsSync } from "node:fs";
import { join, relative } from "node:path";
import { spawn } from "node:child_process";

const IGNORE = new Set(["node_modules", ".git", ".next", "dist", "build", ".turbo", "coverage"]);

function out(additionalContext?: string) {
  const payload: any = { hookSpecificOutput: { hookEventName: "SessionStart" } };
  if (additionalContext) payload.hookSpecificOutput.additionalContext = additionalContext;
  process.stdout.write(JSON.stringify(payload));
  process.exit(0);
}

// read stdin (best-effort; fall back to process.cwd())
let cwd = process.cwd();
try {
  const raw = await Bun.stdin.text();
  if (raw.trim()) { const j = JSON.parse(raw); if (j.cwd) cwd = j.cwd; }
} catch {}

function findCompanions(root: string): string[] {
  const found: string[] = [];
  const walk = (dir: string, depth: number) => {
    if (depth > 6) return;
    let names: string[]; try { names = readdirSync(dir); } catch { return; }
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

async function isAlive(port: string): Promise<boolean> {
  try {
    const r = await fetch(`http://localhost:${port}/state`, { signal: AbortSignal.timeout(500) });
    return r.ok;
  } catch { return false; }
}

function countQueued(dir: string): number {
  try { const t = require(join(dir, "tasks.json")); return Array.isArray(t) ? t.filter((x: any) => x?.status === "queued").length : 0; }
  catch { return 0; }
}

const companions = findCompanions(cwd);
if (!companions.length) out();   // nothing to do — stay silent

const lines: string[] = [];
let totalQueued = 0;

for (const dir of companions) {
  const rel = relative(cwd, dir) || "companion";
  // ensure deps
  if (!existsSync(join(dir, "node_modules"))) {
    try { spawn("bun", ["install"], { cwd: dir, stdio: "ignore" }).unref(); } catch {}
  }
  // rebuild state (best-effort, synchronous-ish)
  try { spawn("bun", ["run", "build-state.ts"], { cwd: dir, stdio: "ignore" }); } catch {}

  // ensure server up
  let port = "";
  try { port = (await Bun.file(join(dir, ".companion-port")).text()).trim(); } catch {}
  let alive = port ? await isAlive(port) : false;
  if (!alive) {
    try {
      const child = spawn("bun", ["run", "server.ts"], { cwd: dir, stdio: "ignore", detached: true });
      child.unref();
      // poll for the port the server writes once it has bound (Bun cold-start can take ~1-2s)
      for (let i = 0; i < 12 && !alive; i++) {
        await Bun.sleep(300);
        try { port = (await Bun.file(join(dir, ".companion-port")).text()).trim(); } catch {}
        if (port) alive = await isAlive(port);
      }
    } catch {}
  }
  const q = countQueued(dir);
  totalQueued += q;
  const url = port ? `http://localhost:${port}` : "(not started)";
  lines.push(`• ${rel} → ${url}${q ? `  · ${q} task(s) queued` : ""}`);
}

let ctx = `📋 Companion Board: ${companions.length} board(s) detected.\n${lines.join("\n")}`;
if (totalQueued) ctx += `\n\n⚠️ ${totalQueued} queued task(s) waiting — drain them oldest-first per companion/PROTOCOL.md (claim → work → write status+result into board-state.json).`;
ctx += `\nLive submits also arrive via the Companion channel if attached (claude --channels plugin:companion-board).`;
out(ctx);
