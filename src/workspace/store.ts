import { useSyncExternalStore } from "react";
import { backend, type Draft, type Node } from "../native/backend";
import { confirmAction } from "../ui";
import { basename, decode, dirname, encode, isUnder, title, titleFrom, type Format } from "../lib/text";

export type Mode = "write" | "source" | "split" | "read";
export type SaveStatus = "saved" | "dirty" | "saving" | "error" | "conflict";
export type Overlay = "palette" | "settings" | "history" | "shortcuts" | "ai" | null;
export type Panel = "files" | "search" | "outline" | "tags";

export interface ToastAction { label: string; run: () => void }
export interface Doc { path: string; text: string; saved: string; format: Format; mtime: number; status: SaveStatus; rev: number }

export interface Settings {
  theme: "system" | "light" | "sepia" | "dark";
  font: "serif" | "sans" | "mono";
  size: number;
  leading: number;
  measure: number;
  focus: boolean;
  typewriter: boolean;
  zen: boolean;
  autosave: boolean;
}

export interface State {
  ready: boolean;
  mobile: boolean;
  workspaces: string[];
  trees: Record<string, Node[]>;
  docs: Record<string, Doc>;
  tabs: string[];
  active: string | null;
  recents: string[];
  favorites: string[];
  pinned: string[];
  mode: Mode;
  settings: Settings;
  sidebar: boolean;
  sidebarWidth: number;
  panel: Panel;
  overlay: Overlay;
  /** The graph is a tab of its own, beside the documents. */
  graphTab: boolean;
  graphActive: boolean;
  drafts: Draft[];
  /** A one-shot request to scroll the open document to a source line. */
  jump: { line: number; n: number } | null;
  toast: { text: string; n: number; action?: ToastAction } | null;
}

let state: State = {
  ready: false, mobile: false, workspaces: [], trees: {}, docs: {}, tabs: [], active: null,
  recents: [], favorites: [], pinned: [], mode: "write",
  settings: { theme: "system", font: "serif", size: 18, leading: 1.7, measure: 68, focus: false, typewriter: false, zen: false, autosave: true },
  sidebar: true, sidebarWidth: 268, panel: "files", overlay: null, graphTab: false, graphActive: false, drafts: [], jump: null, toast: null,
};

const listeners = new Set<() => void>();
export const getState = () => state;

const PERSIST = ["tabs", "active", "recents", "favorites", "pinned", "mode", "settings", "sidebar", "sidebarWidth"] as const;
let persistTimer: ReturnType<typeof setTimeout> | undefined;

export function set(patch: Partial<State>) {
  state = { ...state, ...patch };
  listeners.forEach((l) => l());
  if (state.ready && PERSIST.some((k) => k in patch)) {
    clearTimeout(persistTimer);
    persistTimer = setTimeout(() => {
      void backend.kvSet("session", JSON.stringify(Object.fromEntries(PERSIST.map((k) => [k, state[k]]))));
    }, 300);
  }
}

export function useStore<T>(select: (s: State) => T): T {
  return useSyncExternalStore(
    (l) => (listeners.add(l), () => listeners.delete(l)),
    () => select(state),
  );
}

let toastN = 0;
export const toast = (text: string, action?: ToastAction) => set({ toast: { text, n: ++toastN, action } });
export const fail = (e: unknown) => toast(String(e instanceof Error ? e.message : e));

export function setSettings(patch: Partial<Settings>) {
  set({ settings: { ...state.settings, ...patch } });
}

export async function refresh() {
  const entries = await Promise.all(state.workspaces.map(async (r) => [r, await backend.listTree(r).catch(() => [])] as const));
  set({ trees: Object.fromEntries(entries) });
}

/* ---------- saving ---------- */

const saveTimers = new Map<string, ReturnType<typeof setTimeout>>();
const draftTimers = new Map<string, ReturnType<typeof setTimeout>>();
const queues = new Map<string, Promise<void>>();

function patchDoc(path: string, patch: Partial<Doc>) {
  const doc = state.docs[path];
  if (doc) set({ docs: { ...state.docs, [path]: { ...doc, ...patch } } });
}

