import { useEffect, useMemo, useRef, useState } from "react";
import { backend } from "../native/backend";
import { dirname, joinRelative } from "../lib/text";
import { fail, getState, open, replaceText, useStore } from "../workspace/store";
import { render, toggleTask } from "./markdown";
import { openWiki } from "../graph/documents";

const assets = new Map<string, Promise<string>>();

export function loadImage(doc: string, src: string): Promise<string> {
  if (/^(https?:|data:)/i.test(src)) return Promise.resolve(src);
  const key = `${doc}\n${src}`;
  if (!assets.has(key)) {
    assets.set(key, backend.readAsset(doc, decodeURIComponent(src)).catch((e) => {
      assets.delete(key);
      throw e;
    }));
  }
  return assets.get(key)!;
}

export function loadMedia(doc: string, src: string): Promise<string> {
  return /^https?:/i.test(src) ? Promise.resolve(src) : backend.mediaUrl(doc, decodeURIComponent(src));
}

export function Reader({ path, text, syncLine }: { path: string; text: string; syncLine?: number }) {
  const scroller = useRef<HTMLDivElement>(null);
  const body = useRef<HTMLElement>(null);
  // null while the whole document is on screen: there is no progress to show.
  const [progress, setProgress] = useState<number | null>(null);
  const jump = useStore((s) => s.jump);
  const html = useMemo(() => ({ __html: render(text) }), [text]);

  const goTo = (line: number, smooth: boolean) => {
    const blocks = [...(body.current?.querySelectorAll<HTMLElement>("[data-line]") ?? [])];
    const target = blocks.filter((b) => Number(b.dataset.line) <= line).at(-1);
    const box = scroller.current;
    if (!box) return;
    const top = target ? target.getBoundingClientRect().top - box.getBoundingClientRect().top + box.scrollTop - 24 : 0;
    box.scrollTo({ top, behavior: smooth ? "smooth" : "auto" });
  };

  const measure = () => {
    const b = scroller.current;
    // The bottom padding can make a short page scroll, so compare the text itself.
    if (b) setProgress((body.current?.offsetHeight ?? 0) + 44 <= b.clientHeight ? null : Math.min(1, b.scrollTop / Math.max(1, b.scrollHeight - b.clientHeight)));
  };

  useEffect(() => {
    body.current?.querySelectorAll("img").forEach((img) => {
      const src = img.getAttribute("src") ?? "";
      if (/^(https?:|data:)/i.test(src)) return;
      loadImage(path, src).then((url) => (img.src = url), () => (img.alt = `Image unavailable: ${src}`));
    });
    body.current?.querySelectorAll<HTMLMediaElement>("video[data-src], audio[data-src]").forEach((el) => {
      loadMedia(path, el.dataset.src!).then((url) => (el.src = url), () => (el.title = `Unavailable: ${el.dataset.src}`));
    });
    measure();
  }, [html, path]);

  useEffect(() => {
    const observer = new ResizeObserver(measure);
    observer.observe(scroller.current!);
    observer.observe(body.current!);
    return () => observer.disconnect();
  }, []);

  useEffect(() => {
    if (syncLine !== undefined) goTo(syncLine, false);
  }, [syncLine]);

  useEffect(() => {
    if (jump && syncLine === undefined) goTo(jump.line, true);
  }, [jump]);

  const click = (e: React.MouseEvent) => {
    const el = e.target as HTMLElement;
    if (el.classList.contains("copy")) {
      const code = el.parentElement?.querySelector("code")?.textContent ?? "";
      navigator.clipboard.writeText(code).then(() => {
        el.textContent = "Copied";
        setTimeout(() => (el.textContent = "Copy"), 1400);
      }, fail);
      return;
    }
    if (el instanceof HTMLInputElement && el.dataset.task) {
      const doc = getState().docs[path];
      if (doc) replaceText(path, toggleTask(doc.text, Number(el.dataset.task)));
      return;
    }
    const a = el.closest("a");
    if (!a) return;
    e.preventDefault();
    const href = a.getAttribute("href") ?? "";
    if (a.dataset.wiki) return void openWiki(a.dataset.wiki, path);
    if (href.startsWith("#")) {
      body.current?.querySelector(`[id="${CSS.escape(decodeURIComponent(href.slice(1)))}"]`)?.scrollIntoView({ behavior: "smooth" });
    } else if (/^(https?:|mailto:)/i.test(href)) {
      backend.openExternal(href).catch(fail);
    } else if (/\.(md|markdown|mdx|txt)(#.*)?$/i.test(href)) {
      void open(joinRelative(dirname(path), decodeURIComponent(href.split("#")[0])));
    } else {
      backend.openAsset(path, decodeURIComponent(href.split("#")[0])).catch(fail);
    }
  };

  return (
    <div className="pane" style={{ position: "relative" }}>
      {progress !== null && <div className="ribbon" style={{ height: `${progress * 100}%` }} role="progressbar" aria-label="Reading progress" aria-valuenow={Math.round(progress * 100)} />}
      <div ref={scroller} onScroll={measure} style={{ flex: 1, overflow: "auto", padding: "44px 34px 30vh" }}>
        <article ref={body} className="prose" onClick={click} dangerouslySetInnerHTML={html} />
      </div>
    </div>
  );
}
