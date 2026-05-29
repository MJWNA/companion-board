#!/usr/bin/env bun
/**
 * Companion Board — scaffold engine (repo-agnostic).
 *
 *   bun scaffold.ts probe [docsRoot]            → print a proposed companion.config.json (no writes)
 *   bun scaffold.ts apply <docsRoot> <cfgPath>  → copy template into <docsRoot>/companion/, write config, install, build state
 *
 * "Discover once, persist recipe": probe proposes a config; the user/session confirms or edits it;
 * apply writes it and never re-guesses. Heuristics are best-effort — confirmation is expected.
 */
import { readdirSync, statSync, existsSync } from "node:fs";
import { join, basename, extname, relative } from "node:path";
import { cp, mkdir, writeFile } from "node:fs/promises";

const SKILL_DIR = join(import.meta.dir, "..");
const TEMPLATE = join(SKILL_DIR, "template");
const IGNORE_DIRS = new Set(["node_modules", ".git", "companion", ".next", "dist", "build", ".turbo", "coverage"]);

function walkMarkdown(root: string): string[] {
  const out: string[] = [];
  const walk = (dir: string) => {
    for (const name of readdirSync(dir)) {
      if (name.startsWith(".") && name !== ".") continue;
      const abs = join(dir, name);
      const st = statSync(abs);
      if (st.isDirectory()) { if (!IGNORE_DIRS.has(name)) walk(abs); }
      else if (extname(name).toLowerCase() === ".md") out.push(abs);
    }
  };
  walk(root);
  return out;
}

function humanize(s: string): string {
  return s.replace(/[-_]+/g, " ").replace(/\b\w/g, (c) => c.toUpperCase()).trim();
}
function titleCase(s: string): string { return humanize(s); }

function firstH1(abs: string): string | null {
  try {
    const txt = require("node:fs").readFileSync(abs, "utf8") as string;
    const m = txt.split("\n").find((l: string) => /^#\s+/.test(l.trim()));
    return m ? m.replace(/^#\s+/, "").trim() : null;
  } catch { return null; }
}

function orderKey(file: string): [number, string] {
  const b = basename(file).toLowerCase();
  if (b === "readme.md") return [-1, b];                       // README first
  const num = b.match(/^(\d+)/);
  if (num) return [Number(num[1]), b];                         // numbered next, in order
  return [9999, b];                                            // everything else, alpha
}

function probe(docsRoot: string) {
  const absRoot = docsRoot;
  const files = walkMarkdown(absRoot).sort((a, b) => {
    const [na, sa] = orderKey(a), [nb, sb] = orderKey(b);
    return na !== nb ? na - nb : sa.localeCompare(sb);
  });

  const docs = files.map((abs) => {
    const rel = relative(absRoot, abs);
    const dir = rel.includes("/") ? rel.split("/")[0] : "";
    const category = dir ? titleCase(dir) : "Overview";
    const base = basename(abs, ".md");
    const slug = base.toLowerCase() === "readme" ? "readme" : base.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "");
    const title = base.toLowerCase() === "readme" ? "Overview & Index" : (firstH1(abs) || humanize(base));
    return { slug, title, category, file: rel };
  });

  // de-dupe slugs
  const seen = new Map<string, number>();
  for (const d of docs) {
    if (seen.has(d.slug)) { const n = (seen.get(d.slug) || 1) + 1; seen.set(d.slug, n); d.slug = `${d.slug}-${n}`; }
    else seen.set(d.slug, 1);
  }

  const categories = [...new Set(docs.map((d) => d.category))];

  // best-effort branding from package.json name (repo root assumed = docsRoot or its parent)
  let heading = "Planning Companion";
  for (const cand of [join(absRoot, "package.json"), join(absRoot, "..", "package.json")]) {
    if (existsSync(cand)) {
      try { const pkg = require(cand); if (pkg?.name) { heading = `${humanize(String(pkg.name).replace(/^@[^/]+\//, ""))} · Planning`; break; } } catch {}
    }
  }

  const config = {
    title: heading,
    branding: { eyebrow: "Project · Planning Board", heading },
    docsRootRel: "..",
    categories,
    docs,
    decisions: [],
    open_questions: [],
    diagram: { edges: [] },
    theme: defaultTheme(),
  };
  return config;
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

async function apply(docsRoot: string, cfgPath: string) {
  const companion = join(docsRoot, "companion");
  await mkdir(companion, { recursive: true });
  // copy template files (cp filter skips runtime state + node_modules)
  const skip = new Set(["node_modules", "board-state.json", "tasks.json", ".companion-port"]);
  await cp(TEMPLATE, companion, {
    recursive: true,
    filter: (src) => !skip.has(basename(src)),
  });
  // write the confirmed config
  const cfg = await Bun.file(cfgPath).json();
  await writeFile(join(companion, "companion.config.json"), JSON.stringify(cfg, null, 2) + "\n");
  console.log(`✓ scaffolded ${relative(process.cwd(), companion)}`);
  console.log(`Next: cd ${relative(process.cwd(), companion)} && bun install && bun run build-state.ts && bun run server.ts`);
}

const [, , cmd, a, b] = process.argv;
if (cmd === "probe") {
  const root = a ? join(process.cwd(), a) : (existsSync(join(process.cwd(), "docs")) ? join(process.cwd(), "docs") : process.cwd());
  console.log(JSON.stringify(probe(root), null, 2));
} else if (cmd === "apply") {
  if (!a || !b) { console.error("usage: scaffold.ts apply <docsRoot> <configPath>"); process.exit(1); }
  await apply(join(process.cwd(), a), b);
} else {
  console.error("usage: scaffold.ts probe [docsRoot]  |  scaffold.ts apply <docsRoot> <configPath>");
  process.exit(1);
}
