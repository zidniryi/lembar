import { set } from "../workspace/store";
import { Modal } from "../ui";
import { isMac } from "../palette/commands";

const GROUPS: [string, [string, string][]][] = [
  ["Documents", [
    ["Command palette and quick open", "Ctrl P"], ["New document", "Ctrl N"], ["Open file", "Ctrl O"],
    ["Save and keep a version", "Ctrl S"], ["Close tab", "Ctrl W"], ["Next tab", "Ctrl Tab"],
  ]],
  ["Views and modes", [
    ["Switch between reading and writing", "Ctrl E"], ["Focus mode", "Ctrl Shift D"], ["Zen mode", "Ctrl Alt Z"], ["Graph view", "Ctrl Alt G"], ["Zoom in, out, fit (graph)", "Ctrl + - 0"], ["Follow a [[link]] in the editor", "Ctrl click"],
    ["Show or hide sidebar", "Ctrl \\"], ["Settings", "Ctrl ,"], ["This list", "Ctrl /"],
  ]],
  ["Writing", [
    ["Bold", "Ctrl B"], ["Italic", "Ctrl I"], ["Link", "Ctrl K"], ["Strikethrough", "Ctrl Shift X"], ["Inline code", "Ctrl Shift C"],
    ["Heading 1, 2, 3", "Ctrl 1-3"], ["Numbered list", "Ctrl Shift 7"], ["Bulleted list", "Ctrl Shift 8"], ["Task list", "Ctrl Shift 9"],
    ["Find and replace", "Ctrl F"], ["Search all documents", "Ctrl Shift F"], ["Undo", "Ctrl Z"],
  ]],
];

export function Shortcuts() {
  return (
    <Modal title="Keyboard shortcuts" onClose={() => set({ overlay: null })}>
      <div className="sheet-body">
        <p style={{ marginTop: 0, color: "var(--ink-2)" }}>Inside the editor, open this list with {isMac ? "⌘ ⇧ /" : "Ctrl Shift /"}.</p>
        {GROUPS.map(([name, rows]) => (
          <section key={name}>
            <div className="section">{name}</div>
            <table className="keys">
              <tbody>
                {rows.map(([label, keys]) => (
                  <tr key={label}>
                    <td>{label}</td>
                    <td><kbd>{isMac ? keys.replace("Ctrl", "⌘").replace("Shift", "⇧") : keys}</kbd></td>
                  </tr>
                ))}
              </tbody>
            </table>
          </section>
        ))}
      </div>
    </Modal>
  );
}
