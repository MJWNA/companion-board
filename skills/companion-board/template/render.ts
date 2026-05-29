// Pure rendering helpers. No I/O. Used by build-state.ts and server.ts.

export function renderMarkdown(md: string): string {
  // Bun ships a native GFM parser; Bun.markdown.html() returns an HTML string.
  return (Bun as unknown as { markdown: { html(s: string): string } }).markdown.html(md);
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
