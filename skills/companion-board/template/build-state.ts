import { extractSummary } from "./render.ts";
import { join } from "node:path";
import { rename } from "node:fs/promises";

type ReadDoc = (absFile: string) => Promise<string>;

export async function buildState(config: any, readDoc: ReadDoc, prior: any | null, queuedTasks: any[] = []) {
  const docs = await Promise.all(
    config.docs.map(async (d: any) => {
      let summary = "";
      try { summary = extractSummary(await readDoc(d.file)); } catch { summary = "(could not read doc)"; }
      return { slug: d.slug, title: d.title, category: d.category, file: d.file, summary };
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
    docs,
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
  const root = join(DIR, config.docsRootRel ?? "..");        // companion/ -> docs root (configurable)
  const readDoc: ReadDoc = (f) => Bun.file(join(root, f)).text();
  const priorFile = Bun.file(`${DIR}/board-state.json`);
  const prior = (await priorFile.exists()) ? await priorFile.json().catch(() => null) : null;
  const tasksFile = Bun.file(`${DIR}/tasks.json`);
  const queued = (await tasksFile.exists()) ? await tasksFile.json().catch(() => []) : [];
  const state = await buildState(config, readDoc, prior, queued);
  await Bun.write(`${DIR}/board-state.json.tmp`, JSON.stringify(state, null, 2));
  await rename(`${DIR}/board-state.json.tmp`, `${DIR}/board-state.json`); // atomic rename (Bun.write copies, not renames)
  console.log(`board-state.json built · ${state.docs.length} docs · ${state.decisions.length} decisions`);
}
