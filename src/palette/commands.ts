import { exportHtml, exportPdf, share } from "../export/export";
import { find, format } from "../editor/Editor";
import { encode } from "../lib/text";
import { backend } from "../native/backend";
import { closeTab, fail, getState, importFiles, newDocument, openFiles, openGraph, openWorkspace, save, set, setSettings, toast, toggle, type Mode } from "../workspace/store";
import { fileMenu } from "../sidebar/actions";

export const isMac = /Mac|iPhone|iPad/.test(navigator.platform);
const key = (k: string) => (isMac ? k.replace("Ctrl", "⌘").replace("Shift", "⇧") : k);

export const setMode = (mode: Mode) => set({ mode });

export async function saveVersion() {
  const { active } = getState();
  if (!active) return;
  await save(active);
  const doc = getState().docs[active];
  if (doc.status === "conflict") return;
  await backend.historyAdd(active, encode(doc.text, doc.format)).then(() => toast("Saved. Version kept in History."), fail);
}

export function toggleFocus() {
  const on = !getState().settings.focus;
  setSettings({ focus: on });
  set({ sidebar: !on && window.innerWidth >= 760 });
  if (on && getState().mode === "read") set({ mode: "write" });
  toast(on ? "Focus mode on. Ctrl Shift D to leave." : "Focus mode off");
}

/** Find works in the editor, so leave reading view first. */
export function findInDocument() {
  if (getState().mode === "read") set({ mode: "write" });
  setTimeout(find, 60);
}

export function toggleZen() {
  const on = !getState().settings.zen;
  setSettings({ zen: on });
  if (on) toast("Zen mode. Press Esc to leave.");
}

export type Preset = "writing" | "zen" | "reading" | "normal";
/** One click setups that combine view, theme and distraction settings. */
export function applyPreset(preset: Preset) {
  const base = { focus: false, typewriter: false, zen: false };
  if (preset === "writing") (setSettings({ ...base, focus: true, typewriter: true }), set({ mode: "write" }));
  if (preset === "zen") (setSettings({ ...base, zen: true }), set({ mode: "write" }));
  if (preset === "reading") (setSettings({ ...base, theme: "sepia", font: "serif", size: 20, leading: 1.8, measure: 64 }), set({ mode: "read", sidebar: false }));
  if (preset === "normal") (setSettings({ ...base, theme: "system", size: 18, leading: 1.7, measure: 68 }), set({ mode: "write", sidebar: window.innerWidth >= 760 }));
}

export interface Command { label: string; hint?: string; doc?: boolean; run: () => unknown }

export function commands(): Command[] {
  const s = getState();
  const active = s.active;
  const all: Command[] = [
    { label: "New document", hint: key("Ctrl N"), run: () => newDocument() },
    { label: "Open file…", hint: key("Ctrl O"), run: openFiles },
    { label: "Open folder…", run: openWorkspace },
    { label: "Import documents…", run: importFiles },
    { label: "Save and keep a version", hint: key("Ctrl S"), doc: true, run: saveVersion },
    { label: "Find and replace", hint: key("Ctrl F"), doc: true, run: findInDocument },
    { label: "View: Write", doc: true, run: () => setMode("write") },
    { label: "View: Source", doc: true, run: () => setMode("source") },
    { label: "View: Split", doc: true, run: () => setMode("split") },
    { label: "View: Read", hint: key("Ctrl E"), doc: true, run: () => setMode("read") },
    { label: "Toggle focus mode", hint: key("Ctrl Shift D"), run: toggleFocus },
    { label: "Open graph view", hint: key("Ctrl Alt G"), run: openGraph },
    { label: "Toggle zen mode", hint: key("Ctrl Alt Z"), run: toggleZen },
    { label: "Mode: Writing (focus + typewriter)", run: () => applyPreset("writing") },
    { label: "Mode: Comfortable reading", run: () => applyPreset("reading") },
    { label: "Mode: Back to normal", run: () => applyPreset("normal") },
    { label: "Keyboard shortcuts", hint: key("Ctrl /"), run: () => set({ overlay: "shortcuts" }) },
    { label: "Toggle sidebar", hint: key("Ctrl \\"), run: () => set({ sidebar: !s.sidebar }) },
    { label: "Search all documents", hint: key("Ctrl Shift F"), run: () => set({ panel: "search", sidebar: true }) },
    { label: "Show tags", run: () => set({ panel: "tags", sidebar: true }) },
    { label: "Show outline", doc: true, run: () => set({ panel: "outline", sidebar: true }) },
    { label: "Document history…", doc: true, run: () => set({ overlay: "history" }) },
    { label: "Export for AI…", doc: true, run: () => set({ overlay: "ai" }) },
    { label: "Connect an AI agent (MCP)…", run: () => set({ overlay: "ai" }) },
    { label: "Export as HTML…", doc: true, run: exportHtml },
    { label: "Export as PDF…", doc: true, run: exportPdf },
    { label: "Share or save a copy…", doc: true, run: share },
    { label: active && s.favorites.includes(active) ? "Remove from favorites" : "Add to favorites", doc: true, run: () => toggle("favorites", active!) },
    { label: active && s.pinned.includes(active) ? "Unpin document" : "Pin document", doc: true, run: () => toggle("pinned", active!) },
    { label: "Rename document…", doc: true, run: () => fileMenu(active!).find((m) => m?.label === "Rename…")?.run() },
    { label: "Close tab", hint: key("Ctrl W"), doc: true, run: () => closeTab(active!) },
    { label: "Theme: light", run: () => setSettings({ theme: "light" }) },
    { label: "Theme: sepia", run: () => setSettings({ theme: "sepia" }) },
    { label: "Theme: dark", run: () => setSettings({ theme: "dark" }) },
    { label: "Theme: follow system", run: () => setSettings({ theme: "system" }) },
    { label: "Settings", hint: key("Ctrl ,"), run: () => set({ overlay: "settings" }) },
    ...(["Heading 1:h1", "Heading 2:h2", "Heading 3:h3", "Bulleted list:bullet", "Numbered list:numbered", "Task list:task", "Quote:quote", "Code block:fence", "Table:table"].map((x) => {
      const [label, name] = x.split(":");
      return { label: `Format: ${label}`, doc: true, run: () => (getState().mode === "read" && setMode("write"), setTimeout(() => format(name as never), 60)) };
    })),
  ];
  return all.filter((c) => active || !c.doc);
}