export function edit(path: string, text: string) {
  const doc = state.docs[path];
  if (!doc || doc.text === text) return;
  patchDoc(path, { text, status: doc.status === "conflict" ? "conflict" : "dirty" });
  clearTimeout(draftTimers.get(path));
  draftTimers.set(path, setTimeout(() => {
    const d = state.docs[path];
    if (d && d.text !== d.saved) void backend.draftSave(path, encode(d.text, d.format)).catch(fail);
  }, 250));
  clearTimeout(saveTimers.get(path));
  // With autosave off, the recovery draft above still protects the text.
  if (state.settings.autosave) saveTimers.set(path, setTimeout(() => void save(path), 900));
}

/** Writes are serialised per document so an older save can never land last. */
export function save(path: string, force = false): Promise<void> {
  clearTimeout(saveTimers.get(path));
  const next = (queues.get(path) ?? Promise.resolve()).then(async () => {
    const doc = state.docs[path];
    if (!doc || (!force && (doc.text === doc.saved || doc.status === "conflict"))) {
      if (doc && doc.text === doc.saved && doc.status === "dirty") {
        patchDoc(path, { status: "saved" });
        await backend.draftClear(path);
      }
      return;
    }
    const text = doc.text;
    patchDoc(path, { status: "saving" });
    try {
      const mtime = await backend.writeFile(path, encode(text, doc.format), force ? null : doc.mtime);
      patchDoc(path, { saved: text, mtime, status: state.docs[path]?.text === text ? "saved" : "dirty" });
    } catch (e) {
      const conflict = String(e).includes("CONFLICT");
      patchDoc(path, { status: conflict ? "conflict" : "error" });
      if (!conflict) fail(e);
    }
  });
  queues.set(path, next);
  return next;
}

export const saveAll = () => Promise.all(Object.keys(state.docs).map((p) => save(p)));
/** Background flush on blur or hide; does nothing when autosave is off. */
export const autoFlush = () => (state.settings.autosave ? saveAll() : undefined);

async function load(path: string, rev = 0): Promise<Doc> {
  const { content, mtime } = await backend.readFile(path);
  const { text, format } = decode(content);
  return { path, text, saved: text, format, mtime, status: "saved", rev };
}

export async function reload(path: string) {
  clearTimeout(saveTimers.get(path));
  clearTimeout(draftTimers.get(path));
  const doc = await load(path, (state.docs[path]?.rev ?? 0) + 1);
  set({ docs: { ...state.docs, [path]: doc } });
  await backend.draftClear(path);
}

/** Replace a document's text from outside the editor (restore, recovery, task toggle). */
export function replaceText(path: string, text: string) {
  const doc = state.docs[path];
  if (!doc) return;
  edit(path, text);
  patchDoc(path, { rev: doc.rev + 1 });
}

/** Pick up changes made by other programs to documents without local edits. */
export async function syncExternal() {
  await refresh();
  for (const path of state.tabs) {
    const doc = state.docs[path];
    if (!doc || doc.text !== doc.saved) continue;
    try {
      const { mtime } = await backend.readFile(path);
      if (mtime !== state.docs[path]?.mtime) await reload(path);
    } catch {
      /* removed elsewhere: keep the copy in memory */
    }
  }
}

/* ---------- documents ---------- */

export async function open(path: string, line?: number) {
  const left = state.active;
  if (left && left !== path) void adoptTitle(left);
  try {
    if (!state.docs[path]) {
      const doc = await load(path);
      set({ docs: { ...state.docs, [path]: doc } });
    }
    const tabs = state.tabs.includes(path) ? state.tabs : [...state.tabs, path];
    set({
      tabs,
      active: path,
      graphActive: false,
      recents: [path, ...state.recents.filter((p) => p !== path)].slice(0, 12),
      jump: line ? { line, n: ++toastN } : null,
    });
    if (window.innerWidth < 760) set({ sidebar: false });
  } catch (e) {
    set({ recents: state.recents.filter((p) => p !== path) });
    fail(e);
  }
}

