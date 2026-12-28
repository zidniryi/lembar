import { tagsOf } from "../lib/text";
/** Browser fallback used for UI development and tests. Data stays in localStorage. */
import type { Backend, Draft, Node } from "./backend";
import welcome from "./welcome.md?raw";

interface Db {
  files: Record<string, { content: string; mtime: number }>;
  folders: string[];
  kv: Record<string, string>;
  drafts: Record<string, Draft>;
  history: { id: number; path: string; content: string; created: number }[];
}

const KEY = "lembar.web";
const ROOT = "/Lembar";
let memory: Db | null = null;

function db(): Db {
  if (!memory) {
    const stored = globalThis.localStorage?.getItem(KEY);
    memory = stored
      ? JSON.parse(stored)
      : { files: { [`${ROOT}/Welcome to Lembar.md`]: { content: welcome, mtime: 1 } }, folders: [], kv: {}, drafts: {}, history: [] };
  }
  return memory!;
}
function commit() {
  globalThis.localStorage?.setItem(KEY, JSON.stringify(db()));
}
let clock = Date.now();
const tick = () => (clock = Math.max(clock + 1, Date.now()));
const under = (p: string, dir: string) => p === dir || p.startsWith(dir + "/");
const parent = (p: string) => p.slice(0, p.lastIndexOf("/"));
const base = (p: string) => p.slice(p.lastIndexOf("/") + 1);

function unique(dir: string, stem: string, ext: string) {
  const taken = (p: string) => p in db().files || db().folders.includes(p);
  let p = `${dir}/${stem}${ext}`;
  for (let i = 2; taken(p); i++) p = `${dir}/${stem} ${i}${ext}`;
  return p;
}

function tree(dir: string): Node[] {
  const d = db();
  const folders = d.folders.filter((f) => parent(f) === dir).map((f) => ({ name: base(f), path: f, dir: true, mtime: 0, children: tree(f) }));
  const files = Object.keys(d.files)
    .filter((f) => parent(f) === dir)
    .map((f) => ({ name: base(f), path: f, dir: false, mtime: d.files[f].mtime, children: [] }));
  const byName = (a: Node, b: Node) => a.name.localeCompare(b.name);
  return [...folders.sort(byName), ...files.sort(byName)];
}

function relocate(from: string, to: string) {
  const d = db();
  if (to !== from && (to in d.files || d.folders.includes(to))) throw "Something with that name already exists";
  const map = (p: string) => (under(p, from) ? to + p.slice(from.length) : p);
  d.files = Object.fromEntries(Object.entries(d.files).map(([k, v]) => [map(k), v]));
  d.folders = d.folders.map(map);
  d.history.forEach((h) => (h.path = map(h.path)));
  commit();
  return to;
}

function snapshot(path: string, content: string, minAge: number) {
  const d = db();
  const last = d.history.filter((h) => h.path === path).at(-1);
  if (last && (last.content === content || Date.now() - last.created < minAge)) return;
  d.history.push({ id: tick(), path, content, created: Date.now() });
  d.history = d.history.slice(-200);
}

function download(name: string, content: string) {
  const a = document.createElement("a");
  a.href = URL.createObjectURL(new Blob([content], { type: name.endsWith(".html") ? "text/html" : "text/markdown" }));
  a.download = name;
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 1000);
}

export const webBackend: Backend = {
  native: false,
  boot: async () => ({ mobile: false, workspaces: [ROOT] }),
  takePending: async () => [],
  onOpenPaths: () => {},
  onClose: () => {},
  pickWorkspace: async () => null,
  pickFiles: async () => [],
  removeWorkspace: async () => {},
  listTree: async (root) => tree(root),
  readFile: async (path) => {
    const f = db().files[path];
    if (!f) throw "File not found";
    return { ...f };
  },
  writeFile: async (path, content, expected) => {
    const f = db().files[path];
    if (expected !== null && f?.mtime !== expected) throw "CONFLICT";
    if (f && f.content !== content) snapshot(path, f.content, 120_000);
    const mtime = tick();
    db().files[path] = { content, mtime };
    delete db().drafts[path];
    commit();
    return mtime;
  },
  createFile: async (dir, name, content) => {
    const p = unique(dir, name.replace(/\.md$/, ""), ".md");
    db().files[p] = { content, mtime: tick() };
    commit();
    return p;
  },
  createFolder: async (dir, name) => {
    const p = unique(dir, name, "");
    db().folders.push(p);
    commit();
    return p;
  },
  rename: async (path, name) => {
    if (path in db().files && !/\.(md|markdown|mdx|txt)$/i.test(name)) name += ".md";
    return relocate(path, `${parent(path)}/${name}`);
  },
  move: async (path, dir) => (under(dir, path) ? Promise.reject("It can't be moved there") : relocate(path, `${dir}/${base(path)}`)),
  remove: async (path) => {
    const d = db();
    for (const k of Object.keys(d.files)) if (under(k, path)) delete d.files[k];
    d.folders = d.folders.filter((f) => !under(f, path));
    commit();
  },
  search: async (query) => {
    const q = query.toLowerCase();
    if (!q) return [];
    return Object.entries(db().files).flatMap(([path, f]) => {
      const hits = f.content
        .split("\n")
        .map((text, i) => ({ path, line: i + 1, text: text.trim().slice(0, 180) }))
        .filter((h) => h.text.toLowerCase().includes(q))
        .slice(0, 5);
      return hits.length || !base(path).toLowerCase().includes(q) ? hits : [{ path, line: 0, text: "" }];
    });
  },
  tags: async () => {
    const all = new Map<string, string[]>();
    for (const [path, f] of Object.entries(db().files)) for (const tag of tagsOf(f.content)) all.set(tag, [...(all.get(tag) ?? []), path]);
    return [...all].sort(([a], [b]) => a.localeCompare(b)).map(([tag, paths]) => ({ tag, paths }));
  },
  readAsset: async () => {
    throw "Local images need the desktop app";
  },
  mediaUrl: async () => {
    throw "Local media needs the desktop app";
  },
  openAsset: async () => {
    throw "Attachments need the desktop app";
  },
  saveAsset: async () => {
    throw "Attaching files needs the desktop app";
  },
  attachDropped: async () => [],
  appPath: async () => {
    throw "Agents connect to the desktop app";
  },
  onDropFiles: () => {},
  importText: async (name, content) => {
    const p = unique(ROOT, name.replace(/\.[^.]+$/, ""), ".md");
    db().files[p] = { content, mtime: tick() };
    commit();
    return p;
  },
  kvGet: async (key) => db().kv[key] ?? null,
  kvSet: async (key, value) => {
    db().kv[key] = value;
    commit();
  },
  draftSave: async (path, content) => {
    db().drafts[path] = { path, content, updated: Date.now() };
    commit();
  },
  draftClear: async (path) => {
    delete db().drafts[path];
    commit();
  },
  drafts: async () => Object.values(db().drafts),
  historyAdd: async (path, content) => {
    snapshot(path, content, 0);
    commit();
  },
  historyList: async (path) =>
    db()
      .history.filter((h) => h.path === path)
      .map((h) => ({ id: h.id, created: h.created, size: h.content.length }))
      .reverse(),
  historyGet: async (id) => db().history.find((h) => h.id === id)?.content ?? "",
  exportFile: async (name, content) => {
    download(name, content);
    return name;
  },
  print: async () => window.print(),
  openExternal: async (url) => void window.open(url, "_blank", "noopener"),
  reveal: async () => {},
  revealExport: async () => {},
};
