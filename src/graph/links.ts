import { joinRelative, dirname, title } from "../lib/text";

export const WIKI = /\[\[([^\[\]|\n]+)(?:\|([^\[\]\n]+))?\]\]/g;

/** Links found in a document, ignoring anything inside code. */
export function extractLinks(text: string): { wiki: string[]; files: string[] } {
  const prose = text.replace(/^(```|~~~)[\s\S]*?^\1/gm, "").replace(/`[^`\n]*`/g, "");
  const wiki = [...prose.matchAll(WIKI)].map((m) => m[1].split("#")[0].trim()).filter(Boolean);
  const files = [...prose.matchAll(/(?<!!)\[[^\]\n]*\]\(\s*<?([^)\s>]+?\.(?:md|markdown|mdx|txt))(?:#[^)\s>]*)?>?[^)]*\)/gi)]
    .map((m) => m[1])
    .filter((href) => !/^[a-z]+:\/\//i.test(href));
  return { wiki, files };
}

/** `[[Name]]` matches a document title, preferring one in the same folder. */
export function resolveWiki(name: string, paths: string[], from: string): string | undefined {
  const wanted = name.split("#")[0].trim().toLowerCase().replace(/\.(md|markdown|mdx|txt)$/, "");
  const matches = paths.filter((p) => title(p).toLowerCase() === wanted);
  return matches.find((p) => dirname(p) === dirname(from)) ?? matches[0];
}

export interface GraphNode { id: string; label: string; path: string | null; degree: number }
export interface Graph { nodes: GraphNode[]; edges: [number, number][] }

export function buildGraph(docs: { path: string; text: string }[]): Graph {
  const paths = docs.map((d) => d.path);
  const nodes: GraphNode[] = docs.map((d) => ({ id: d.path, label: title(d.path), path: d.path, degree: 0 }));
  const index = new Map(nodes.map((n, i) => [n.id, i]));
  const edges: [number, number][] = [];
  const seen = new Set<string>();

  docs.forEach((doc, from) => {
    const { wiki, files } = extractLinks(doc.text);
    const targets = files.map((href) => {
      try {
        return index.get(joinRelative(dirname(doc.path), decodeURIComponent(href)));
      } catch {
        return undefined;
      }
    });
    for (const name of wiki) {
      const found = resolveWiki(name, paths, doc.path);
      if (found) targets.push(index.get(found));
      else {
        // A link to a note that does not exist yet.
        const id = `missing:${name.toLowerCase()}`;
        if (!index.has(id)) index.set(id, nodes.push({ id, label: name, path: null, degree: 0 }) - 1);
        targets.push(index.get(id));
      }
    }
    for (const to of targets) {
      if (to === undefined || to === from) continue;
      const key = from < to ? `${from}-${to}` : `${to}-${from}`;
      if (seen.has(key)) continue;
      seen.add(key);
      edges.push([from, to]);
      nodes[from].degree++;
      nodes[to].degree++;
    }
  });
  return { nodes, edges };
}