export const openGraph = () => set({ graphTab: true, graphActive: true, overlay: null, sidebar: window.innerWidth >= 760 && state.sidebar });
export const closeGraph = () => set({ graphTab: false, graphActive: false });

export async function closeTab(path: string) {
  if (state.settings.autosave) await save(path);
  const doc = state.docs[path];
  if (doc && doc.text !== doc.saved && doc.status !== "conflict" && !state.settings.autosave) {
    if (!(await confirmAction("Unsaved changes", `Save “${title(path)}” before closing?`, "Save and close"))) return;
    await save(path);
  }
  const left = state.docs[path];
  if (left && left.text !== left.saved) return toast("This document has unsaved changes. Resolve them before closing.");
  const i = state.tabs.indexOf(path);
  const tabs = state.tabs.filter((p) => p !== path);
  const docs = { ...state.docs };
  delete docs[path];
  set({ tabs, docs, active: state.active === path ? (tabs[Math.min(i, tabs.length - 1)] ?? null) : state.active });
}

export function targetDir(): string | undefined {
  const dir = state.active ? dirname(state.active) : "";
  return state.workspaces.some((w) => isUnder(dir, w)) ? dir : state.workspaces[0];
}

export async function newDocument(dir = targetDir(), content = "") {
  if (!dir) return toast("Open a folder first");
  try {
    const path = await backend.createFile(dir, "Untitled", content);
    await refresh();
    if (state.mode === "read") set({ mode: "write" });
    await open(path);
  } catch (e) {
    fail(e);
  }
}

/** Rewrite every reference to a path after rename or move. */
function repath(from: string, to: string) {
  const map = (p: string) => (isUnder(p, from) ? to + p.slice(from.length) : p);
  set({
    tabs: state.tabs.map(map),
    active: state.active && map(state.active),
    recents: state.recents.map(map),
    favorites: state.favorites.map(map),
    pinned: state.pinned.map(map),
    docs: Object.fromEntries(Object.values(state.docs).map((d) => [map(d.path), { ...d, path: map(d.path) }])),
  });
}

async function relocate(path: string, action: () => Promise<string>) {
  try {
    await saveAll();
    if (Object.values(state.docs).some((d) => isUnder(d.path, path) && d.text !== d.saved)) return toast("Save or resolve this document first");
    repath(path, await action());
    await refresh();
  } catch (e) {
    fail(e);
  }
}
export const rename = (path: string, name: string) => relocate(path, () => backend.rename(path, name));
const naming = new Set<string>();

/** An "Untitled" document takes its first line as its name once you step away from it. */
export async function adoptTitle(path: string) {
  const doc = state.docs[path];
  if (!doc || !state.settings.autosave || doc.status === "conflict" || naming.has(path)) return;
  if (!/^Untitled( \d+)?$/.test(title(path))) return;
  const name = titleFrom(doc.text);
  if (!name || /^Untitled( \d+)?$/i.test(name)) return;
  const dir = dirname(path);
  const nodes = (list: Node[]): Node[] => list.flatMap((n) => [n, ...nodes(n.children ?? [])]);
  const taken = new Set(Object.values(state.trees).flatMap(nodes).filter((n) => dirname(n.path) === dir).map((n) => basename(n.path).toLowerCase()));
  const ext = basename(path).slice(title(path).length);
  let next = name;
  for (let i = 2; taken.has((next + ext).toLowerCase()); i++) next = `${name} ${i}`;
  naming.add(path);
  await rename(path, next + ext);
  naming.delete(path);
}

export const move = (path: string, dir: string) => relocate(path, () => backend.move(path, dir));

export async function remove(path: string) {
  try {
    await saveAll();
    await backend.remove(path);
    const keep = (p: string) => !isUnder(p, path);
    const tabs = state.tabs.filter(keep);
    set({
      tabs,
      active: state.active && keep(state.active) ? state.active : (tabs.at(-1) ?? null),
      docs: Object.fromEntries(Object.entries(state.docs).filter(([p]) => keep(p))),
      recents: state.recents.filter(keep),
      favorites: state.favorites.filter(keep),
      pinned: state.pinned.filter(keep),
    });
    await refresh();
    toast(`${title(path)} moved to the trash`);
  } catch (e) {
    fail(e);
  }
}

