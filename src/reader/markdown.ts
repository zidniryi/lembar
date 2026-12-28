import MarkdownIt, { type MarkdownIt as Md } from "markdown-it";
import footnote from "markdown-it-footnote";
import hljs from "highlight.js/lib/common";
import DOMPurify from "dompurify";
import { extension } from "../lib/media";

export interface Heading { level: number; text: string; line: number; id: string }

const md: Md = new MarkdownIt({
  html: true,
  linkify: true,
  typographer: false,
  highlight: (code, lang) =>
    lang && hljs.getLanguage(lang) ? hljs.highlight(code, { language: lang, ignoreIllegals: true }).value : md.utils.escapeHtml(code),
}).use(footnote);

// [[Note]] and [[Note|label]] links between documents.
md.inline.ruler.before("link", "wikilink", (state, silent) => {
  if (!state.src.startsWith("[[", state.pos)) return false;
  const m = /^\[\[([^\[\]|\n]+)(?:\|([^\[\]\n]+))?\]\]/.exec(state.src.slice(state.pos));
  if (!m) return false;
  if (!silent) {
    const open = state.push("link_open", "a", 1);
    open.attrSet("href", "#");
    open.attrSet("class", "wiki");
    open.attrSet("data-wiki", m[1].trim());
    state.push("text", "", 0).content = (m[2] ?? m[1]).trim();
    state.push("link_close", "a", -1);
  }
  state.pos += m[0].length;
  return true;
});

export function slug(text: string, seen: Map<string, number>): string {
  const base = text.toLowerCase().trim().replace(/[^\p{L}\p{N}\s-]/gu, "").replace(/\s+/g, "-") || "section";
  const n = seen.get(base) ?? 0;
  seen.set(base, n + 1);
  return n ? `${base}-${n}` : base;
}

// A line holding only <!-- pagebreak --> starts a new page in PDF.
md.core.ruler.push("pagebreak", (state) => {
  for (const t of state.tokens) if (t.type === "html_block" && /^\s*<!--\s*pagebreak\s*-->\s*$/.test(t.content)) t.content = '<div class="pagebreak"></div>\n';
});

// Source line numbers on blocks (for outline jumps and split scrolling), heading ids and task boxes.
md.core.ruler.push("lembar", (state) => {
  const seen = new Map<string, number>();
  const offset = (state.env.offset as number) ?? 0;
  const tokens = state.tokens;
  tokens.forEach((t, i) => {
    if (t.map && t.nesting >= 0 && t.type !== "inline") t.attrSet("data-line", String(t.map[0] + 1 + offset));
    if (t.type === "heading_open") t.attrSet("id", slug(tokens[i + 1].content, seen));
    if (t.type !== "inline" || tokens[i - 1]?.type !== "paragraph_open" || tokens[i - 2]?.type !== "list_item_open") return;
    const first = t.children?.[0];
    const m = first?.type === "text" ? /^\[([ xX])\]\s+/.exec(first.content) : null;
    if (!first || !m) return;
    first.content = first.content.slice(m[0].length);
    const box = new state.Token("html_inline", "", 0);
    const line = (tokens[i - 2].map?.[0] ?? 0) + 1 + offset;
    box.content = `<input type="checkbox" data-task="${line}" aria-label="Task"${m[1] === " " ? "" : " checked"}>`;
    t.children!.unshift(box);
    tokens[i - 2].attrJoin("class", "task");
  });
});

const fence = md.renderer.rules.fence!;
md.renderer.rules.fence = (tokens, idx, options, env, self) => {
  const line = tokens[idx].map ? tokens[idx].map![0] + 1 + ((env as { offset?: number }).offset ?? 0) : 0;
  return `<div class="code" data-line="${line}">${fence(tokens, idx, options, env, self)}<button type="button" class="copy">Copy</button></div>`;
};
md.renderer.rules.table_open = (tokens, idx, options, _env, self) => `<div class="table">${self.renderToken(tokens, idx, options)}`;
md.renderer.rules.table_close = () => "</table></div>";

// `![name](clip.mp4)` plays in place. The source is filled in after rendering.
const image = md.renderer.rules.image!;
md.renderer.rules.image = (tokens, idx, options, env, self) => {
  const src = String(tokens[idx].attrGet("src") ?? "");
  const kind = extension(src);
  if (kind !== "video" && kind !== "audio") return image(tokens, idx, options, env, self);
  return `<${kind} controls preload="metadata" data-src="${md.utils.escapeHtml(src)}"></${kind}>`;
};

const FRONT = /^---\n([\s\S]*?)\n---(?:\n|$)/;

export function render(source: string): string {
  const front = FRONT.exec(source);
  const body = front ? source.slice(front[0].length) : source;
  const offset = front ? front[0].split("\n").length - 1 : 0;
  const meta = front ? `<pre class="meta">${md.utils.escapeHtml(front[1])}</pre>` : "";
  return DOMPurify.sanitize(meta + md.render(body, { offset }), {
    FORBID_TAGS: ["style", "form", "iframe", "object", "embed"],
    FORBID_ATTR: ["style"],
  });
}

export function outline(source: string): Heading[] {
  const front = FRONT.exec(source);
  const offset = front ? front[0].split("\n").length - 1 : 0;
  const tokens = md.parse(front ? source.slice(front[0].length) : source, { offset });
  return tokens.flatMap((t, i) =>
    t.type === "heading_open" && t.map
      ? [{
          level: Number(t.tag.slice(1)),
          text: tokens[i + 1].children?.filter((c) => c.type === "text" || c.type === "code_inline").map((c) => c.content).join("") ?? "",
          line: t.map[0] + 1 + offset,
          id: String(t.attrGet("id") ?? ""),
        }]
      : [],
  );
}

export function toggleTask(source: string, line: number): string {
  const lines = source.split("\n");
  lines[line - 1] = lines[line - 1]?.replace(/\[([ xX])\]/, (_, c) => (c === " " ? "[x]" : "[ ]"));
  return lines.join("\n");
}
