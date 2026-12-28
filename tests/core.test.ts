import { linkedPaths, toContext } from "../src/ai/context";
import { linksFor, markdownFor, pastedName } from "../src/editor/attach";
// @vitest-environment jsdom
import { describe, expect, it } from "vitest";
import { EditorState, type StateCommand, type Transaction } from "@codemirror/state";
import { decode, encode, fuzzy, joinRelative, stats, titleFrom, tagsOf } from "../src/lib/text";
import { outline, render, toggleTask } from "../src/reader/markdown";
import { buildGraph } from "../src/graph/links";
import { zoomAt } from "../src/graph/GraphView";
import { formats } from "../src/editor/commands";

const run = (command: StateCommand, doc: string, anchor: number, head = anchor) => {
  let state = EditorState.create({ doc, selection: { anchor, head } });
  command({ state, dispatch: (tr: Transaction) => (state = tr.state) });
  return state.doc.toString();
};

describe("files keep their original formatting", () => {
  it("round-trips CRLF and BOM byte for byte", () => {
    const raw = "\ufeff# A\r\n\r\ntext  \r\n";
    const { text, format } = decode(raw);
    expect(text).toBe("# A\n\ntext  \n");
    expect(encode(text, format)).toBe(raw);
  });
  it("leaves LF files as LF", () => {
    const { text, format } = decode("a\nb\n");
    expect(encode(text, format)).toBe("a\nb\n");
  });
});

describe("renderer", () => {
  it("removes scripts and event handlers", () => {
    const html = render('<script>alert(1)</script>\n\n<img src=x onerror="alert(1)">\n\n[x](javascript:alert(1))');
    expect(html).not.toMatch(/<script|onerror|href="javascript/);
  });
  it("renders tables, code, tasks, footnotes and front matter", () => {
    const html = render("---\ntitle: T\n---\n\n- [x] done\n\n|a|\n|-|\n|1|\n\n```js\nconst a = 1\n```\n\nn[^1]\n\n[^1]: f");
    expect(html).toContain('data-task="5"');
    expect(html).toContain("<table");
    expect(html).toContain("hljs-keyword");
    expect(html).toContain("footnotes");
    expect(html).toContain('class="meta"');
  });
  it("builds an outline with source lines and unique ids", () => {
    const h = outline("# A\n\n```\n# not a heading\n```\n\n## A");
    expect(h.map((x) => [x.level, x.line, x.id])).toEqual([[1, 1, "a"], [2, 7, "a-1"]]);
  });
  it("toggles one task only", () => {
    expect(toggleTask("- [ ] a\n- [ ] b", 2)).toBe("- [ ] a\n- [x] b");
  });
});

describe("editor commands", () => {
  it("toggles bold on and off", () => {
    expect(run(formats.bold, "word", 0, 4)).toBe("**word**");
    expect(run(formats.bold, "**word**", 2, 6)).toBe("word");
  });
  it("switches line prefixes", () => {
    expect(run(formats.h2, "# Title", 3)).toBe("## Title");
    expect(run(formats.numbered, "- a\n- b", 0, 7)).toBe("1. a\n2. b");
    expect(run(formats.quote, "> q", 2)).toBe("q");
  });
});

describe("helpers", () => {
  it("counts words and reading time", () => {
    expect(stats("# Halo dunia\n\n[tautan](http://x.y) **tiga**")).toMatchObject({ words: 4, minutes: 1 });
    expect(stats("").minutes).toBe(0);
  });
  it("resolves relative links and ranks matches", () => {
    expect(joinRelative("C:\\a\\b", "../c.md")).toBe("C:\\a\\c.md");
    expect(fuzzy("nd", "New document")).toBeGreaterThan(0);
    expect(fuzzy("zz", "New document")).toBe(-1);
  });
});

describe("graph", () => {
  it("links documents by wiki name and relative path, ignoring code", () => {
    const g = buildGraph([
      { path: "/n/A.md", text: "[[b]] [again](B.md) [[Later|soon]] `[[nope]]`\n\n```\n[[nope2]]\n```" },
      { path: "/n/B.md", text: "back to [[A]], see ![img](x.md) and https://x.y/z.md" },
    ]);
    expect(g.nodes.map((n) => [n.label, n.path !== null])).toEqual([["A", true], ["B", true], ["Later", false]]);
    expect(g.edges).toEqual([[0, 1], [0, 2]]);
  });
  it("renders wiki links", () => {
    expect(render("see [[My Note|this]]")).toContain('data-wiki="My Note"');
  });
});

describe("graph zoom", () => {
  it("keeps the point under the cursor still and stays within limits", () => {
    const v = zoomAt({ x: 10, y: 0, zoom: 1 }, 2, 110, 50);
    expect(v).toEqual({ zoom: 2, x: -90, y: -50 });
    expect(zoomAt(v, 1000).zoom).toBe(8);
    expect(zoomAt(v, 0).zoom).toBe(0.05);
  });
});

it("attachments become embeds or links", () => {
  expect(markdownFor("assets/a (1).png", "a")).toBe("![a](assets/a%20%281%29.png)");
  expect(linksFor(["assets/clip.mp4", "assets/report.pdf"])).toBe("![clip](assets/clip.mp4)\n\n[report](assets/report.pdf)");
  expect(pastedName({ name: "image.png", type: "image/png" })).toMatch(/^pasted-\d{8}-\d{6}\.png$/);
  expect(pastedName({ name: "photo.jpg", type: "image/jpeg" })).toBe("photo.jpg");
  expect(render("![c](assets/clip.mp4)")).toContain('data-src="assets/clip.mp4"');
});

it("packs a document and its links for a model without the home folder", () => {
  const all = ["/home/me/n/a.md", "/home/me/n/B.md", "/home/me/n/sub/c.md"];
  expect(linkedPaths(all[0], "[[b]] [c](sub/c.md) `[[nope]]`", all)).toEqual([all[1], all[2]]);
  const out = toContext([{ path: all[0], text: "one\r\n" }, { path: all[2], text: "two" }]);
  expect(out).toContain('<document path="a.md">\none\n</document>');
  expect(out).toContain('path="sub/c.md"');
  expect(out).not.toContain("/home/me");
});

describe("titleFrom", () => {
  it("takes the first line with words, without Markdown marks", () => {
    expect(titleFrom("\n# **Rencana** rilis: v0.2\nisi")).toBe("Rencana rilis v0.2");
    expect(titleFrom("---\ntags: a\n---\n![foto](assets/a.jpg)\n\n- [ ] Belanja [[Pasar|pasar]] snake_case")).toBe("Belanja pasar snake_case");
    expect(titleFrom("```\n\n...\n")).toBe("");
    expect([...titleFrom("a".repeat(200))].length).toBe(60);
  });
});

it("tags come from front matter and text, not from code", () => {
  const body = '---\ntags: [Kerja, "ide"]\n---\n# Judul\nLihat #proyek/lembar dan #Kerja. Issue #12 `#kode`\n';
  expect(tagsOf(body)).toEqual(["kerja", "ide", "proyek/lembar"]);
});