export const toggle = (key: "favorites" | "pinned", path: string) =>
  set({ [key]: state[key].includes(path) ? state[key].filter((p) => p !== path) : [...state[key], path] });

/* ---------- workspaces ---------- */

export async function openWorkspace() {
  try {
    const root = await backend.pickWorkspace();
    if (!root) {
      if (!backend.native) toast("Opening folders needs the desktop app");
      return;
    }
    if (!state.workspaces.includes(root)) set({ workspaces: [...state.workspaces, root] });
    await refresh();
    set({ panel: "files", sidebar: true });
  } catch (e) {
    fail(e);
  }
}

export async function closeWorkspace(root: string) {
  await saveAll();
  await backend.removeWorkspace(root);
  set({ workspaces: state.workspaces.filter((w) => w !== root) });
  await refresh();
  toast(`${basename(root)} removed from the sidebar. Files are untouched.`);
}

export async function openFiles() {
  if (!backend.native || state.mobile) return importFiles();
  try {
    for (const p of await backend.pickFiles()) await open(p);
  } catch (e) {
    fail(e);
  }
}

export function importFiles() {
  const input = document.createElement("input");
  input.type = "file";
  input.multiple = true;
  input.accept = ".md,.markdown,.mdx,.txt,text/markdown,text/plain";
  input.onchange = () => void importList([...(input.files ?? [])]);
  input.click();
}

export async function importList(files: File[]) {
  let last = "";
  for (const f of files) {
    if (!/\.(md|markdown|mdx|txt)$/i.test(f.name)) continue;
    last = await backend.importText(f.name, await f.text());
  }
  if (!last) return toast("Choose a Markdown or text file");
  if (!state.workspaces.some((w) => isUnder(last, w))) set({ workspaces: (await backend.boot()).workspaces });
  await refresh();
  await open(last);
}

async function openPending() {
  const paths = await backend.takePending();
  if (!paths.length) return;
  set({ workspaces: (await backend.boot()).workspaces });
  await refresh();
  for (const p of paths) if (!state.workspaces.includes(p)) await open(p);
}

/* ---------- boot and recovery ---------- */

let booted = false;
export async function boot() {
  if (booted) return;
  booted = true;
  try {
    const { mobile, workspaces } = await backend.boot();
    const session = JSON.parse((await backend.kvGet("session")) ?? "{}") as Partial<State>;
    const tabs = session.tabs ?? [];
    const active = session.active ?? null;
    set({ ...session, settings: { ...state.settings, ...session.settings }, mobile, workspaces, tabs: [], active: null });
    if (window.innerWidth < 760) set({ sidebar: false });
    await refresh();
    for (const p of tabs) {
      const doc = await load(p).catch(() => null);
      if (doc) set({ docs: { ...state.docs, [p]: doc }, tabs: [...state.tabs, p] });
    }
    set({ active: active && state.docs[active] ? active : (state.tabs[0] ?? null) });

    const drafts: Draft[] = [];
    for (const d of await backend.drafts()) {
      const disk = await backend.readFile(d.path).then((f) => f.content, () => null);
      if (disk === d.content) await backend.draftClear(d.path);
      else drafts.push(d);
    }
    set({ drafts, ready: true });
    backend.onOpenPaths(() => void openPending());
    backend.onClose(autoFlush);
    await openPending();
    if (!state.active && !session.tabs) {
      const first = state.trees[workspaces[0]]?.find((n) => !n.dir);
      if (first) await open(first.path);
    }
  } catch (e) {
    set({ ready: true });
    fail(e);
  }
}

export async function resolveDraft(draft: Draft, restore: boolean) {
  set({ drafts: state.drafts.filter((d) => d !== draft) });
  if (!restore) return backend.draftClear(draft.path);
  const { text } = decode(draft.content);
  await open(draft.path);
  if (state.docs[draft.path]) {
    replaceText(draft.path, text);
    await save(draft.path);
  } else {
    // The original is gone: bring the draft back as a new document.
    await newDocument(state.workspaces[0], text);
    await backend.draftClear(draft.path);
  }
}
