import { useEffect, useState } from "react";
import { BookOpen, Bold, Code, FileText, Heading, Heading1, Heading2, Heading3, Italic, Library, Link, List, ListChecks, ListOrdered, Plus, Quote, Search, Settings as Gear, SquareCode, Strikethrough, Table, ImagePlus } from "lucide-react";
import { Sidebar } from "./sidebar/Sidebar";
import { Header } from "./shell/Header";
import { Editor, format, pickImage } from "./editor/Editor";
import { Reader } from "./reader/Reader";
import { Palette } from "./palette/Palette";
import { Settings } from "./settings/Settings";
import { Shortcuts } from "./settings/Shortcuts";
import { History } from "./history/History";
import { GraphView } from "./graph/GraphView";
import { Dialogs } from "./ui";
import { ago, stats, title } from "./lib/text";
import { Logo } from "./ui/Logo";
import { AiDialog } from "./ai/AiDialog";
import { findInDocument, saveVersion, setMode, toggleFocus, toggleZen } from "./palette/commands";
import { boot, closeTab, getState, importList, newDocument, open, openFiles, reload, resolveDraft, save, autoFlush, closeGraph, openGraph, set, setSettings, syncExternal, useStore } from "./workspace/store";
import { backend } from "./native/backend";

function useTheme() {
  const { theme, font, size, leading, measure } = useStore((s) => s.settings);
  useEffect(() => {
    const media = matchMedia("(prefers-color-scheme: dark)");
    const apply = () => (document.documentElement.dataset.theme = theme === "system" ? (media.matches ? "dark" : "light") : theme);
    apply();
    media.addEventListener("change", apply);
    return () => media.removeEventListener("change", apply);
  }, [theme]);
  useEffect(() => {
    const style = document.documentElement.style;
    style.setProperty("--doc-font", `var(--${font === "sans" ? "ui" : font})`);
    style.setProperty("--doc-size", `${size}px`);
    style.setProperty("--doc-leading", String(leading));
    style.setProperty("--doc-measure", `${measure}ch`);
  }, [font, size, leading, measure]);
}

const within = (e: Event, selector: string) => e.target instanceof Element && e.target.closest(selector);

function shortcuts(e: KeyboardEvent) {
  const mod = e.ctrlKey || e.metaKey;
  const s = getState();
  if (e.key === "Escape" && s.settings.zen && !s.overlay && !within(e, ".cm-panels")) return setSettings({ zen: false });
  if (!mod) return;
  // Zoom keys belong to the graph; elsewhere they are swallowed so the whole window never scales.
  if (["+", "=", "-", "_", "0"].includes(e.key) && !e.altKey) {
    e.preventDefault();
    if (s.graphActive) dispatchEvent(new CustomEvent("lembar:zoom", { detail: e.key === "0" ? 0 : e.key === "-" || e.key === "_" ? 1 / 1.3 : 1.3 }));
    return;
  }
  const k = e.key.toLowerCase();
  let run: (() => unknown) | undefined;
  if (k === "p") run = () => set({ overlay: s.overlay === "palette" ? null : "palette" });
  else if (k === "n") run = () => newDocument();
  else if (k === "o") run = openFiles;
  else if (k === "s") run = saveVersion;
  else if (k === "e") run = () => setMode(s.mode === "read" ? "write" : "read");
  else if (k === "w") run = () => (s.graphActive ? closeGraph() : s.active && closeTab(s.active));
  else if (k === "\\") run = () => set({ sidebar: !s.sidebar });
  else if (k === ",") run = () => set({ overlay: "settings" });
  else if (k === "g" && e.altKey) run = () => (s.graphActive ? closeGraph() : openGraph());
  else if (k === "d" && e.shiftKey) run = toggleFocus;
  else if (k === "z" && e.altKey) run = toggleZen;
  else if (k === "/" && !within(e, ".cm-editor")) run = () => set({ overlay: "shortcuts" });
  else if (k === "/" && e.shiftKey) run = () => set({ overlay: "shortcuts" });
  else if (k === "f" && e.shiftKey) run = () => set({ panel: "search", sidebar: true });
  // Inside the editor CodeMirror owns Ctrl+F.
  else if (k === "f" && !within(e, ".cm-editor")) run = findInDocument;
  else if (k === "tab" && s.tabs.length > 1) {
    const i = s.tabs.indexOf(s.active ?? "");
    run = () => open(s.tabs[(i + (e.shiftKey ? -1 : 1) + s.tabs.length) % s.tabs.length]);
  }
  if (!run) return;
  e.preventDefault();
  e.stopPropagation();
  void run();
}

function Status() {
  const doc = useStore((s) => (s.active && !s.graphActive ? s.docs[s.active] : undefined));
  if (!doc) return null;
  const n = stats(doc.text);
  const label = { saved: "Saved", dirty: "Editing…", saving: "Saving…", error: "Not saved. Ctrl S to retry", conflict: "Changed on disk" }[doc.status];
  return (
    <footer className="status">
      <span role="status" style={doc.status === "error" || doc.status === "conflict" ? { color: "var(--accent)" } : undefined}>{label}</span>
      <span className="flex-1" />
      <span>{n.words.toLocaleString()} words</span>
      <span>{n.chars.toLocaleString()} characters</span>
      <span>{n.minutes} min read</span>
      {doc.format.eol === "\r\n" && <span>CRLF</span>}
    </footer>
  );
}

