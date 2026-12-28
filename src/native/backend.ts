import { tauriBackend } from "./tauri";
import { webBackend } from "./web";

export interface Node { name: string; path: string; dir: boolean; mtime: number; children: Node[] }
export interface Tag { tag: string; paths: string[] }
export interface Hit { path: string; line: number; text: string }
export interface Draft { path: string; content: string; updated: number }
export interface Version { id: number; created: number; size: number }

export interface Backend {
  native: boolean;
  boot(): Promise<{ mobile: boolean; workspaces: string[] }>;
  takePending(): Promise<string[]>;
  onOpenPaths(cb: () => void): void;
  /** Runs before the window closes, so pending saves can finish. */
  onClose(flush: () => unknown): void;
  pickWorkspace(): Promise<string | null>;
  pickFiles(): Promise<string[]>;
  removeWorkspace(root: string): Promise<void>;
  listTree(root: string): Promise<Node[]>;
  readFile(path: string): Promise<{ content: string; mtime: number }>;
  writeFile(path: string, content: string, expected: number | null): Promise<number>;
  createFile(dir: string, name: string, content: string): Promise<string>;
  createFolder(dir: string, name: string): Promise<string>;
  rename(path: string, name: string): Promise<string>;
  move(path: string, dir: string): Promise<string>;
  remove(path: string): Promise<void>;
  search(query: string): Promise<Hit[]>;
  tags(): Promise<Tag[]>;
  readAsset(doc: string, src: string): Promise<string>;
  /** A URL a video or audio element can stream. */
  mediaUrl(doc: string, src: string): Promise<string>;
  openAsset(doc: string, src: string): Promise<void>;
  /** Copies a file beside the document and returns its relative link. */
  saveAsset(doc: string, name: string, bytes: Uint8Array): Promise<string>;
  attachDropped(doc: string): Promise<string[]>;
  onDropFiles(cb: (x: number, y: number) => void): void;
  importText(name: string, content: string): Promise<string>;
  kvGet(key: string): Promise<string | null>;
  kvSet(key: string, value: string): Promise<void>;
  draftSave(path: string, content: string): Promise<void>;
  draftClear(path: string): Promise<void>;
  drafts(): Promise<Draft[]>;
  historyAdd(path: string, content: string): Promise<void>;
  historyList(path: string): Promise<Version[]>;
  historyGet(id: number): Promise<string>;
  exportFile(name: string, content: string): Promise<string | null>;
  print(): Promise<void>;
  /** Path of the desktop program; fails where agents cannot connect. */
  appPath(): Promise<string>;
  openExternal(url: string): Promise<void>;
  reveal(path: string): Promise<void>;
  revealExport(): Promise<void>;
}

export const backend: Backend = "__TAURI_INTERNALS__" in globalThis ? tauriBackend : webBackend;
