import { Command, MoreHorizontal, PanelLeft, Sparkles, X } from "lucide-react";
import { title } from "../lib/text";
import { closeGraph, closeTab, open, openGraph, set, useStore, type Mode } from "../workspace/store";
import { commands, setMode } from "../palette/commands";
import { useMenu } from "../ui";

const MODES: [Mode, string][] = [["write", "Write"], ["source", "Source"], ["split", "Split"], ["read", "Read"]];

export function Header() {
  const { tabs, active, docs, mode, sidebar, favorites, graphTab, graphActive } = useStore((s) => s);
  const { openMenu, menu } = useMenu();
  const more = (e: React.MouseEvent) => {
    const wanted = [/^Find/, /history/, /Export/, /Share/, /for AI/, /favorites/, /[Pp]in document/, /Rename/, /focus/];
    openMenu(e, commands().filter((c) => wanted.some((w) => w.test(c.label))).map((c) => ({ label: c.label, run: () => void c.run() })));
  };
  return (
    <header className="top">
      <button className="icon-btn" aria-label="Toggle sidebar" aria-pressed={sidebar} onClick={() => set({ sidebar: !sidebar })}><PanelLeft size={16} /></button>
      <nav className="tabs" aria-label="Open documents">
        {tabs.map((p) => (
          <div key={p} className={`tab ${p === active && !graphActive ? "on" : ""}`} onAuxClick={(e) => e.button === 1 && void closeTab(p)}>
            <button onClick={() => void open(p)} title={p}>{title(p)}</button>
            {docs[p] && docs[p].text !== docs[p].saved && <i className="dirty" title="Not saved yet" />}
            <button className="x" aria-label={`Close ${title(p)}`} onClick={() => void closeTab(p)}><X size={12} /></button>
          </div>
        ))}
        {graphTab && (
          <div className={`tab ${graphActive ? "on" : ""}`} onAuxClick={(e) => e.button === 1 && closeGraph()}>
            <button onClick={openGraph}>Graph</button>
            <button className="x" aria-label="Close graph" onClick={closeGraph}><X size={12} /></button>
          </div>
        )}
      </nav>
      {active && !graphActive && (
        <div className="modes" role="group" aria-label="View">
          {MODES.map(([m, label]) => (
            <button key={m} className={m === "split" || m === "source" ? "wide-only" : ""} aria-pressed={mode === m} onClick={() => setMode(m)}>{label}</button>
          ))}
        </div>
      )}
      <button className="btn ai-btn" title="Export this document for AI, or connect an agent" onClick={() => set({ overlay: "ai" })}><Sparkles size={14} /> <span>Export for AI</span></button>
      <button className="icon-btn" aria-label="Command palette" title="Command palette (Ctrl P)" onClick={() => set({ overlay: "palette" })}><Command size={15} /></button>
      {active && !graphActive && <button className="icon-btn" aria-label="Document actions" data-favorite={favorites.includes(active)} onClick={more}><MoreHorizontal size={17} /></button>}
      {menu}
    </header>
  );
}
