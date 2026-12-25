import type { Node } from "../native/backend";
import { dirname } from "../lib/text";
import { fail, getState, open, refresh } from "../workspace/store";
import { backend } from "../native/backend";
import { resolveWiki } from "./links";

function walk(nodes: Node[], out: string[]) {
  for (const n of nodes) n.dir ? walk(n.children, out) : out.push(n.path);
  return out;
}

export function allDocuments(): string[] {
  const { trees, tabs } = getState();
  return [...new Set([...Object.values(trees).flatMap((t) => walk(t, [])), ...tabs])];
}

/** Follow `[[name]]`, creating the note beside the current one if it is new. */
export async function openWiki(name: string, from: string) {
  const found = resolveWiki(name, allDocuments(), from);
  if (found) return open(found);
  const title = name.split("#")[0].trim();
  const { workspaces } = getState();
  const dir = dirname(from) || workspaces[0];
  try {
    // A single opened file grants no folder access, so fall back to the library.
    const path = await backend.createFile(dir, title, `# ${title}\n\n`).catch(() => backend.createFile(workspaces[0], title, `# ${title}\n\n`));
    await refresh();
    await open(path);
  } catch (e) {
    fail(e);
  }
}
