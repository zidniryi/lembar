import { useEffect, useLayoutEffect, useRef, useState, useSyncExternalStore, type ReactNode } from "react";
import { X } from "lucide-react";

export function Modal({ title, onClose, wide, children }: { title?: string; onClose: () => void; wide?: boolean; children: ReactNode }) {
  const box = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const before = document.activeElement as HTMLElement | null;
    if (!box.current?.contains(document.activeElement)) box.current?.focus();
    return () => before?.focus();
  }, []);
  return (
    <div className="veil" onMouseDown={(e) => e.target === e.currentTarget && onClose()}>
      <div ref={box} tabIndex={-1} role="dialog" aria-modal="true" aria-label={title} className={`sheet-modal ${wide ? "wide" : ""}`} onKeyDown={(e) => e.key === "Escape" && onClose()}>
        {title && (
          <div className="sheet-head">
            <h3>{title}</h3>
            <button className="icon-btn" onClick={onClose} aria-label="Close"><X size={16} /></button>
          </div>
        )}
        {children}
      </div>
    </div>
  );
}

/* Prompt, confirm and pick dialogs that resolve like window.prompt, without the browser chrome. */
type Ask =
  | { kind: "prompt"; title: string; value: string; done: (v: string | null) => void }
  | { kind: "confirm"; title: string; body: string; action: string; done: (v: boolean) => void }
  | { kind: "pick"; title: string; options: { value: string; label: string }[]; done: (v: string | null) => void };

let ask: Ask | null = null;
const subs = new Set<() => void>();
const show = (next: Ask | null) => {
  ask = next;
  subs.forEach((f) => f());
};

export const promptText = (title: string, value = "") => new Promise<string | null>((done) => show({ kind: "prompt", title, value, done }));
export const confirmAction = (title: string, body: string, action: string) => new Promise<boolean>((done) => show({ kind: "confirm", title, body, action, done }));
export const pickOne = (title: string, options: { value: string; label: string }[]) => new Promise<string | null>((done) => show({ kind: "pick", title, options, done }));

export function Dialogs() {
  const current = useSyncExternalStore((f) => (subs.add(f), () => subs.delete(f)), () => ask);
  if (!current) return null;
  const close = (value: any) => {
    show(null);
    (current.done as (v: unknown) => void)(value);
  };
  const cancel = () => close(current.kind === "confirm" ? false : null);
  return (
    <Modal title={current.title} onClose={cancel}>
      <div className="sheet-body">
        {current.kind === "prompt" && (
          <form onSubmit={(e) => {
            e.preventDefault();
            const v = new FormData(e.currentTarget).get("v")?.toString().trim();
            close(v || null);
          }}>
            <input name="v" className="field" defaultValue={current.value} autoFocus onFocus={(e) => e.target.select()} aria-label={current.title} />
            <div className="flex justify-end gap-2 pt-3">
              <button type="button" className="btn" onClick={cancel}>Cancel</button>
              <button className="btn primary">Save</button>
            </div>
          </form>
        )}
        {current.kind === "confirm" && (
          <>
            <p style={{ marginTop: 0 }}>{current.body}</p>
            <div className="flex justify-end gap-2">
              <button className="btn" onClick={cancel} autoFocus>Cancel</button>
              <button className="btn primary" onClick={() => close(true)}>{current.action}</button>
            </div>
          </>
        )}
        {current.kind === "pick" && current.options.map((o) => (
          <button key={o.value} className="row" onClick={() => close(o.value)}><span>{o.label}</span></button>
        ))}
      </div>
    </Modal>
  );
}

export interface MenuItem { label: string; run: () => void; danger?: boolean }
export type MenuState = { x: number; y: number; items: (MenuItem | null)[] } | null;

export function useMenu() {
  const [menu, setMenu] = useState<MenuState>(null);
  const openMenu = (e: React.MouseEvent, items: (MenuItem | null)[]) => {
    e.preventDefault();
    e.stopPropagation();
    const r = e.currentTarget.getBoundingClientRect();
    setMenu({ x: e.clientX || r.left, y: e.clientY || r.bottom, items });
  };
  return { openMenu, menu: menu && <Menu {...menu} onClose={() => setMenu(null)} /> };
}

function Menu({ x, y, items, onClose }: NonNullable<MenuState> & { onClose: () => void }) {
  const ref = useRef<HTMLDivElement>(null);
  const [pos, setPos] = useState({ left: x, top: y });
  useLayoutEffect(() => {
    const r = ref.current!.getBoundingClientRect();
    setPos({ left: Math.max(8, Math.min(x, innerWidth - r.width - 8)), top: Math.max(8, Math.min(y, innerHeight - r.height - 8)) });
    ref.current!.querySelector("button")?.focus();
  }, [x, y]);
  useEffect(() => {
    const away = (e: Event) => !ref.current?.contains(e.target as globalThis.Node) && onClose();
    addEventListener("pointerdown", away, true);
    addEventListener("resize", onClose);
    return () => {
      removeEventListener("pointerdown", away, true);
      removeEventListener("resize", onClose);
    };
  }, []);
  const keys = (e: React.KeyboardEvent) => {
    if (e.key === "Escape") return onClose();
    if (e.key !== "ArrowDown" && e.key !== "ArrowUp") return;
    e.preventDefault();
    const all = [...ref.current!.querySelectorAll("button")];
    const i = all.indexOf(document.activeElement as HTMLButtonElement);
    all[(i + (e.key === "ArrowDown" ? 1 : -1) + all.length) % all.length]?.focus();
  };
  return (
    <div ref={ref} className="menu" role="menu" style={pos} onKeyDown={keys}>
      {items.map((item, i) =>
        item ? (
          <button key={i} role="menuitem" className={item.danger ? "danger" : ""} onClick={() => { onClose(); item.run(); }}>{item.label}</button>
        ) : (
          <hr key={i} />
        ),
      )}
    </div>
  );
}
