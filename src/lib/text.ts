export interface Format { eol: "\n" | "\r\n"; bom: boolean }

/** Split a raw file into editor text (LF, no BOM) and what is needed to restore it. */
export function decode(raw: string): { text: string; format: Format } {
  const bom = raw.charCodeAt(0) === 0xfeff;
  const body = bom ? raw.slice(1) : raw;
  const crlf = body.match(/\r\n/g)?.length ?? 0;
  const lf = (body.match(/\n/g)?.length ?? 0) - crlf;
  return { text: body.replace(/\r\n?/g, "\n"), format: { bom, eol: crlf > lf ? "\r\n" : "\n" } };
}

export function encode(text: string, { eol, bom }: Format): string {
  return (bom ? "\ufeff" : "") + (eol === "\n" ? text : text.replace(/\n/g, eol));
}

export function stats(text: string) {
  const plain = text
    .replace(/^---\n[\s\S]*?\n---\n/, "")
    .replace(/!?\[([^\]]*)\]\([^)]*\)/g, "$1")
    .replace(/[#>*_`~|-]+/g, " ");
  const cjk = plain.match(/[\u3040-\u30ff\u3400-\u9fff\uac00-\ud7af]/g)?.length ?? 0;
  const words = (plain.replace(/[\u3040-\u30ff\u3400-\u9fff\uac00-\ud7af]/g, " ").match(/[\p{L}\p{N}]+(?:['’.][\p{L}\p{N}]+)*/gu)?.length ?? 0) + cjk;
  return { words, chars: text.length, minutes: words ? Math.max(1, Math.round(words / 220)) : 0 };
}

export const basename = (p: string) => p.slice(Math.max(p.lastIndexOf("/"), p.lastIndexOf("\\")) + 1);
export const dirname = (p: string) => p.slice(0, Math.max(p.lastIndexOf("/"), p.lastIndexOf("\\")));
export const title = (p: string) => basename(p).replace(/\.(md|markdown|mdx|txt)$/i, "");
export const isUnder = (path: string, parent: string) => path === parent || path.startsWith(parent + "/") || path.startsWith(parent + "\\");

export function joinRelative(dir: string, rel: string): string {
  const sep = dir.includes("\\") ? "\\" : "/";
  const parts = dir.split(sep);
  for (const part of rel.split(/[/\\]/)) {
    if (part === "..") parts.pop();
    else if (part && part !== ".") parts.push(part);
  }
  return parts.join(sep);
}

/** Subsequence match; higher is better, -1 means no match. */
export function fuzzy(query: string, target: string): number {
  const q = query.toLowerCase();
  const t = target.toLowerCase();
  if (!q) return 0;
  const at = t.indexOf(q);
  if (at >= 0) return 1000 - at;
  let score = 0;
  let from = 0;
  let last = -2;
  for (const ch of q) {
    const i = t.indexOf(ch, from);
    if (i < 0) return -1;
    score += i === last + 1 ? 5 : 1;
    last = i;
    from = i + 1;
  }
  return score;
}

export function ago(ms: number): string {
  const s = Math.max(0, (Date.now() - ms) / 1000);
  if (s < 60) return "just now";
  if (s < 3600) return `${Math.floor(s / 60)} min ago`;
  if (s < 86400) return `${Math.floor(s / 3600)} h ago`;
  return new Date(ms).toLocaleDateString(undefined, { month: "short", day: "numeric", year: "numeric" });
}

/** A file name taken from the first line with words in it, or "" when there is none. */
/** Tags of a note, as the desktop app reads them: front matter `tags:` and `#tag` in the text. */
export function tagsOf(body: string): string[] {
  const out = new Set<string>();
  const add = (raw: string) => {
    const tag = raw.trim().replace(/^["'#]+|["'/-]+$/g, "").toLowerCase();
    if (/\p{L}/u.test(tag)) out.add(tag);
  };
  let text = body.replace(/^\uFEFF/, "");
  const front = /^---[ \t]*\r?\n([\s\S]*?)\r?\n---[ \t]*(\r?\n|$)/.exec(text);
  if (front) {
    text = text.slice(front[0].length);
    let list = false;
    for (const line of front[1].split(/\r?\n/)) {
      const key = /^tags?:(.*)$/.exec(line);
      const item = /^\s*- (.*)$/.exec(line);
      if (key) {
        list = !key[1].trim();
        key[1].trim().replace(/^\[|\]$/g, "").split(",").forEach(add);
      } else if (list && item) add(item[1]);
      else list = false;
    }
  }
  let fence = false;
  for (const line of text.split(/\r?\n/)) {
    if (/^\s*(```|~~~)/.test(line)) fence = !fence;
    else if (!fence) line.split("`").filter((_, i) => i % 2 === 0).forEach((part) => {
      for (const m of part.matchAll(/(?<=^|\s)#([\p{L}\p{N}_/-]+)/gu)) add(m[1]);
    });
  }
  return [...out];
}

export function titleFrom(text: string): string {
  for (const line of text.replace(/^---\r?\n[\s\S]*?\r?\n---\r?\n/, "").split("\n")) {
    const name = line
      .replace(/!\[[^\]]*\]\([^)]*\)/g, "")
      .replace(/\[\[(?:[^\]|]*\|)?([^\]]*)\]\]/g, "$1")
      .replace(/\[([^\]]*)\]\([^)]*\)/g, "$1")
      .replace(/^\s*(?:(?:#{1,6}|>|[-*+]|\d+\.)\s+)*(?:\[[ xX]\]\s+)?/, "")
      .replace(/```.*|^\s*[-=_*]{3,}\s*$|<[^>]*>|[*`~]|(?<!\w)_+|_+(?!\w)/g, "")
      .replace(/[\\/:*?"<>|\u0000-\u001f\u007f]+/g, " ")
      .replace(/\s+/g, " ")
      .trim();
    const short = [...name].slice(0, 60).join("").replace(/^[. ]+|[. ]+$/g, "");
    if (short) return short;
  }
  return "";
}
