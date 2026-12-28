import { backend } from "../native/backend";
import proseCss from "../styles/prose.css?raw";
import { render } from "../reader/markdown";
import { loadImage } from "../reader/Reader";
import { title } from "../lib/text";
import { fail, getState, toast } from "../workspace/store";

const escape = (s: string) => s.replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" })[c]!);

/** Wraps hashes, URLs and the like, so print CSS can break them without breaking ordinary words. */
function markLong(cell: Element) {
  const walker = cell.ownerDocument.createTreeWalker(cell, NodeFilter.SHOW_TEXT);
  const texts: Text[] = [];
  while (walker.nextNode()) texts.push(walker.currentNode as Text);
  for (const node of texts) {
    const parts = node.data.split(/(\S{18,})/);
    if (parts.length === 1) continue;
    node.replaceWith(...parts.map((part, i) => {
      if (i % 2 === 0) return part;
      const span = cell.ownerDocument.createElement("span");
      span.className = "long";
      span.textContent = part;
      return span;
    }));
  }
}

async function article(path: string, text: string): Promise<string> {
  const box = document.createElement("template");
  box.innerHTML = render(text);
  box.content.querySelectorAll(".copy").forEach((b) => b.remove());
  box.content.querySelectorAll("input").forEach((i) => i.setAttribute("disabled", ""));
  box.content.querySelectorAll("td, th").forEach(markLong);
  // Video and audio stay as relative links next to the exported page.
  box.content.querySelectorAll("video[data-src], audio[data-src]").forEach((m) => m.setAttribute("src", m.getAttribute("data-src")!));
  await Promise.all(
    [...box.content.querySelectorAll("img")].map(async (img) => {
      const src = img.getAttribute("src") ?? "";
      await loadImage(path, src).then((u) => img.setAttribute("src", u), () => {});
    }),
  );
  return box.innerHTML;
}

// Margins and page numbers. Android ignores page margins, so there they come from app.css.
const PAGE = `@page { margin: 18mm 17mm; @bottom-center { content: counter(page); font: 9pt Georgia, serif; color: #8a8478; } }`;

export function htmlDocument(name: string, body: string): string {
  return `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>${escape(name)}</title>
<style>
body{margin:0;padding:56px 24px;background:#fbf9f4;color:#24211c}
${PAGE}
@media print{body{padding:0;background:#fff}}
${proseCss}
</style>
</head>
<body>
<article class="prose">
${body}
</article>
</body>
</html>
`;
}

const android = () => /Android/.test(navigator.userAgent);

/** Offers a way to the saved file. A phone keeps it inside the app, so hand it to the share sheet. */
export function exported(message: string, name: string, content: string) {
  if (!backend.native) return toast(message);
  const reveal = () => void backend.revealExport().catch(fail);
  if (!getState().mobile) return toast(message, { label: "Open folder", run: reveal });
  // Android already asked where to save, so the button opens what is there.
  if (android()) return toast(message, { label: "Open", run: reveal });
  const file = new File([content], name, { type: name.endsWith(".html") ? "text/html" : "text/markdown" });
  if (!navigator.canShare?.({ files: [file] })) return toast(message);
  toast(message, {
    label: "Save / share",
    run: () => void navigator.share({ files: [file] }).catch((e) => String(e).includes("AbortError") || fail(e)),
  });
}

export async function exportHtml() {
  const { active, docs } = getState();
  if (!active) return;
  try {
    const name = title(active);
    const html = htmlDocument(name, await article(active, docs[active].text));
    if (await backend.exportFile(`${name}.html`, html)) exported("HTML exported", `${name}.html`, html);
  } catch (e) {
    fail(e);
  }
}

export async function exportPdf() {
  const { active, docs } = getState();
  if (!active) return;
  if (getState().mobile && !android()) return toast("PDF export is not on iOS yet", { label: "Export HTML", run: () => void exportHtml() });
  try {
    // Android prints edge to edge, so the page margins come from CSS there.
    document.documentElement.classList.toggle("android", android());
    if (!android() && !document.getElementById("page-style")) {
      const style = document.createElement("style");
      style.id = "page-style";
      style.textContent = PAGE;
      document.head.append(style);
    }
    const root = document.getElementById("print-root")!;
    root.innerHTML = `<article class="prose">${await article(active, docs[active].text)}</article>`;
    await Promise.all([...root.querySelectorAll("img")].map((i) => i.decode().catch(() => {})));
    const previous = document.title;
    document.title = title(active);
    addEventListener("afterprint", () => (document.title = previous), { once: true });
    await backend.print();
  } catch (e) {
    fail(e);
  }
}

export async function share() {
  const { active, docs } = getState();
  if (!active) return;
  const file = new File([docs[active].text], `${title(active)}.md`, { type: "text/markdown" });
  try {
    if (navigator.canShare?.({ files: [file] })) await navigator.share({ files: [file], title: title(active) });
    else if (await backend.exportFile(file.name, docs[active].text)) exported("Copy saved", file.name, docs[active].text);
  } catch (e) {
    if (!String(e).includes("AbortError")) fail(e);
  }
}
