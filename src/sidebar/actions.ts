import { backend, type Node } from "../native/backend";
import { basename, dirname, title } from "../lib/text";
import { closeWorkspace, fail, getState, move, newDocument, open, refresh, remove, rename, toggle } from "../workspace/store";
import { confirmAction, pickOne, promptText, type MenuItem } from "../ui";

function folders(nodes: Node[], out: string[] = []): string[] {
  for (const n of nodes) if (n.dir) folders(n.children, (out.push(n.path), out));
  return out;
}

export async function newFolder(dir: string) {
  const name = await promptText("New folder", "New folder");
  if (!name) return;
  await backend.createFolder(dir, name).then(refresh, fail);
}

export async function renameEntry(path: string, isDir = false) {
  const name = await promptText("Rename", isDir ? basename(path) : title(path));
  if (!name) return;
  const ext = /\.(md|markdown|mdx|txt)$/i.exec(path)?.[0] ?? "";
  await rename(path, isDir || /\.(md|markdown|mdx|txt)$/i.test(name) ? name : name + ext);
}

export async function moveEntry(path: string) {
  const { workspaces, trees } = getState();
  const options = workspaces
    .flatMap((root) => [root, ...folders(trees[root] ?? [])].map((p) => ({ value: p, label: basename(root) + p.slice(root.length) })))
    .filter((o) => o.value !== dirname(path) && o.value !== path);
  const dir = await pickOne("Move to", options);
  if (dir) await move(path, dir);
}

export async function deleteEntry(path: string) {
  if (await confirmAction("Delete", `Move “${basename(path)}” to the trash?`, "Move to trash")) await remove(path);
}

const reveal = (path: string): MenuItem[] =>
  backend.native && !getState().mobile ? [{ label: "Show in folder", run: () => void backend.reveal(path).catch(fail) }] : [];

export function fileMenu(path: string): (MenuItem | null)[] {
  const s = getState();
  return [
    { label: "Open", run: () => void open(path) },
    { label: s.pinned.includes(path) ? "Unpin" : "Pin to top", run: () => toggle("pinned", path) },
    { label: s.favorites.includes(path) ? "Remove from favorites" : "Add to favorites", run: () => toggle("favorites", path) },
    null,
    { label: "Rename…", run: () => void renameEntry(path) },
    { label: "Move to…", run: () => void moveEntry(path) },
    ...reveal(path),
    null,
    { label: "Delete…", run: () => void deleteEntry(path), danger: true },
  ];
}

export function folderMenu(path: string, root: boolean): (MenuItem | null)[] {
  return [
    { label: "New document", run: () => void newDocument(path) },
    { label: "New folder…", run: () => void newFolder(path) },
    ...reveal(path),
    null,
    ...(root
      ? [{ label: "Remove from sidebar", run: () => void closeWorkspace(path) }]
      : [
          { label: "Rename…", run: () => void renameEntry(path, true) },
          { label: "Move to…", run: () => void moveEntry(path) },
          { label: "Delete…", run: () => void deleteEntry(path), danger: true },
        ]),
  ];
}