const deskTools = [
  ["Heading 1", Heading1, "h1", "1"], ["Heading 2", Heading2, "h2", "2"], ["Heading 3", Heading3, "h3", "3"],
  ["Bold", Bold, "bold", "B"], ["Italic", Italic, "italic", "I"], ["Strikethrough", Strikethrough, "strike", "Shift X"],
  ["Bulleted list", List, "bullet", "Shift 8"], ["Numbered list", ListOrdered, "numbered", "Shift 7"], ["Task list", ListChecks, "task", "Shift 9"],
  ["Quote", Quote, "quote"], ["Link", Link, "link", "K"], ["Inline code", Code, "code", "Shift C"], ["Code block", SquareCode, "fence"], ["Table", Table, "table"],
] as const;

/** Buttons that insert Markdown syntax; the file stays plain text. Phones get MobileBar instead. */
function FormatBar() {
  const mod = /Mac|iPhone|iPad/.test(navigator.userAgent) ? "⌘" : "Ctrl ";
  return (
    <div className="fmt desk" role="toolbar" aria-label="Formatting">
      {deskTools.map(([label, Icon, name, key]) => (
        <button key={name} className="icon-btn" aria-label={label} title={key ? `${label} (${mod}${key})` : label} onPointerDown={(e) => e.preventDefault()} onClick={() => format(name)}><Icon size={16} /></button>
      ))}
      <button className="icon-btn" aria-label="Add image" title="Add image or video" onPointerDown={(e) => e.preventDefault()} onClick={pickImage}><ImagePlus size={16} /></button>
    </div>
  );
}

function Workspace() {
  const graphActive = useStore((s) => s.graphActive);
  const active = useStore((s) => s.active);
  const doc = useStore((s) => (s.active ? s.docs[s.active] : undefined));
  const mode = useStore((s) => s.mode);
  const [line, setLine] = useState(1);
  const [narrow, setNarrow] = useState(innerWidth < 760);
  useEffect(() => {
    const on = () => setNarrow(innerWidth < 760);
    addEventListener("resize", on);
    return () => removeEventListener("resize", on);
  }, []);

  if (graphActive) {
    return (
      <div className="stage">
        <GraphView />
      </div>
    );
  }

  if (!active || !doc) {
    return (
      <div className="stage">
        <div className="empty">
          <Logo className="hero" />
          <h2>A clean sheet</h2>
          <p>Start something new, or bring in Markdown you already have.</p>
          <div className="flex justify-center gap-2 flex-wrap">
            <button className="btn primary" onClick={() => void newDocument()}>New document</button>
            <button className="btn" onClick={() => void openFiles()}>Open a file</button>
          </div>
        </div>
      </div>
    );
  }

  // Phones have no room for two panes.
  const view = narrow && mode === "split" ? "write" : narrow && mode === "source" ? "source" : mode;
  return (
    <>
      {doc.status === "conflict" && (
        <div className="banner" role="alert">
          <span className="flex-1">“{title(active)}” changed on disk while you were editing.</span>
          <button className="btn" onClick={() => void reload(active)}>Use the disk version</button>
          <button className="btn primary" onClick={() => void save(active, true)}>Keep mine</button>
        </div>
      )}
      <div className="stage" key={active}>
        {view !== "read" && (
          <div className="pane">
            {view !== "source" && <FormatBar />}
            <Editor path={active} source={view !== "write"} onLine={view === "split" ? setLine : undefined} />
          </div>
        )}
        {(view === "read" || view === "split") && <Reader path={active} text={doc.text} syncLine={view === "split" ? line : undefined} />}
      </div>
    </>
  );
}

function MobileBar() {
  const { mode, active, sidebar, panel, overlay, graphActive } = useStore((s) => s);
  const tools = [
    ["Heading", Heading, "h2"], ["Bold", Bold, "bold"], ["Italic", Italic, "italic"], ["List", List, "bullet"],
    ["Task", ListChecks, "task"], ["Quote", Quote, "quote"], ["Code", Code, "fence"], ["Link", Link, "link"],
  ] as const;
  const nav = [
    ["Library", Library, sidebar && panel !== "search", () => set({ sidebar: true, panel: "files" })],
    ["Search", Search, sidebar && panel === "search", () => set({ sidebar: true, panel: "search" })],
    [mode === "read" ? "Edit" : "Read", mode === "read" ? FileText : BookOpen, !sidebar, () => (sidebar ? set({ sidebar: false }) : setMode(mode === "read" ? "write" : "read"))],
    ["Settings", Gear, overlay === "settings", () => set({ overlay: "settings" })],
  ] as const;
  return (
    <>
      {active && !sidebar && !graphActive && mode !== "read" && (
        <div className="fmt" role="toolbar" aria-label="Formatting">
          {tools.map(([label, Icon, name]) => (
            <button key={label} className="icon-btn" aria-label={label} onPointerDown={(e) => e.preventDefault()} onClick={() => format(name)}><Icon size={17} /></button>
          ))}
          <button className="icon-btn" aria-label="Add image" onPointerDown={(e) => e.preventDefault()} onClick={pickImage}><ImagePlus size={17} /></button>
        </div>
      )}
      <nav className="mobile-nav">
        {nav.map(([label, Icon, current, run]) => (
          <button key={label} aria-current={current} onClick={run}><Icon size={19} />{label}</button>
        ))}
      </nav>
      {sidebar && panel === "files" && <button className="fab" aria-label="New document" onClick={() => void newDocument()}><Plus size={24} /></button>}
    </>
  );
}

