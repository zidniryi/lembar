/** "Write" mode: Markdown marks hide until the cursor reaches them. The text itself is never rewritten. */
import { syntaxTree } from "@codemirror/language";
import { StateField, type EditorState, type Range } from "@codemirror/state";
import { Decoration, EditorView, ViewPlugin, WidgetType, type DecorationSet, type ViewUpdate } from "@codemirror/view";
import { render } from "../reader/markdown";
import { WIKI } from "../graph/links";
import { openWiki } from "../graph/documents";
import { loadImage, loadMedia } from "../reader/Reader";
import { extension } from "../lib/media";

const touches = (state: EditorState, from: number, to: number) =>
  state.selection.ranges.some((r) => r.to >= from && r.from <= to);
const lineTouched = (state: EditorState, pos: number) => {
  const line = state.doc.lineAt(pos);
  return touches(state, line.from, line.to);
};

class Bullet extends WidgetType {
  toDOM() {
    const el = document.createElement("span");
    el.className = "cm-bullet";
    el.textContent = "•";
    return el;
  }
}
class Rule extends WidgetType {
  toDOM() {
    const el = document.createElement("span");
    el.className = "cm-rule";
    return el;
  }
}
class Task extends WidgetType {
  constructor(readonly done: boolean, readonly from: number) { super(); }
  eq(o: Task) { return o.done === this.done && o.from === this.from; }
  toDOM(view: EditorView) {
    const el = document.createElement("input");
    el.type = "checkbox";
    el.className = "cm-task";
    el.checked = this.done;
    el.setAttribute("aria-label", "Task");
    el.onmousedown = (e) => e.preventDefault();
    el.onclick = () => view.dispatch({ changes: { from: this.from + 1, to: this.from + 2, insert: this.done ? " " : "x" } });
    return el;
  }
  ignoreEvent() { return true; }
}
class Picture extends WidgetType {
  constructor(readonly doc: string, readonly src: string, readonly alt: string) { super(); }
  eq(o: Picture) { return o.src === this.src && o.doc === this.doc && o.alt === this.alt; }
  toDOM(view: EditorView) {
    const kind = extension(this.src);
    if (kind === "video" || kind === "audio") {
      const player = document.createElement(kind);
      player.className = "cm-img";
      player.controls = true;
      player.preload = "metadata";
      player.onloadedmetadata = () => view.requestMeasure();
      loadMedia(this.doc, this.src).then((u) => (player.src = u), () => (player.title = `Unavailable: ${this.src}`));
      return player;
    }
    const el = document.createElement("img");
    el.className = "cm-img";
    el.alt = this.alt;
    el.onload = () => view.requestMeasure();
    loadImage(this.doc, this.src).then((u) => (el.src = u), () => (el.alt = `Image unavailable: ${this.src}`));
    return el;
  }
}
class Table extends WidgetType {
  constructor(readonly source: string, readonly from: number) { super(); }
  eq(o: Table) { return o.source === this.source && o.from === this.from; }
  toDOM(view: EditorView) {
    const el = document.createElement("div");
    el.className = "cm-table";
    el.innerHTML = `<div class="prose">${render(this.source)}</div>`;
    el.onmousedown = (e) => {
      e.preventDefault();
      view.dispatch({ selection: { anchor: this.from } });
      view.focus();
    };
    return el;
  }
  ignoreEvent() { return true; }
}

const hide = Decoration.replace({});
const lineClass = (cls: string) => Decoration.line({ class: cls });

