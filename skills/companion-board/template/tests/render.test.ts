import { test, expect } from "bun:test";
import { kindOf, kindLabel, extractSummary, renderMarkdown, TEXTUAL } from "../render.ts";

test("kindOf classifies by extension across every kind", () => {
  expect(kindOf("a.md")).toBe("markdown");
  expect(kindOf("notes.txt")).toBe("text");
  expect(kindOf("server.ts")).toBe("code");
  expect(kindOf("data.csv")).toBe("csv");
  expect(kindOf("sheet.xlsx")).toBe("sheet");
  expect(kindOf("doc.pdf")).toBe("pdf");
  expect(kindOf("logo.svg")).toBe("image");
  expect(kindOf("photo.JPG")).toBe("image");           // case-insensitive
  expect(kindOf("archive.zip")).toBe("binary");        // unknown → binary
});

test("extractSummary prefers a leading blockquote, then the first paragraph", () => {
  expect(extractSummary("# Heading\n\n> The TL;DR lead.\n\nBody.")).toBe("The TL;DR lead.");
  expect(extractSummary("# Heading\n\nFirst real paragraph.\n")).toBe("First real paragraph.");
});

test("extractSummary clamps very long text", () => {
  const long = "x".repeat(500);
  expect(extractSummary(long).length).toBeLessThanOrEqual(201);
  expect(extractSummary(long).endsWith("…")).toBe(true);
});

test("kindLabel is human-readable per kind", () => {
  expect(kindLabel("pdf", "pdf")).toBe("PDF document");
  expect(kindLabel("image", "png")).toBe("Image");
  expect(kindLabel("code", "ts")).toBe("TS source");
});

test("renderMarkdown produces HTML", () => {
  const html = renderMarkdown("# Hi\n\nsome **bold**");
  expect(html).toContain("<h1>");
  expect(html).toContain("<strong>");
});

test("TEXTUAL covers readable kinds only", () => {
  expect(TEXTUAL.has("markdown")).toBe(true);
  expect(TEXTUAL.has("csv")).toBe(true);
  expect(TEXTUAL.has("image")).toBe(false);
  expect(TEXTUAL.has("pdf")).toBe(false);
});
