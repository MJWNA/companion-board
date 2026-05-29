import { extractSummary, kindOf, kindLabel, TEXTUAL, type Kind } from "./render.ts";
import { join } from "node:path";
import { rename } from "node:fs/promises";

function fmtBytes(n: number): string {
  if (!n || n < 1024) return `${n || 0} B`;
  if (n < 1024 * 1024) return `${(n / 1024).toFixed(0)} KB`;
  return `${(n / (1024 * 1024)).toFixed(1)} MB`;
}

export async function buildState(config: any, root: string, prior: any | null, queuedTasks: any[] = []) {
  const items = await Promise.all(
    (config.items ?? config.docs ?? []).map(async (d: any) => {
      const kind: Kind = d.kind ?? kindOf(d.file);
      const ext = (d.file.split(".").pop() ?? "").toLowerCase();
      const f = Bun.file(join(root, d.file));
      let summary = "";
      if (TEXTUAL.has(kind)) {
        try { summary = kind === "markdown" || kind === "text" ? extractSummary(await f.text()) : kindLabel(kind, ext); }
        catch { summary = "(could not read file)"; }
      } else {
        let size = 0; try { size = f.size; } catch {}
        summary = `${kindLabel(kind, ext)}${size ? ` · ${fmtBytes(size)}` : ""}`;
      }
      return { slug: d.slug, title: d.title, category: d.category, file: d.file, kind, summary };
    }),
  );
  const priorTasks = prior?.tasks ?? [];
  const seen = new Set(priorTasks.map((t: any) => t.id));
  const tasks = [...priorTasks, ...queuedTasks.filter((t) => !seen.has(t.id))];
  return {
    updated_at: new Date().toISOString(),
    session_active: prior?.session_active ?? false,
    title: config.title,
    branding: config.branding ?? { eyebrow: "", heading: config.title },
    theme: config.theme ?? null,
    categories: config.categories,
    items,
    decisions: config.decisions ?? [],
    open_questions: prior?.open_questions ?? config.open_questions ?? [],
    diagram_edges: config.diagram?.edges ?? [],
    tasks,
    activity: prior?.activity ?? [],
  };
}

// CLI entry: `bun run build-state.ts` — reads config + prior state, writes board-state.json atomically.
if (import.meta.main) {
  const DIR = import.meta.dir;
  const config = await Bun.file(`${DIR}/companion.config.json`).json();
  const root = join(DIR, config.rootRel ?? config.docsRootRel ?? "..");   // companion/ -> project root (configurable)
  const priorFile = Bun.file(`${DIR}/board-state.json`);
  const prior = (await priorFile.exists()) ? await priorFile.json().catch(() => null) : null;
  const tasksFile = Bun.file(`${DIR}/tasks.json`);
  const queued = (await tasksFile.exists()) ? await tasksFile.json().catch(() => []) : [];
  const state = await buildState(config, root, prior, queued);
  await Bun.write(`${DIR}/board-state.json.tmp`, JSON.stringify(state, null, 2));
  await rename(`${DIR}/board-state.json.tmp`, `${DIR}/board-state.json`); // atomic rename (Bun.write copies, not renames)
  console.log(`board-state.json built · ${state.items.length} items · ${state.decisions.length} decisions`);
}