function inline(view: EditorView, docPath: string, preview: boolean): DecorationSet {
  const { state } = view;
  const out: Range<Decoration>[] = [];
  const eachLine = (from: number, to: number, cls: string) => {
    for (let pos = from; pos <= to; ) {
      const line = state.doc.lineAt(pos);
      out.push(lineClass(cls).range(line.from));
      pos = line.to + 1;
    }
  };
  for (const { from, to } of view.visibleRanges) {
    syntaxTree(state).iterate({
      from,
      to,
      enter(node) {
        const name = node.name;
        const heading = /^(?:ATX|Setext)Heading(\d)$/.exec(name);
        if (heading) eachLine(node.from, node.to, `cm-h${heading[1]}`);
        else if (name === "Blockquote") eachLine(node.from, node.to, "cm-quote");
        else if (name === "FencedCode" || name === "CodeBlock") eachLine(node.from, node.to, "cm-codeline");
        else if (name === "InlineCode") out.push(Decoration.mark({ class: "cm-inline-code" }).range(node.from, node.to));
        if (!preview) return;

        const parent = node.node.parent;
        if (name === "HeaderMark" && parent?.name.startsWith("ATX")) {
          if (!lineTouched(state, node.from)) {
            const space = state.sliceDoc(node.to, node.to + 1) === " " ? 1 : 0;
            out.push(hide.range(node.from, node.to + space));
          }
        } else if (name === "EmphasisMark" || name === "StrikethroughMark" || (name === "CodeMark" && parent?.name === "InlineCode")) {
          if (parent && !touches(state, parent.from, parent.to)) out.push(hide.range(node.from, node.to));
        } else if (name === "QuoteMark") {
          if (!lineTouched(state, node.from)) {
            const space = state.sliceDoc(node.to, node.to + 1) === " " ? 1 : 0;
            out.push(hide.range(node.from, node.to + space));
          }
        } else if (name === "Link") {
          if (touches(state, node.from, node.to)) return;
          const marks = node.node.getChildren("LinkMark");
          if (marks.length >= 3 && marks[0].to < marks[1].from) {
            out.push(hide.range(marks[0].from, marks[0].to));
            out.push(Decoration.mark({ class: "tk-link" }).range(marks[0].to, marks[1].from));
            if (state.doc.lineAt(marks[1].from).number === state.doc.lineAt(node.to).number) out.push(hide.range(marks[1].from, node.to));
          }
        } else if (name === "Image") {
          if (touches(state, node.from, node.to)) return;
          const url = node.node.getChild("URL");
          if (!url || state.doc.lineAt(node.from).number !== state.doc.lineAt(node.to).number) return;
          const alt = /^!\[([^\]]*)\]/.exec(state.sliceDoc(node.from, node.to))?.[1] ?? "";
          out.push(Decoration.replace({ widget: new Picture(docPath, state.sliceDoc(url.from, url.to), alt) }).range(node.from, node.to));
          return false;
        } else if (name === "ListMark") {
          if (parent?.parent?.name !== "BulletList" || lineTouched(state, node.from)) return;
          const isTask = parent.getChild("Task");
          out.push((isTask ? hide : Decoration.replace({ widget: new Bullet() })).range(node.from, isTask ? node.to + 1 : node.to));
        } else if (name === "TaskMarker") {
          if (!touches(state, node.from, node.to)) {
            const done = /x/i.test(state.sliceDoc(node.from, node.to));
            out.push(Decoration.replace({ widget: new Task(done, node.from) }).range(node.from, node.to));
          }
        } else if (name === "HorizontalRule") {
          if (!lineTouched(state, node.from)) out.push(Decoration.replace({ widget: new Rule() }).range(node.from, node.to));
        }
      },
    });
  }
  // [[wiki links]] are not part of the Markdown grammar, so match them by text.
  for (const { from, to } of view.visibleRanges) {
    for (const m of state.sliceDoc(from, to).matchAll(WIKI)) {
      const start = from + m.index;
      const end = start + m[0].length;
      if (/Code/.test(syntaxTree(state).resolveInner(start, 1).name)) continue;
      out.push(Decoration.mark({ class: "cm-wiki", attributes: { "data-wiki": m[1].trim(), title: "Ctrl+click to open" } }).range(start, end));
      if (!preview || touches(state, start, end)) continue;
      const inner = m[2] ? 3 + m[1].length : 2;
      out.push(hide.range(start, start + inner), hide.range(end - 2, end));
    }
  }
  return Decoration.set(out, true);
}

function tables(state: EditorState): DecorationSet {
  const out: Range<Decoration>[] = [];
  syntaxTree(state).iterate({
    enter(node) {
      if (node.name !== "Table") return;
      const from = state.doc.lineAt(node.from).from;
      const to = state.doc.lineAt(node.to).to;
      if (from === node.from && !touches(state, from, to)) {
        out.push(Decoration.replace({ widget: new Table(state.sliceDoc(from, to), from), block: true }).range(from, to));
      }
      return false;
    },
  });
  return Decoration.set(out);
}

const tableField = StateField.define<DecorationSet>({
  create: tables,
  update: (value, tr) =>
    tr.docChanged || tr.selection || syntaxTree(tr.state) !== syntaxTree(tr.startState) ? tables(tr.state) : value,
  provide: (f) => EditorView.decorations.from(f),
});

export function livePreview(docPath: string, preview: boolean) {
  const plugin = ViewPlugin.fromClass(
    class {
      decorations: DecorationSet;
      constructor(view: EditorView) { this.decorations = inline(view, docPath, preview); }
      update(u: ViewUpdate) {
        if (u.docChanged || u.viewportChanged || u.selectionSet || syntaxTree(u.startState) !== syntaxTree(u.state)) {
          this.decorations = inline(u.view, docPath, preview);
        }
      }
    },
    { decorations: (v) => v.decorations },
  );
  const follow = EditorView.domEventHandlers({
    mousedown(e) {
      const link = (e.target as HTMLElement).closest<HTMLElement>("[data-wiki]");
      if (!link || !(e.ctrlKey || e.metaKey)) return false;
      e.preventDefault();
      void openWiki(link.dataset.wiki!, docPath);
      return true;
    },
  });
  return preview ? [plugin, follow, tableField] : [plugin, follow];
}

const dim = Decoration.line({ class: "cm-dim" });

/** Focus mode: everything outside the current paragraph recedes. */
export const focusParagraph = ViewPlugin.fromClass(
  class {
    decorations: DecorationSet;
    constructor(view: EditorView) { this.decorations = this.build(view); }
    update(u: ViewUpdate) {
      if (u.docChanged || u.viewportChanged || u.selectionSet) this.decorations = this.build(u.view);
    }
    build({ state, visibleRanges }: EditorView) {
      const head = state.doc.lineAt(state.selection.main.head).number;
      let first = head;
      let last = head;
      while (first > 1 && state.doc.line(first - 1).text.trim()) first--;
      while (last < state.doc.lines && state.doc.line(last + 1).text.trim()) last++;
      const out: Range<Decoration>[] = [];
      for (const { from, to } of visibleRanges) {
        for (let pos = from; pos <= to; ) {
          const line = state.doc.lineAt(pos);
          if (line.number < first || line.number > last) out.push(dim.range(line.from));
          pos = line.to + 1;
        }
      }
      return Decoration.set(out);
    }
  },
  { decorations: (v) => v.decorations },
);
