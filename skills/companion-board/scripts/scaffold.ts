#!/usr/bin/env bun
/**
 * Companion Board — scaffold engine (repo-agnostic, any file type).
 *
 *   bun scaffold.ts probe [root] [--code] [--max=N]   → print a proposed companion.config.json (no writes)
 *   bun scaffold.ts apply <root> <cfgPath>            → copy template into <root>/companion/, write config, build
 *
 * A project companion, not a doc viewer: it renders whatever a project is made of — markdown,
 * text, code, CSV, spreadsheets, PDFs, images. Probe proposes a config; the user/session confirms
 * or edits it; apply writes it and never re-guesses ("discover once, persist recipe").
 *
 * By default probe collects PLANNING artifacts (docs/text/csv/sheets/pdf/images) but NOT every
 * source file — a planning board flooded with thousands of code files is useless. Pass --code to
 * include source files too, or add specific files by hand at confirm time (the renderer handles
 * every kind regardless).
 */
import { readdirSync, statSync, existsSync } from "node:fs";
import { join, basename, extname, relative } from "node:path";
import { cp, mkdir, writeFile } from "node:fs/promises";
import { kindOf, type Kind } from "../template/render.ts";

const SKILL_DIR = join(import.meta.dir, "..");
const TEMPLATE = join(SKILL_DIR, "template");
const IGNORE_DIRS = new Set(["node_modules", ".git", "companion", ".next", "dist", "build", ".turbo", "coverage", ".cache", "vendor", "__pycache__", ".venv", "target"]);

const PLANNING_KINDS = new Set<Kind>(["markdown", "text", "csv", "sheet", "pdf", "image"]);

function walkFiles(root: string, includeCode: boolean): string[] {
  const out: string[] = [];
  const walk = (dir: string) => {
    let names: string[]; try { names = readdirSync(dir); } catch { return; }
    for (const name of names) {
      if (name.startsWith(".") && name !== ".") continue;
      const abs = join(dir, name);
      let st; try { st = statSync(abs); } catch { continue; }
      if (st.isDirectory()) { if (!IGNORE_DIRS.has(name)) walk(abs); continue; }
      const kind = kindOf(name);
      if (kind === "binary") continue;                         // skip unknown binaries by default
      if (!includeCode && kind === "code") continue;           // code only with --code
      out.push(abs);
    }
  };
  walk(root);
  return out;
}

function humanize(s: string): string {
  return s.replace(/\.[^.]+$/, "").replace(/[-_]+/g, " ").replace(/\b\w/g, (c) => c.toUpperCase()).trim();
}

