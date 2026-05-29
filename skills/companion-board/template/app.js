// Live wiring. Server is the source of truth; we morph the DOM from board-state.json (no full re-render).
let state = null;
const $ = (s, r = document) => r.querySelector(s);
const esc = (s) => (s ?? "").replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[c]));

// --- theme + branding bootstrap (from /config; runs once before SSE connect) ---
async function bootstrap() {
  try {
    const cfg = await (await fetch("/config")).json();
    applyTheme(cfg.theme);
    if (cfg.branding) {
      $("#eyebrow").textContent = cfg.branding.eyebrow ?? "";
      $("#heading").textContent = cfg.branding.heading ?? cfg.title ?? "Companion Board";
    }
    if (cfg.title) document.title = cfg.title;
  } catch {}
  connect();
}
function applyTheme(theme) {
  if (!theme) return;
  document.body.classList.toggle("sharp", theme.sharpEdges !== false);
  const f = theme.fonts || {};
  if (f.googleFontsHref) {
    const link = document.createElement("link"); link.rel = "stylesheet"; link.href = f.googleFontsHref;
    document.head.appendChild(link);
  }
  const decls = [];
  for (const [k, v] of Object.entries(theme.tokens || {})) decls.push(`${k}:${v}`);
  if (f.display) decls.push(`--display:"${f.display}",Georgia,serif`);
  if (f.body) decls.push(`--body:"${f.body}",system-ui,sans-serif`);
  if (f.mono) decls.push(`--mono:"${f.mono}",ui-monospace,Menlo,monospace`);
  if (decls.length) {
    const st = document.createElement("style"); st.id = "theme-tokens";
    st.textContent = `:root{${decls.join(";")}}`;
    document.head.appendChild(st);
  }
}

// --- tabs ---
$("#tabs").addEventListener("click", (e) => {
  const b = e.target.closest("button[data-tab]"); if (!b) return;
  document.querySelectorAll("#tabs button").forEach((x) => x.classList.toggle("active", x === b));
  document.querySelectorAll(".pane").forEach((p) => p.classList.toggle("active", p.id === b.dataset.tab));
});

// --- SSE with reconnect-snapshot ---
function connect() {
  const es = new EventSource("/events");
  es.onopen = () => setConn("live");
  es.onerror = () => { setConn("reconnecting"); /* EventSource auto-retries */ };
  es.onmessage = (ev) => { try { state = JSON.parse(ev.data); render(); } catch {} };
}
function setConn(s) { const el = $("#conn"); el.dataset.state = s; el.textContent = s === "live" ? "🟢 live" : s; }

// --- render: build HTML strings, then morph each pane ---
function render() {
  if (!state) return;
  morph("#overview", overviewHTML());
  ensureDiagram();
  morph("#docs", docsHTML());
  morph("#activity", activityHTML());
  if (!$("#research").innerHTML) morph("#research", `<div class="empty">Research results appear here.</div>`);
  setConn(state.session_active ? "live" : "queued");
}
function morph(sel, html) {
  const el = $(sel); const tmp = document.createElement("section"); tmp.innerHTML = html; tmp.id = el.id; tmp.className = el.className;
  window.Idiomorph.morph(el, tmp, { morphStyle: "outerHTML" });
}

