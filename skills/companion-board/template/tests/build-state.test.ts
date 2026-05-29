import { test, expect } from "bun:test";
import { buildState } from "../build-state.ts";
import { join } from "node:path";
import { mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";

function fixture() {
  const root = mkdtempSync(join(tmpdir(), "cb-bs-"));
  writeFileSync(join(root, "README.md"), "# Title\n\n> Lead summary line.\n");
  writeFileSync(join(root, "data.csv"), "a,b\n1,2\n");
  writeFileSync(join(root, "logo.svg"), "<svg/>");
  return root;
}

test("buildState classifies items by kind and summarises textual vs binary", async () => {
  const root = fixture();
  const config = {
    title: "T", categories: ["Overview"],
    items: [
      { slug: "readme", title: "R", category: "Overview", file: "README.md" },
      { slug: "data", title: "D", category: "Overview", file: "data.csv" },
      { slug: "logo", title: "L", category: "Overview", file: "logo.svg" },
    ],
    decisions: [{ id: "D1", label: "x", status: "decided", note: "" }],
    open_questions: [], diagram: { edges: [["D1", "D1"]] },
  };
  const state = await buildState(config, root, null, []);
  expect(state.items.length).toBe(3);
  expect(state.items[0].kind).toBe("markdown");
  expect(state.items[0].summary).toBe("Lead summary line.");
  expect(state.items[1].kind).toBe("csv");
  expect(state.items[2].kind).toBe("image");
  expect(state.items[2].summary).toContain("Image");          // binary → kind label, not file read
  expect(state.decisions.length).toBe(1);
  expect(state.diagram_edges.length).toBe(1);
});

test("buildState merges queued tasks and preserves prior session state", async () => {
  const root = fixture();
  const config = { title: "T", categories: [], items: [], decisions: [], open_questions: [], diagram: { edges: [] } };
  const prior = {
    tasks: [{ id: "t1", status: "done" }],
    activity: [{ ts: "x", text: "y" }],
    open_questions: [{ id: "Q1", label: "kept", answer: null }],
    session_active: true,
  };
  const state = await buildState(config, root, prior, [{ id: "t2", status: "queued" }, { id: "t1", status: "queued" }]);
  expect(state.tasks.map((t: any) => t.id).sort()).toEqual(["t1", "t2"]);   // t1 not duplicated
  expect(state.activity.length).toBe(1);
  expect(state.open_questions.length).toBe(1);
  expect(state.session_active).toBe(true);
});

test("buildState tolerates a missing file without throwing", async () => {
  const root = fixture();
  const config = { title: "T", categories: ["Overview"], items: [{ slug: "gone", title: "G", category: "Overview", file: "nope.md" }], decisions: [], open_questions: [], diagram: { edges: [] } };
  const state = await buildState(config, root, null, []);
  expect(state.items[0].summary).toContain("could not read");
});