function firstH1(abs: string): string | null {
  try {
    const txt = require("node:fs").readFileSync(abs, "utf8") as string;
    const m = txt.split("\n").find((l: string) => /^#\s+/.test(l.trim()));
    return m ? m.replace(/^#\s+/, "").trim() : null;
  } catch { return null; }
}

function orderKey(file: string): [number, string] {
  const b = basename(file).toLowerCase();
  if (b === "readme.md" || b === "readme.txt") return [-1, b];
  const num = b.match(/^(\d+)/);
  if (num) return [Number(num[1]), b];
  return [9999, b];
}

function probe(root: string, includeCode: boolean, max: number) {
  let files = walkFiles(root, includeCode).sort((a, b) => {
    const [na, sa] = orderKey(a), [nb, sb] = orderKey(b);
    return na !== nb ? na - nb : sa.localeCompare(sb);
  });

  let dropped = 0;
  if (files.length > max) { dropped = files.length - max; files = files.slice(0, max); }

  const items = files.map((abs) => {
    const rel = relative(root, abs);
    const dir = rel.includes("/") ? rel.split("/")[0] : "";
    const category = dir ? humanize(dir) : "Overview";
    const base = basename(abs, extname(abs));
    const kind: Kind = kindOf(abs);
    const slug = base.toLowerCase() === "readme" ? "readme" : rel.toLowerCase().replace(/\.[^.]+$/, "").replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "");
    const title = base.toLowerCase() === "readme" ? "Overview & Index" : ((kind === "markdown" && firstH1(abs)) || humanize(base));
    return { slug, title, category, file: rel, kind };
  });

  // de-dupe slugs
  const seen = new Map<string, number>();
  for (const d of items) {
    if (seen.has(d.slug)) { const n = (seen.get(d.slug) || 1) + 1; seen.set(d.slug, n); d.slug = `${d.slug}-${n}`; }
    else seen.set(d.slug, 1);
  }

  const categories = [...new Set(items.map((d) => d.category))];

  let heading = "Project Companion";
  for (const cand of [join(root, "package.json"), join(root, "..", "package.json")]) {
    if (existsSync(cand)) {
      try { const pkg = require(cand); if (pkg?.name) { heading = `${humanize(String(pkg.name).replace(/^@[^/]+\//, ""))} · Planning`; break; } } catch {}
    }
  }

  if (dropped) console.error(`⚠️  ${dropped} more file(s) found beyond --max=${max} and were NOT included. Narrow the root or raise --max, then re-probe.`);

  return {
    title: heading,
    branding: { eyebrow: "Project · Planning Board", heading },
    rootRel: "..",
    categories,
    items,
    decisions: [],
    open_questions: [],
    diagram: { edges: [] },
    theme: defaultTheme(),
  };
}

function defaultTheme() {
  return {
    fonts: {
      display: "Fraunces", body: "Hanken Grotesk", mono: "Spline Sans Mono",
      googleFontsHref: "https://fonts.googleapis.com/css2?family=Fraunces:opsz,wght@9..144,400;9..144,500;9..144,600&family=Hanken+Grotesk:wght@400;500;600;700&family=Spline+Sans+Mono:wght@400;500;600&display=swap",
    },
    tokens: { "--navy": "#2D3E50", "--gold": "#D4A84B", "--charcoal": "#1A1A1A", "--paper": "#F4F1EA", "--paper-2": "#FBFAF6", "--ink": "#243140" },
    sharpEdges: true,
  };
}

async function apply(root: string, cfgPath: string) {
  const companion = join(root, "companion");
  await mkdir(companion, { recursive: true });
  const skip = new Set(["node_modules", "board-state.json", "tasks.json", ".companion-port"]);
  await cp(TEMPLATE, companion, { recursive: true, filter: (src) => !skip.has(basename(src)) });
  const cfg = await Bun.file(cfgPath).json();
  await writeFile(join(companion, "companion.config.json"), JSON.stringify(cfg, null, 2) + "\n");
  console.log(`✓ scaffolded ${relative(process.cwd(), companion)} · ${(cfg.items ?? cfg.docs ?? []).length} items`);
  console.log(`Next: cd ${relative(process.cwd(), companion)} && bun install && bun run build-state.ts && bun run server.ts`);
}

const argv = process.argv.slice(2);
const cmd = argv[0];
const flags = argv.filter((a) => a.startsWith("--"));
const pos = argv.slice(1).filter((a) => !a.startsWith("--"));
const includeCode = flags.includes("--code");
const maxFlag = flags.find((f) => f.startsWith("--max="));
const max = maxFlag ? Number(maxFlag.split("=")[1]) : 200;

if (cmd === "probe") {
  const root = pos[0] ? join(process.cwd(), pos[0]) : (existsSync(join(process.cwd(), "docs")) ? join(process.cwd(), "docs") : process.cwd());
  console.log(JSON.stringify(probe(root, includeCode, max), null, 2));
} else if (cmd === "apply") {
  if (!pos[0] || !pos[1]) { console.error("usage: scaffold.ts apply <root> <configPath>"); process.exit(1); }
  await apply(join(process.cwd(), pos[0]), pos[1]);
} else {
  console.error("usage: scaffold.ts probe [root] [--code] [--max=N]  |  scaffold.ts apply <root> <configPath>");
  process.exit(1);
}