function overviewHTML() {
  const decisions = state.decisions || [];
  const questions = state.open_questions || [];
  const hasDiagram = decisions.length && (state.diagram_edges || []).length;
  const dec = decisions.length
    ? decisions.map((d) => `<li class="chip is-${esc(d.status)}"><b>${esc(d.id)}</b> ${esc(d.label)} <span class="note">${esc(d.note)}</span></li>`).join("")
    : `<li class="empty" style="padding:0">No decisions logged yet.</li>`;
  const q = questions.length
    ? questions.map((x) => `<li><b>${esc(x.id)}</b> ${esc(x.label)}${x.answer ? ` → <em>${esc(x.answer)}</em>` : ""}</li>`).join("")
    : `<li class="empty" style="padding:0">No open questions.</li>`;
  return `<section id="overview" class="pane active">
    <div class="card"><h2>🔬 Research anything</h2><textarea id="global-research"></textarea><button class="send" data-kind="research">Send to research</button></div>
    ${hasDiagram ? `<div id="diagram" class="card"><div class="diagram-host"></div></div>` : ``}
    <div class="card"><h2>Decisions</h2><ul class="decisions">${dec}</ul></div>
    <div class="card"><h2>Open questions</h2><ul class="questions">${q}</ul></div>
    ${kanbanHTML()}
  </section>`;
}
function kanbanHTML() {
  const cols = { queued: [], working: [], done: [] };
  for (const t of state.tasks) (cols[t.status === "claimed" ? "working" : (cols[t.status] ? t.status : "working")] ??= []).push(t);
  const lane = (k, label) => `<div class="lane"><h3>${label}</h3>${(cols[k] || []).map((t) => `<div class="task is-${esc(t.type)}"><span class="ttype">${esc(t.type)}</span>${esc(t.body)}${t.result ? `<div class="result">${esc(t.result)}</div>` : ""}</div>`).join("")}</div>`;
  return `<div class="card kanban">${lane("queued", "Queued")}${lane("working", "🏗️ Working")}${lane("done", "✅ Done")}</div>`;
}
const KIND_ICON = { markdown: "📄", text: "📃", code: "📐", csv: "📊", sheet: "📊", pdf: "📕", image: "🖼️", binary: "📦" };
function docsHTML() {
  const items = state.items || state.docs || [];
  const byCat = {};
  items.forEach((d) => (byCat[d.category] ??= []).push(d));
  const tree = (state.categories || []).map((c) => `<div class="cat"><h4>${esc(c)}</h4>${(byCat[c] || []).map((d) => `<button class="docitem" data-slug="${esc(d.slug)}" data-kind="${esc(d.kind || "markdown")}"><span class="kico">${KIND_ICON[d.kind] || "📄"}</span>${esc(d.title)}<span class="sum">${esc(d.summary)}</span></button>`).join("")}</div>`).join("");
  return `<section id="docs" class="pane ${$("#docs").classList.contains("active") ? "active" : ""}">
    <aside class="rail">${tree}</aside>
    <article id="docview" class="docview"><div class="empty">Select a file.</div></article>
    <aside class="submit-rail" id="submit-rail"></aside>
  </section>`;
}
function activityHTML() {
  const rows = (state.activity || []).slice(-200).map((a) => `<li><span class="ic">${esc(a.icon)}</span><span class="tx">${esc(a.text)}</span><time>${esc(a.ts)}</time></li>`).join("");
  return `<section id="activity" class="pane ${$("#activity").classList.contains("active") ? "active" : ""}"><ul class="feed">${rows || '<li class="empty">No activity yet.</li>'}</ul></section>`;
}

bootstrap();

import mermaid from "https://cdn.jsdelivr.net/npm/mermaid@11/dist/mermaid.esm.min.mjs";
import hljs from "https://cdn.jsdelivr.net/npm/highlight.js@11/+esm";
mermaid.initialize({ startOnLoad: false, theme: "neutral" });

// open an artifact in the centre pane, rendered per its kind (delegated click)
document.addEventListener("click", async (e) => {
  const b = e.target.closest(".docitem"); if (!b) return;
  await openItem(b.dataset.slug, b.dataset.kind || "markdown");
  renderSubmitRail(b.dataset.slug);
});

async function openItem(slug, kind) {
  const view = $("#docview");
  view.innerHTML = `<div class="empty">Loading…</div>`;
  try {
    if (kind === "markdown") {
      view.innerHTML = await (await fetch(`/render/${slug}`)).text();
      view.querySelectorAll("pre code").forEach((el) => hljs.highlightElement(el));
    } else if (kind === "code" || kind === "text") {
      const txt = await (await fetch(`/raw/${slug}`)).text();
      const pre = document.createElement("pre"); const code = document.createElement("code");
      code.textContent = txt; pre.appendChild(code); view.innerHTML = ""; view.appendChild(pre);
      if (kind === "code") hljs.highlightElement(code);
    } else if (kind === "csv") {
      const txt = await (await fetch(`/raw/${slug}`)).text();
      view.innerHTML = csvToTable(txt);
    } else if (kind === "sheet") {
      const XLSX = await import("https://cdn.sheetjs.com/xlsx-latest/package/xlsx.mjs");
      const buf = await (await fetch(`/raw/${slug}`)).arrayBuffer();
      const wb = XLSX.read(buf, { type: "array" });
      view.innerHTML = wb.SheetNames.map(
        (n) => `<h3>${esc(n)}</h3><div class="sheet-wrap">${XLSX.utils.sheet_to_html(wb.Sheets[n])}</div>`,
      ).join("");
    } else if (kind === "image") {
      view.innerHTML = `<img class="artifact-img" src="/raw/${slug}" alt="${esc(slug)}" />`;
    } else if (kind === "pdf") {
      view.innerHTML = `<iframe class="artifact-pdf" src="/raw/${slug}" title="${esc(slug)}"></iframe>`;
    } else {
      view.innerHTML = `<div class="empty">Binary file — <a href="/raw/${slug}" download>download to view</a></div>`;
    }
  } catch (err) {
    view.innerHTML = `<div class="empty">Could not open this file: ${esc(String(err))}</div>`;
  }
}

