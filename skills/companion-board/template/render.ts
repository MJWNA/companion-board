// Pure rendering + classification helpers. No I/O. Used by build-state.ts, server.ts, scaffold.ts.

export function renderMarkdown(md: string): string {
  // Bun ships a native GFM parser; Bun.markdown.html() returns an HTML string.
  return (Bun as unknown as { markdown: { html(s: string): string } }).markdown.html(md);
}

// --- artifact kind classification (any file type — this is a project companion, not a doc viewer) ---
export type Kind = "markdown" | "text" | "code" | "csv" | "sheet" | "pdf" | "image" | "binary";

const KIND_BY_EXT: Record<string, Kind> = {
  md: "markdown", markdown: "markdown", mdx: "markdown",
  txt: "text", rst: "text", log: "text", text: "text",
  csv: "csv", tsv: "csv",
  xlsx: "sheet", xls: "sheet", ods: "sheet",
  pdf: "pdf",
  png: "image", jpg: "image", jpeg: "image", gif: "image", svg: "image", webp: "image", avif: "image", bmp: "image",
  // code / config / data-as-code
  ts: "code", tsx: "code", js: "code", jsx: "code", mjs: "code", cjs: "code",
  py: "code", go: "code", rs: "code", rb: "code", java: "code", kt: "code", swift: "code",
  c: "code", h: "code", cpp: "code", cc: "code", hpp: "code", cs: "code", php: "code",
  sh: "code", bash: "code", zsh: "code", sql: "code", graphql: "code",
  json: "code", jsonc: "code", yaml: "code", yml: "code", toml: "code", ini: "code", env: "code",
  xml: "code", html: "code", htm: "code", css: "code", scss: "code", sass: "code", less: "code", vue: "code", svelte: "code",
};

export function kindOf(file: string): Kind {
  const ext = (file.split(".").pop() ?? "").toLowerCase();
  return KIND_BY_EXT[ext] ?? "binary";
}

// Kinds whose content is text we can read for a summary / render server-side.
export const TEXTUAL = new Set<Kind>(["markdown", "text", "code", "csv"]);

export function kindLabel(kind: Kind, ext: string): string {
  switch (kind) {
    case "sheet": return "Spreadsheet";
    case "pdf": return "PDF document";
    case "image": return "Image";
    case "code": return `${ext.toUpperCase()} source`;
    case "csv": return "CSV data";
    case "binary": return `${ext ? ext.toUpperCase() + " " : ""}file`;
    default: return "Document";
  }
}

const MAX = 200;

export function extractSummary(md: string): string {
  const lines = md.split("\n");

  // 1) leading blockquote (docs often use "> …" as a TL;DR lead)
  const quote = lines.find((l) => l.trim().startsWith(">"));
  if (quote) return clamp(quote.replace(/^\s*>\s?/, "").trim());

  // 2) first non-heading, non-blank, non-quote paragraph line
  const para = lines.find((l) => {
    const t = l.trim();
    return t.length > 0 && !t.startsWith("#") && !t.startsWith(">");
  });
  return clamp((para ?? "").trim());
}

function clamp(s: string): string {
  return s.length > MAX ? s.slice(0, MAX) + "…" : s;
}
