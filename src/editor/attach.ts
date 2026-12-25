/** Turning pasted and dropped files into Markdown. */
import { extension } from "../lib/media";

/** Images, video and audio embed; anything else becomes a link. */
export function markdownFor(rel: string, label: string): string {
  const url = encodeURI(rel).replace(/\(/g, "%28").replace(/\)/g, "%29");
  const name = label.replace(/[\[\]\n]/g, " ").trim();
  return `${extension(rel) ? "!" : ""}[${name}](${url})`;
}

export function linksFor(rels: string[]): string {
  return rels.map((rel) => markdownFor(rel, rel.split("/").pop()!.replace(/\.[^.]+$/, ""))).join("\n\n");
}

/** Screenshots arrive as "image.png"; give them a name that sorts and means something. */
export function pastedName(file: { name: string; type: string }, now = new Date()): string {
  if (file.name && !/^image\.\w+$/i.test(file.name)) return file.name;
  const stamp = new Date(now.getTime() - now.getTimezoneOffset() * 60_000).toISOString().slice(0, 19).replace(/[-:]/g, "").replace("T", "-");
  return `pasted-${stamp}.${file.type.split("/")[1]?.replace("jpeg", "jpg").replace("svg+xml", "svg") || "png"}`;
}
