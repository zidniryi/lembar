import { useEffect, useMemo, useState } from "react";
import { Logo } from "../ui/Logo";
import { ChevronRight, Download, FileInput, FilePlus2, FileText, FolderOpen, MoreHorizontal, Pin, Settings as Gear, Star, Sparkles } from "lucide-react";
import { backend, type Hit, type Node, type Tag } from "../native/backend";
import { basename, title } from "../lib/text";
import { fail, importFiles, newDocument, open, openFiles, openGraph, openWorkspace, set, targetDir, useStore } from "../workspace/store";
import { outline } from "../reader/markdown";
import { useMenu, type MenuItem } from "../ui";
import { fileMenu, folderMenu, newFolder } from "./actions";

type OpenMenu = (e: React.MouseEvent, items: (MenuItem | null)[]) => void;

function FileRow({ path, openMenu, depth = 0, icon }: { path: string; openMenu: OpenMenu; depth?: number; icon?: React.ReactNode }) {
  const on = useStore((s) => s.active === path);
  return (
    <div className={`row ${on ? "on" : ""}`} style={{ paddingLeft: 8 + depth * 14 }} onContextMenu={(e) => openMenu(e, fileMenu(path))}>
      {icon ?? <FileText size={14} />}
      <button className="flex-1 min-w-0 text-left" onClick={() => void open(path)} title={path}>
        <span className="block truncate">{title(path)}</span>
      </button>
      <button className="more opacity-40 hover:opacity-100 focus-visible:opacity-100" aria-label={`Actions for ${title(path)}`} onClick={(e) => openMenu(e, fileMenu(path))}>
        <MoreHorizontal size={14} />
      </button>
    </div>
  );
}

function Tree({ nodes, depth, openMenu }: { nodes: Node[]; depth: number; openMenu: OpenMenu }) {
  return <>{nodes.map((n) => (n.dir ? <Folder key={n.path} node={n} depth={depth} openMenu={openMenu} /> : <FileRow key={n.path} path={n.path} depth={depth} openMenu={openMenu} />))}</>;
}

function Folder({ node, depth, openMenu }: { node: Node; depth: number; openMenu: OpenMenu }) {
  const [expanded, setExpanded] = useState(false);
  return (
    <>
      <div className="row" style={{ paddingLeft: 8 + depth * 14 }} onContextMenu={(e) => openMenu(e, folderMenu(node.path, false))}>
        <ChevronRight size={14} style={{ transform: expanded ? "rotate(90deg)" : "none", transition: "transform .15s" }} />
        <button className="flex-1 min-w-0 text-left" aria-expanded={expanded} onClick={() => setExpanded(!expanded)}>
          <span className="block truncate">{node.name}</span>
        </button>
        <button className="opacity-40 hover:opacity-100" aria-label={`Actions for ${node.name}`} onClick={(e) => openMenu(e, folderMenu(node.path, false))}>
          <MoreHorizontal size={14} />
        </button>
      </div>
      {expanded && <Tree nodes={node.children} depth={depth + 1} openMenu={openMenu} />}
    </>
  );
}

function Files({ openMenu }: { openMenu: OpenMenu }) {
  const { pinned, favorites, recents, workspaces, trees } = useStore((s) => s);
  const group = (label: string, paths: string[], icon?: React.ReactNode) =>
    paths.length > 0 && (
      <>
        <div className="section">{label}</div>
        {paths.map((p) => <FileRow key={p} path={p} openMenu={openMenu} icon={icon} />)}
      </>
    );
  return (
    <>
      {group("Pinned", pinned, <Pin size={14} />)}
      {group("Favorites", favorites, <Star size={14} />)}
      {group("Recent", recents.filter((p) => !pinned.includes(p) && !favorites.includes(p)).slice(0, 4))}
      {workspaces.map((root) => (
        <div key={root} onContextMenu={(e) => openMenu(e, folderMenu(root, true))}>
          <div className="section">
            <span title={root}>{basename(root)}</span>
            <button className="icon-btn" aria-label={`Actions for ${basename(root)}`} onClick={(e) => openMenu(e, folderMenu(root, true))}>
              <MoreHorizontal size={14} />
            </button>
          </div>
          <Tree nodes={trees[root] ?? []} depth={0} openMenu={openMenu} />
          {trees[root]?.length === 0 && <div className="row">Nothing written here yet.</div>}
        </div>
      ))}
    </>
  );
}

function Marked({ text, query }: { text: string; query: string }) {
  const i = text.toLowerCase().indexOf(query.toLowerCase());
  if (i < 0) return <>{text}</>;
  const start = Math.max(0, i - 30);
  return <>{start > 0 && "…"}{text.slice(start, i)}<mark>{text.slice(i, i + query.length)}</mark>{text.slice(i + query.length)}</>;
}

