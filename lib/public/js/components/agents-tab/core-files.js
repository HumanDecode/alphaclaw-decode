import { h } from "preact";
import { useState, useEffect } from "preact/hooks";
import htm from "htm";
import { marked } from "marked";

const html = htm.bind(h);
const files = ["IDENTITY.md", "SOUL.md", "AGENTS.md", "MEMORY.md"];

// Construct only inert elements. No raw HTML, embedded images or remote links.
const render = (tokens) => tokens.map((t) => {
  const body = () => t.tokens ? render(t.tokens) : t.text;
  switch (t.type) {
    case "heading": return h("h" + t.depth, {
      class: "mt-5 mb-2 font-semibold " + (t.depth === 1 ? "text-xl" : "text-base"),
    }, body());
    case "paragraph": return h("p", {}, body());
    case "list": return h(t.ordered ? "ol" : "ul", {}, t.items.map((item) =>
      h("li", {}, item.task ? (item.checked ? "☑ " : "☐ ") : "", render(item.tokens))));
    case "blockquote": case "strong": case "em": case "del": return h(t.type, {}, body());
    case "code": return h("pre", { class: "overflow-auto" }, h("code", {}, t.text));
    case "codespan": return h("code", {}, t.text);
    case "br": case "hr": return h(t.type, {});
    case "table": return h("div", { class: "overflow-auto" }, h("table", {},
      h("tbody", {}, [t.header, ...t.rows].map((row, i) => h("tr", {},
        row.map((cell) => h(i ? "td" : "th", { class: "border border-border p-2 text-left" }, render(cell.tokens))))))));
    case "space": return null;
    default: return body() ?? t.raw;
  }
});

const Document = ({ id, name }) => {
  const [result, setResult] = useState(null);
  useEffect(() => {
    const controller = new AbortController();
    const load = async () => {
      try {
        const response = await fetch("/api/agents/" + encodeURIComponent(id) + "/core/" + name, {
          signal: controller.signal, cache: "no-store",
          headers: name === "MEMORY.md" ? { "X-Show-Private": "yes" } : {},
        });
        if (!response.ok) {
          const messages = { 401: "Sign in again.", 403: "Access restricted.",
            404: "File not found.", 413: "File too large to preview." };
          throw new Error(messages[response.status] || "Could not load file.");
        }
        const { content } = await response.json();
        if (!controller.signal.aborted) setResult(content.trim()
          ? render(marked.lexer(content)) : "This file is empty.");
      } catch (error) {
        if (!controller.signal.aborted) setResult(error.message);
      }
    };
    load();
    return () => controller.abort();
  }, [id, name]);
  return html`<article aria-label=${name} aria-busy=${!result}
    class="chat-bubble-markdown text-sm leading-relaxed break-words">
    ${result || "Loading…"}
  </article>`;
};

export const CoreFiles = ({ agent }) => {
  const [name, select] = useState(files[0]);
  return html`<section class="min-w-0 space-y-4">
    <div class="flex flex-wrap gap-2" role="group" aria-label="Core files">
      ${files.map((file) => html`<button type="button" key=${file}
        aria-pressed=${name === file} onclick=${() => select(file)}
        class=${"rounded-lg border px-3 py-2 text-xs font-mono " +
          (name === file ? "bg-surface border-current text-body" : "border-border text-fg-muted hover:text-body")}>
        ${file}
      </button>`)}
    </div>
    <div class="bg-surface border border-border rounded-xl p-4 space-y-4">
      <header class="flex justify-between items-center text-xs text-fg-muted">
        <span>${agent.name || agent.id} / ${name}</span>
        <span>${name === "MEMORY.md" ? "Private · " : ""}Read only</span>
      </header>
      <${Document} key=${name} id=${agent.id} name=${name} />
    </div>
  </section>`;
};
