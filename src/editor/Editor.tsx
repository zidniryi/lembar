import { useEffect, useRef } from "react";
import { autocompletion, closeBrackets, type CompletionContext } from "@codemirror/autocomplete";
import { defaultKeymap, history, historyKeymap, indentWithTab } from "@codemirror/commands";
import { markdown, markdownLanguage } from "@codemirror/lang-markdown";
import { HighlightStyle, syntaxHighlighting } from "@codemirror/language";
import { languages } from "@codemirror/language-data";
import { openSearchPanel, search, searchKeymap } from "@codemirror/search";
import { Compartment, EditorState, Facet } from "@codemirror/state";
import { drawSelection, EditorView, keymap, placeholder } from "@codemirror/view";
import { tags as t } from "@lezer/highlight";
import { edit, fail, getState, toast, useStore, adoptTitle } from "../workspace/store";
import { formats, type Format } from "./commands";
import { focusParagraph, livePreview } from "./livePreview";
import { allDocuments } from "../graph/documents";
import { title } from "../lib/text";
import { backend } from "../native/backend";
import { linksFor, pastedName } from "./attach";

const highlight = HighlightStyle.define([
  { tag: t.strong, fontWeight: "700" },
  { tag: t.emphasis, fontStyle: "italic" },
  { tag: t.strikethrough, textDecoration: "line-through" },
  { tag: t.link, color: "var(--accent)" },
  { tag: t.url, color: "var(--ink-3)" },
  { tag: [t.processingInstruction, t.contentSeparator, t.labelName], color: "var(--ink-3)" },
  { tag: [t.keyword, t.typeName, t.atom, t.bool], color: "var(--hl-key)" },
  { tag: [t.string, t.attributeName], color: "var(--hl-str)" },
  { tag: [t.number, t.variableName], color: "var(--hl-num)" },
  { tag: [t.function(t.variableName), t.tagName, t.className], color: "var(--hl-fn)" },
  { tag: t.comment, color: "var(--hl-com)", fontStyle: "italic" },
]);