// minimal RFC-4180-ish CSV parser → HTML table (handles quoted fields + embedded commas/quotes)
function csvToTable(text) {
  const rows = []; let row = [], field = "", q = false;
  for (let i = 0; i < text.length; i++) {
    const c = text[i];
    if (q) {
      if (c === '"') { if (text[i + 1] === '"') { field += '"'; i++; } else q = false; }
      else field += c;
    } else if (c === '"') q = true;
    else if (c === ",") { row.push(field); field = ""; }
    else if (c === "\n" || c === "\r") { if (c === "\r" && text[i + 1] === "\n") i++; row.push(field); rows.push(row); row = []; field = ""; }
    else field += c;
  }
  if (field.length || row.length) { row.push(field); rows.push(row); }
  if (!rows.length) return `<div class="empty">Empty CSV.</div>`;
  const head = `<thead><tr>${rows[0].map((h) => `<th>${esc(h)}</th>`).join("")}</tr></thead>`;
  const body = rows.slice(1).map((r) => `<tr>${r.map((c) => `<td>${esc(c)}</td>`).join("")}</tr>`).join("");
  return `<table>${head}<tbody>${body}</tbody></table>`;
}

// --- live decision diagram: built from state, rendered ONCE, then only node classes patched on status change ---
let diagramRendered = false;
let lastDiagramDef = "";
function diagramDef() {
  const decs = state.decisions || [];
  const edges = state.diagram_edges || [];
  if (!decs.length || !edges.length) return "";
  const labelById = Object.fromEntries(decs.map((d) => [d.id, (d.label || "").replace(/["\n]/g, " ")]));
  const node = (id) => `${id}["${id} ${labelById[id] ?? ""}"]`;
  const lines = edges.map(([a, b]) => `  ${node(a)} --> ${node(b)}`);
  return "flowchart TD\n" + lines.join("\n");
}
async function ensureDiagram() {
  const host = $("#diagram .diagram-host"); if (!host) return;
  const def = diagramDef(); if (!def) return;
  if (!diagramRendered || def !== lastDiagramDef) {
    const { svg } = await mermaid.render("decisionflow", def);
    host.innerHTML = svg; diagramRendered = true; lastDiagramDef = def;
  }
  // patch status classes without re-rendering (flicker-free)
  for (const d of state.decisions) {
    const n = host.querySelector(`[id*="${d.id}-"], [id$="${d.id}"]`);
    if (n) { n.classList.remove("is-decided", "is-recommended", "is-open"); n.classList.add(`is-${d.status}`); }
  }
}

function renderSubmitRail(slug) {
  $("#submit-rail").innerHTML = `
    <div class="submit-box">
      <h4>💬 Comment</h4><textarea data-kind="comment"></textarea>
      <button class="send" data-kind="comment" data-slug="${esc(slug)}">Send comment</button>
    </div>
    <div class="submit-box">
      <h4>✏️ Request a change</h4><textarea data-kind="edit-doc" placeholder="What should change in this doc?"></textarea>
      <button class="send" data-kind="edit-doc" data-slug="${esc(slug)}">Request change</button>
    </div>
    <div class="submit-box">
      <h4>🔬 Research</h4><textarea data-kind="research" placeholder="What should I research?"></textarea>
      <button class="send" data-kind="research" data-slug="${esc(slug)}">Send to research</button>
    </div>
    <div class="submit-box">
      <h4>🎯 Decision</h4><textarea data-kind="decision" placeholder="Record or update a decision / answer a question"></textarea>
      <button class="send" data-kind="decision" data-slug="${esc(slug)}">Log decision</button>
    </div>`;
}

// delegated submit handler (handles both per-doc .submit-box and the global research .card)
document.addEventListener("click", async (e) => {
  const b = e.target.closest(".send"); if (!b) return;
  const box = b.closest(".submit-box, .card"); const ta = box && box.querySelector("textarea");
  if (!ta) return;
  const body = ta.value.trim(); if (!body) return;
  const task = {
    id: "t-" + Date.now(), type: b.dataset.kind,
    target: b.dataset.slug ? `doc:${b.dataset.slug}` : null,
    body, created_at: new Date().toISOString(), status: "queued", result: null,
  };
  const orig = b.textContent;
  b.disabled = true; b.textContent = "Sending…";
  const ok = (await fetch("/task", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(task) })).ok;
  b.textContent = ok ? "✓ Queued" : "✗ Failed"; if (ok) ta.value = "";
  setTimeout(() => { b.disabled = false; b.textContent = orig; }, 1500);
});
