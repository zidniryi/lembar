import { EditorSelection, type StateCommand } from "@codemirror/state";

/** Toggle an inline mark such as ** around each selection. */
export const wrap = (mark: string): StateCommand => ({ state, dispatch }) => {
  const n = mark.length;
  dispatch(state.update(state.changeByRange((r) => {
    const around = state.sliceDoc(r.from - n, r.from) === mark && state.sliceDoc(r.to, r.to + n) === mark;
    if (around) {
      return {
        changes: [{ from: r.from - n, to: r.from }, { from: r.to, to: r.to + n }],
        range: EditorSelection.range(r.from - n, r.to - n),
      };
    }
    return {
      changes: [{ from: r.from, insert: mark }, { from: r.to, insert: mark }],
      range: EditorSelection.range(r.from + n, r.to + n),
    };
  }), { scrollIntoView: true, userEvent: "input.format" }));
  return true;
};

const BLOCK = /^(\s*)(#{1,6}\s+|>\s?|[-*+]\s+\[[ xX]\]\s+|[-*+]\s+|\d+\.\s+)?/;

/** Set or clear the block prefix (heading, list, quote, task) of the selected lines. */
export const linePrefix = (prefix: string): StateCommand => ({ state, dispatch }) => {
  const numbers = new Set<number>();
  for (const r of state.selection.ranges) {
    for (let l = state.doc.lineAt(r.from).number; l <= state.doc.lineAt(r.to).number; l++) numbers.add(l);
  }
  const lines = [...numbers].map((n) => state.doc.line(n));
  const ordered = prefix === "1. ";
  const same = (old: string) => (ordered ? /^\d+\.\s+$/.test(old) : old === prefix);
  const clear = lines.every((l) => same(BLOCK.exec(l.text)![2] ?? ""));
  const changes = lines.map((l, i) => {
    const m = BLOCK.exec(l.text)!;
    const from = l.from + m[1].length;
    return { from, to: from + (m[2]?.length ?? 0), insert: clear ? "" : ordered ? `${i + 1}. ` : prefix };
  });
  const set = state.changes(changes);
  dispatch(state.update({ changes: set, selection: state.selection.map(set, 1), scrollIntoView: true, userEvent: "input.format" }));
  return true;
};

export const insertLink: StateCommand = ({ state, dispatch }) => {
  dispatch(state.update(state.changeByRange((r) => {
    const label = state.sliceDoc(r.from, r.to) || "link";
    const insert = `[${label}](https://)`;
    const url = r.from + label.length + 3;
    return { changes: { from: r.from, to: r.to, insert }, range: EditorSelection.range(url, url + 8) };
  }), { scrollIntoView: true, userEvent: "input.format" }));
  return true;
};

export const insertBlock = (block: string, cursor: number): StateCommand => ({ state, dispatch }) => {
  const line = state.doc.lineAt(state.selection.main.head);
  const lead = line.length ? "\n\n" : "";
  dispatch(state.update({
    changes: { from: line.to, insert: lead + block },
    selection: { anchor: line.to + lead.length + cursor },
    scrollIntoView: true,
    userEvent: "input.format",
  }));
  return true;
};

export const formats = {
  bold: wrap("**"),
  italic: wrap("*"),
  strike: wrap("~~"),
  code: wrap("`"),
  link: insertLink,
  h1: linePrefix("# "),
  h2: linePrefix("## "),
  h3: linePrefix("### "),
  bullet: linePrefix("- "),
  numbered: linePrefix("1. "),
  task: linePrefix("- [ ] "),
  quote: linePrefix("> "),
  fence: insertBlock("```\n\n```", 4),
  table: insertBlock("| Column | Column |\n| --- | --- |\n|  |  |", 2),
};
export type Format = keyof typeof formats;