function Recovery() {
  const draft = useStore((s) => s.drafts[0]);
  if (!draft) return null;
  return (
    <div className="banner" role="alert">
      <span className="flex-1">Unsaved text from “{title(draft.path)}” was recovered ({ago(draft.updated)}).</span>
      <button className="btn" onClick={() => void resolveDraft(draft, false)}>Discard</button>
      <button className="btn primary" onClick={() => void resolveDraft(draft, true)}>Restore</button>
    </div>
  );
}

function Toast() {
  const toast = useStore((s) => s.toast);
  const [shown, setShown] = useState(false);
  useEffect(() => {
    if (!toast) return;
    setShown(true);
    const t = setTimeout(() => setShown(false), toast.action ? 8000 : 3200);
    return () => clearTimeout(t);
  }, [toast]);
  if (!shown || !toast) return null;
  const { action } = toast;
  return (
    <div className="toast" role="status">
      {toast.text}
      {action && <button onClick={() => { setShown(false); action.run(); }}>{action.label}</button>}
    </div>
  );
}

export function App() {
  const ready = useStore((s) => s.ready);
  const overlay = useStore((s) => s.overlay);
  const [typing, setTyping] = useState(false);
  const zen = useStore((s) => s.settings.zen);
  useTheme();
  useEffect(() => {
    void boot();
    const flush = () => void autoFlush();
    const visibility = () => (document.hidden ? flush() : void syncExternal());
    // Follow the on-screen keyboard so the toolbar stays above it.
    const viewport = () => {
      if (!visualViewport || innerWidth >= 760) return document.documentElement.style.removeProperty("--vvh");
      const keyboard = innerHeight - visualViewport.height > 140;
      // With the keyboard closed iOS reports the height without the safe areas; let CSS size the app then.
      if (keyboard) document.documentElement.style.setProperty("--vvh", `${visualViewport.height}px`);
      else document.documentElement.style.removeProperty("--vvh");
      setTyping(keyboard);
    };
    const over = (e: DragEvent) => e.dataTransfer?.types.includes("Files") && e.preventDefault();
    const drop = (e: DragEvent) => {
      if (backend.native || !e.dataTransfer?.files.length) return;
      e.preventDefault();
      void importList([...e.dataTransfer.files]);
    };
    addEventListener("keydown", shortcuts, true);
    // Pinch (ctrl+wheel on Windows and Linux, gesture events on macOS) must not scale the interface.
    const noPageZoom = (e: Event) => (e.type !== "wheel" || (e as WheelEvent).ctrlKey) && e.preventDefault();
    for (const type of ["wheel", "gesturestart", "gesturechange"]) addEventListener(type, noPageZoom, { passive: false });
    addEventListener("blur", flush);
    addEventListener("pagehide", flush);
    addEventListener("focus", visibility);
    document.addEventListener("visibilitychange", visibility);
    addEventListener("dragover", over);
    addEventListener("drop", drop);
    visualViewport?.addEventListener("resize", viewport);
    return () => {
      removeEventListener("keydown", shortcuts, true);
      for (const type of ["wheel", "gesturestart", "gesturechange"]) removeEventListener(type, noPageZoom);
      removeEventListener("blur", flush);
      removeEventListener("pagehide", flush);
      removeEventListener("focus", visibility);
      document.removeEventListener("visibilitychange", visibility);
      removeEventListener("dragover", over);
      removeEventListener("drop", drop);
      visualViewport?.removeEventListener("resize", viewport);
    };
  }, []);

  if (!ready) return <div className="app"><div className="empty"><Logo className="hero" /><p>Opening your pages…</p></div></div>;
  return (
    <div className={`app ${typing ? "typing" : ""} ${zen ? "zen" : ""}`}>
      <Sidebar />
      <main className="main">
        <Header />
        <Recovery />
        <Workspace />
        <Status />
        <MobileBar />
      </main>
      {overlay === "palette" && <Palette />}
      {overlay === "settings" && <Settings />}
      {overlay === "shortcuts" && <Shortcuts />}
      {overlay === "history" && <History />}
      {overlay === "ai" && <AiDialog />}
      <Dialogs />
      <Toast />
    </div>
  );
}