/** Suggest document names after `[[`. */
function wikiComplete(context: CompletionContext) {
  const typed = context.matchBefore(/\[\[[^\[\]|\n]*/);
  if (!typed) return null;
  return {
    from: typed.from + 2,
    options: [...new Set(allDocuments().map(title))].map((label) => ({
      label,
      apply: (view: EditorView, _c: unknown, from: number, to: number) => {
        const closed = view.state.sliceDoc(to, to + 2) === "]]";
        view.dispatch({ changes: { from, to: closed ? to + 2 : to, insert: `${label}]]` }, selection: { anchor: from + label.length + 2 } });
      },
    })),
  };
}

const look = new Compartment();
const docPath = Facet.define<string, string>({ combine: (v) => v[0] ?? "" });
/** Undo history and cursor survive tab switches. */
const cache = new Map<string, { state: EditorState; rev: number; scroll: number }>();
let current: EditorView | null = null;

export function format(name: Format) {
  if (!current) return;
  formats[name](current);
  current.focus();
}
export function find() {
  if (current) openSearchPanel(current);
}
export function insertText(text: string) {
  if (!current) return;
  current.dispatch(current.state.replaceSelection(text));
  current.focus();
}

/** Puts attachment links on their own lines, at the cursor or where files were dropped. */
function insertLinks(path: string, rels: string[], at?: number) {
  const v = current;
  if (!v || v.state.facet(docPath) !== path) return toast("Files were saved to the assets folder");
  if (!rels.length) return;
  const { from, to } = at === undefined ? v.state.selection.main : { from: at, to: at };
  const before = from > v.state.doc.lineAt(from).from ? "\n\n" : "";
  const insert = `${before}${linksFor(rels)}\n`;
  v.dispatch({ changes: { from, to, insert }, selection: { anchor: from + insert.length }, scrollIntoView: true });
  v.focus();
}

async function attachPasted(path: string, files: File[]) {
  const rels: string[] = [];
  try {
    for (const file of files) rels.push(await backend.saveAsset(path, pastedName(file), new Uint8Array(await file.arrayBuffer())));
  } catch (e) {
    fail(e);
  }
  insertLinks(path, rels);
}

let picking = false;

/** The toolbar's picture button: phones offer the photo library, desktops a file dialog. */
export function pickImage() {
  const path = current?.state.facet(docPath);
  if (!path) return;
  const input = document.createElement("input");
  input.type = "file";
  input.accept = "image/*,video/*";
  input.multiple = true;
  // iOS only reports the choice for an input that is in the page.
  input.hidden = true;
  document.body.append(input);
  picking = true;
  input.oncancel = () => {
    picking = false;
    input.remove();
  };
  input.onchange = () => {
    picking = false;
    void attachPasted(path, [...(input.files ?? [])]);
    input.remove();
  };
  input.click();
}

backend.onDropFiles((x, y) => {
  const v = current;
  if (!v) return toast("Open a document in Write or Source mode to add files");
  const path = v.state.facet(docPath);
  const at = v.posAtCoords({ x: x / devicePixelRatio, y: y / devicePixelRatio }) ?? undefined;
  backend.attachDropped(path).then((rels) => insertLinks(path, rels, at), fail);
});

/** Name an untitled document when the writer steps out of it, not while they type. */
const nameOnLeave = EditorView.domEventHandlers({
  blur(_, view) {
    const path = view.state.facet(docPath);
    setTimeout(() => {
      // Switching windows, the find panel and the picture picker are not leaving.
      if (picking || !document.hasFocus() || view.dom.contains(document.activeElement)) return;
      void adoptTitle(path);
    }, 150);
    return false;
  },
  focus() {
    picking = false;
    return false;
  },
});

const pasteFiles = EditorView.domEventHandlers({
  paste(e, view) {
    const files = [...(e.clipboardData?.files ?? [])];
    // Text copied from office apps also carries a picture of itself; keep the text then.
    if (!files.length || e.clipboardData?.getData("text/plain")) return false;
    e.preventDefault();
    void attachPasted(view.state.facet(docPath), files);
    return true;
  },
});

export function Editor({ path, source, onLine }: { path: string; source: boolean; onLine?: (line: number) => void }) {
  const host = useRef<HTMLDivElement>(null);
  const view = useRef<EditorView | null>(null);
  const rev = useStore((s) => s.docs[path]?.rev ?? 0);
  const focus = useStore((s) => s.settings.focus);
  const typewriter = useStore((s) => s.settings.typewriter);
  const jump = useStore((s) => s.jump);
  const lineRef = useRef(onLine);
  lineRef.current = onLine;

  const appearance = () => [
    livePreview(path, !source),
    getState().settings.focus ? focusParagraph : [],
  ];

  useEffect(() => {
    const doc = getState().docs[path];
    if (!doc) return;
    const saved = cache.get(path);
    const state =
      saved && saved.rev === doc.rev && saved.state.doc.toString() === doc.text
        ? saved.state
        : EditorState.create({
            doc: doc.text,
            extensions: [
              history(),
              pasteFiles,
              nameOnLeave,
              drawSelection(),
              closeBrackets(),
              autocompletion({ override: [wikiComplete], icons: false }),
              EditorView.lineWrapping,
              EditorState.allowMultipleSelections.of(true),
              markdown({ base: markdownLanguage, codeLanguages: languages }),
              syntaxHighlighting(highlight),
              search({ top: true }),
              placeholder("Begin with a title…"),
              EditorView.contentAttributes.of({ spellcheck: "true", autocapitalize: "sentences", "aria-label": "Document text" }),
              keymap.of([
                { key: "Mod-b", run: formats.bold },
                { key: "Mod-i", run: formats.italic },
                { key: "Mod-k", run: formats.link },
                { key: "Mod-Shift-x", run: formats.strike },
                { key: "Mod-Shift-c", run: formats.code },
                { key: "Mod-1", run: formats.h1 },
                { key: "Mod-2", run: formats.h2 },
                { key: "Mod-3", run: formats.h3 },
                { key: "Mod-Shift-7", run: formats.numbered },
                { key: "Mod-Shift-8", run: formats.bullet },
                { key: "Mod-Shift-9", run: formats.task },
                ...searchKeymap,
                ...historyKeymap,
                indentWithTab,
                ...defaultKeymap,
              ]),
              EditorView.updateListener.of((u) => {
                if (u.docChanged) edit(u.view.state.facet(docPath), u.state.doc.toString());
                if (u.selectionSet && getState().settings.typewriter && u.view.hasFocus) {
                  queueMicrotask(() => u.view.dispatch({ effects: EditorView.scrollIntoView(u.state.selection.main.head, { y: "center" }) }));
                }
              }),
              docPath.of(path),
              look.of([]),
            ],
          });
    const v = new EditorView({ state, parent: host.current! });
    v.dispatch({ effects: look.reconfigure(appearance()) });
    view.current = current = v;
    if (saved && saved.rev === doc.rev) v.scrollDOM.scrollTop = saved.scroll;
    const scrolled = () => {
      const block = v.lineBlockAtHeight(v.scrollDOM.scrollTop);
      lineRef.current?.(v.state.doc.lineAt(block.from).number);
    };
    v.scrollDOM.addEventListener("scroll", scrolled, { passive: true });
    if (window.innerWidth >= 760) v.focus();
    return () => {
      cache.set(path, { state: v.state, rev: doc.rev, scroll: v.scrollDOM.scrollTop });
      v.destroy();
      if (current === v) current = null;
    };
  }, [path, rev]);

  useEffect(() => {
    view.current?.dispatch({ effects: look.reconfigure(appearance()) });
  }, [source, focus, typewriter]);

  useEffect(() => {
    const v = view.current;
    if (!v || !jump) return;
    const line = v.state.doc.line(Math.min(jump.line, v.state.doc.lines));
    v.dispatch({ selection: { anchor: line.from }, effects: EditorView.scrollIntoView(line.from, { y: "start", yMargin: 30 }) });
    v.focus();
  }, [jump, path, rev]);

  return <div ref={host} className={`editor ${source ? "source" : ""}`} />;
}