function Search() {
  const [query, setQuery] = useState("");
  const [hits, setHits] = useState<Hit[] | null>(null);
  useEffect(() => {
    if (query.trim().length < 2) return setHits(null);
    let live = true;
    const t = setTimeout(() => backend.search(query.trim()).then((h) => live && setHits(h), fail), 180);
    return () => {
      live = false;
      clearTimeout(t);
    };
  }, [query]);
  return (
    <>
      <input className="field" style={{ margin: "4px 0 8px" }} placeholder="Search all documents" aria-label="Search all documents" value={query} onChange={(e) => setQuery(e.target.value)} autoFocus />
      {hits?.length === 0 && <div className="row">No match for “{query}”.</div>}
      {hits?.map((h, i) => (
        <button key={i} className="hit" onClick={() => void open(h.path, h.line)}>
          <b>{title(h.path)}</b>
          <small>{h.line ? <><span>{h.line} · </span><Marked text={h.text} query={query.trim()} /></> : "Name matches"}</small>
        </button>
      ))}
    </>
  );
}

function Outline() {
  const text = useStore((s) => (s.active ? s.docs[s.active]?.text : undefined));
  const headings = useMemo(() => outline(text ?? ""), [text]);
  if (!headings.length) return <div className="row">Headings will appear here.</div>;
  return (
    <>
      {headings.map((h) => (
        <button key={h.line} className="row" style={{ paddingLeft: 8 + (h.level - 1) * 13 }} onClick={() => {
          set({ jump: { line: h.line, n: Date.now() } });
          if (window.innerWidth < 760) set({ sidebar: false });
        }}>
          <span>{h.text}</span>
        </button>
      ))}
    </>
  );
}

function Tags({ openMenu }: { openMenu: OpenMenu }) {
  const trees = useStore((s) => s.trees);
  // Tags are read from disk, so look again whenever the open note has been saved.
  const saved = useStore((s) => (s.active ? s.docs[s.active]?.saved : undefined));
  const [tags, setTags] = useState<Tag[] | null>(null);
  const [shown, setShown] = useState<string | null>(null);
  useEffect(() => {
    let live = true;
    backend.tags().then((t) => live && setTags(t), fail);
    return () => {
      live = false;
    };
  }, [trees, saved]);
  if (!tags) return null;
  if (!tags.length) return <div className="row">Write #tag in a note to group it here.</div>;
  return (
    <>
      {tags.map((t) => (
        <div key={t.tag}>
          <button className="row" aria-expanded={shown === t.tag} onClick={() => setShown(shown === t.tag ? null : t.tag)}>
            <ChevronRight size={14} style={{ transform: shown === t.tag ? "rotate(90deg)" : "none", transition: "transform .15s" }} />
            <span>#{t.tag}</span>
            <span style={{ flex: "none", opacity: 0.5 }}>{t.paths.length}</span>
          </button>
          {shown === t.tag && t.paths.map((p) => <FileRow key={p} path={p} openMenu={openMenu} depth={1} />)}
        </div>
      ))}
    </>
  );
}

export function Sidebar() {
  const { sidebar, sidebarWidth, panel, mobile } = useStore((s) => s);
  const { openMenu, menu } = useMenu();
  const [dragging, setDragging] = useState(false);

  const resize = (e: React.PointerEvent<HTMLDivElement>) => {
    if (!dragging) return;
    set({ sidebarWidth: Math.min(460, Math.max(260, e.clientX)) });
  };

  return (
    <aside className={`side ${sidebar ? "" : "closed"} ${dragging ? "dragging" : ""}`} style={{ width: Math.max(260, sidebarWidth) }} aria-label="Library">
      <div className="brand">
        <Logo />
        <span className="flex-1 min-w-0"><b>Lembar</b></span>
        <button className="icon-btn" aria-label="New document" title="New document (Ctrl N)" onClick={() => void newDocument()}><FilePlus2 size={16} /></button>
        <button className="icon-btn" aria-label="Open file" title="Open file (Ctrl O)" onClick={() => void openFiles()}><FileInput size={16} /></button>
        {!mobile && <button className="icon-btn" aria-label="Open folder" title="Open folder" onClick={() => void openWorkspace()}><FolderOpen size={16} /></button>}
        <button className="icon-btn" aria-label="Import documents" title="Import documents" onClick={importFiles}><Download size={16} /></button>
      </div>
      <div className="tabs-mini" role="tablist">
        {(["files", "search", "outline", "tags"] as const).map((p) => (
          <button key={p} role="tab" aria-selected={panel === p} onClick={() => set({ panel: p })}>
            {{ files: "Library", search: "Search", outline: "Outline", tags: "Tags" }[p]}
          </button>
        ))}
        <button aria-label="Graph view" title="Graph view (Ctrl Alt G)" onClick={openGraph}>Graph</button>
      </div>
      <div className="side-scroll">
        {panel === "files" ? <Files openMenu={openMenu} /> : panel === "search" ? <Search /> : panel === "tags" ? <Tags openMenu={openMenu} /> : <Outline />}
      </div>
      <div className="flex justify-between p-2">
        <button className="row" style={{ width: "auto" }} onClick={() => set({ overlay: "settings" })}><Gear size={14} /> Settings</button>
        <button className="row" style={{ width: "auto" }} onClick={() => set({ overlay: "ai" })}><Sparkles size={14} /> AI</button>
        <button className="row" style={{ width: "auto" }} onClick={() => targetDir() && void newFolder(targetDir()!)}>New folder</button>
      </div>
      <div className="resizer" role="separator" aria-orientation="vertical"
        onPointerDown={(e) => { e.currentTarget.setPointerCapture(e.pointerId); setDragging(true); }}
        onPointerMove={resize}
        onPointerUp={() => setDragging(false)} />
      {menu}
    </aside>
  );
}
