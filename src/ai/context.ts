/** A document, optionally with the notes it links to, packed for pasting into a model. */
import { extractLinks, resolveWiki } from "../graph/links";
import { dirname, joinRelative } from "../lib/text";

/** Paths one link away from `path`. */
export function linkedPaths(path: string, text: string, all: string[]): string[] {
  const { wiki, files } = extractLinks(text);
  const found = wiki.map((name) => resolveWiki(name, all, path));
  for (const href of files) {
    try {
      const target = joinRelative(dirname(path), decodeURIComponent(href));
      found.push(all.includes(target) ? target : undefined);
    } catch {
      // A malformed link is not worth failing the export for.
    }
  }
  return [...new Set(found.filter((p): p is string => !!p && p !== path))];
}

/** Paths are written relative to the first document's folder, so no home directory leaks. */
export function toContext(docs: { path: string; text: string }[]): string {
  const base = dirname(docs[0]?.path ?? "");
  const short = (path: string) => (base && (path.startsWith(`${base}/`) || path.startsWith(`${base}\\`)) ? path.slice(base.length + 1) : path.split(/[\\/]/).slice(-2).join("/")).replace(/\\/g, "/");
  const body = docs.map((d) => `<document path="${short(d.path).replace(/"/g, "'")}">\n${d.text.replace(/\r\n/g, "\n").trimEnd()}\n</document>`);
  return `<documents>\n${body.join("\n")}\n</documents>\n`;
}

/** A rough size, good enough to decide whether it fits. */
export const tokens = (text: string) => Math.ceil(text.length / 4);
