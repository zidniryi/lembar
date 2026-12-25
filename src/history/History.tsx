import { useEffect, useState } from "react";
import { backend, type Version } from "../native/backend";
import { ago, decode, encode, title } from "../lib/text";
import { fail, replaceText, save, set, toast, useStore } from "../workspace/store";
import { Modal } from "../ui";

export function History() {
  const path = useStore((s) => s.active);
  const doc = useStore((s) => (s.active ? s.docs[s.active] : undefined));
  const [versions, setVersions] = useState<Version[] | null>(null);
  const [picked, setPicked] = useState<{ id: number; text: string } | null>(null);
  const close = () => set({ overlay: null });

  const choose = (id: number) => backend.historyGet(id).then((raw) => setPicked({ id, text: decode(raw).text }), fail);
  useEffect(() => {
    if (!path) return;
    backend.historyList(path).then((v) => {
      setVersions(v);
      if (v[0]) void choose(v[0].id);
    }, fail);
  }, [path]);

  if (!path || !doc) return null;
  const restore = async () => {
    if (!picked) return;
    // Keep what is on screen as its own version first, so restoring is reversible.
    await backend.historyAdd(path, encode(doc.text, doc.format)).catch(fail);
    replaceText(path, picked.text);
    await save(path);
    close();
    toast("Version restored");
  };

  return (
    <Modal title={`History of ${title(path)}`} onClose={close} wide>
      <div className="flex flex-1 min-h-0">
        <div className="sheet-body" style={{ width: 190, borderRight: "1px solid var(--line)", padding: 8 }}>
          {versions?.length === 0 && <p>No earlier versions yet. They are kept as you save.</p>}
          {versions?.map((v) => (
            <button key={v.id} className={`row ${picked?.id === v.id ? "on" : ""}`} onClick={() => void choose(v.id)}>
              <span>{ago(v.created)}</span>
              <small>{v.size.toLocaleString()} ch</small>
            </button>
          ))}
        </div>
        <pre className="sheet-body flex-1 m-0 whitespace-pre-wrap" style={{ font: "12.5px/1.6 var(--mono)" }}>{picked?.text}</pre>
      </div>
      <div className="sheet-head" style={{ justifyContent: "flex-end", gap: 8, borderTop: "1px solid var(--line)", borderBottom: 0 }}>
        <button className="btn" onClick={close}>Close</button>
        <button className="btn primary" disabled={!picked} onClick={() => void restore()}>Restore this version</button>
      </div>
    </Modal>
  );
}
