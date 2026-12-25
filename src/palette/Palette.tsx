import { useEffect, useMemo, useRef, useState } from "react";
import type { Node } from "../native/backend";
import { fuzzy, title } from "../lib/text";
import { getState, open, set } from "../workspace/store";
import { Modal } from "../ui";
import { commands } from "./commands";

function files(nodes: Node[], out: string[]) {
  for (const n of nodes) n.dir ? files(n.children, out) : out.push(n.path);
  return out;
}

export function Palette() {
  const [query, setQuery] = useState("");
  const [index, setIndex] = useState(0);
  const list = useRef<HTMLDivElement>(null);
  const items = useMemo(() => {
    const s = getState();
    const paths = new Set([...s.recents, ...Object.values(s.trees).flatMap((t) => files(t, []))]);
    return [
      ...commands().map((c) => ({ label: c.label, hint: c.hint ?? "", run: c.run })),
      ...[...paths].map((p) => ({ label: title(p), hint: "Document", run: () => open(p) as unknown })),
    ];
  }, []);
  const shown = items
    .map((item) => ({ item, score: fuzzy(query, item.label) }))
    .filter((x) => x.score >= 0)
    .sort((a, b) => b.score - a.score)
    .slice(0, 40)
    .map((x) => x.item);

  useEffect(() => {
    list.current?.children[index]?.scrollIntoView({ block: "nearest" });
  }, [index]);

  const run = (i: number) => {
    const item = shown[i];
    if (!item) return;
    set({ overlay: null });
    setTimeout(() => void item.run(), 0);
  };
  const keys = (e: React.KeyboardEvent) => {
    if (e.key === "ArrowDown" || e.key === "ArrowUp") {
      e.preventDefault();
      setIndex((index + (e.key === "ArrowDown" ? 1 : -1) + shown.length) % (shown.length || 1));
    } else if (e.key === "Enter") run(index);
  };

  return (
    <Modal onClose={() => set({ overlay: null })}>
      <input className="pal-input" autoFocus placeholder="Type a command or document name" aria-label="Command palette" value={query}
        onChange={(e) => { setQuery(e.target.value); setIndex(0); }} onKeyDown={keys} />
      <div ref={list} className="pal-list" role="listbox">
        {shown.map((item, i) => (
          <button key={i} role="option" aria-selected={i === index} className="pal-item" onClick={() => run(i)} onMouseMove={() => setIndex(i)}>
            {item.label}
            <small>{item.hint}</small>
          </button>
        ))}
        {!shown.length && <div className="pal-item">Nothing matches.</div>}
      </div>
    </Modal>
  );
}
