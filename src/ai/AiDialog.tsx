import { useEffect, useState } from "react";
import { exported } from "../export/export";
import { allDocuments } from "../graph/documents";
import { title } from "../lib/text";
import { backend } from "../native/backend";
import { fail, getState, set, toast, useStore } from "../workspace/store";
import { Modal } from "../ui";
import { linkedPaths, toContext, tokens } from "./context";

export function AiDialog() {
  const active = useStore((s) => (s.graphActive ? null : s.active));
  const [withLinks, setWithLinks] = useState(true);
  const [context, setContext] = useState({ text: "", count: 0 });
  const [exe, setExe] = useState("");

  useEffect(() => {
    backend.appPath().then(setExe, () => setExe(""));
  }, []);

  useEffect(() => {
    if (!active) return;
    let stale = false;
    // Open documents may hold text that is not saved yet, so prefer it.
    const read = async (path: string) => getState().docs[path]?.text ?? (await backend.readFile(path)).content;
    (async () => {
      const text = await read(active);
      const linked = withLinks ? linkedPaths(active, text, allDocuments()) : [];
      const others = await Promise.all(linked.map(async (path) => ({ path, text: await read(path).catch(() => "") })));
      const docs = [{ path: active, text }, ...others];
      if (!stale) setContext({ text: toContext(docs), count: docs.length });
    })().catch(fail);
    return () => {
      stale = true;
    };
  }, [active, withLinks]);

  const copy = (text: string) => navigator.clipboard.writeText(text).then(() => toast("Copied"), fail);
  const command = `claude mcp add --scope user lembar -- "${exe}" --mcp`;
  const config = JSON.stringify({ mcpServers: { lembar: { command: exe, args: ["--mcp"] } } }, null, 2);

  return (
    <Modal title="AI" onClose={() => set({ overlay: null })}>
      <div className="sheet-body ai">
        <h4>Export for AI</h4>
        {active ? (
          <>
            <p><b>{title(active)}</b>, packed so a model can tell the documents apart.</p>
            <label className="check">
              <input type="checkbox" checked={withLinks} onChange={(e) => setWithLinks(e.target.checked)} /> Include notes it links to
            </label>
            <p className="quiet">{context.count} {context.count === 1 ? "document" : "documents"}, about {tokens(context.text).toLocaleString()} tokens</p>
            <div className="actions">
              <button className="btn primary" disabled={!context.text} onClick={() => copy(context.text)}>Copy</button>
              <button className="btn" disabled={!context.text} onClick={() => backend.exportFile(`${title(active)}.context.md`, context.text).then((p) => p && exported("Saved", `${title(active)}.context.md`, context.text), fail)}>Save as file…</button>
            </div>
          </>
        ) : (
          <p className="quiet">Open a document to export it.</p>
        )}

        <h4>Connect an agent (MCP)</h4>
        {exe ? (
          <>
            <p>Claude Code and other agents can search and read the folders opened here. Read only: they can't change your notes.</p>
            <pre>{command}</pre>
            <div className="actions">
              <button className="btn" onClick={() => copy(command)}>Copy command for Claude Code</button>
              <button className="btn" onClick={() => copy(config)}>Copy JSON for other agents</button>
            </div>
            <p className="quiet">What an agent reads is sent to its model provider. Keep passwords and keys out of these folders.</p>
          </>
        ) : (
          <p className="quiet">Available in the desktop app.</p>
        )}
      </div>
    </Modal>
  );
}
