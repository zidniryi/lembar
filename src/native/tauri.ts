import { convertFileSrc, invoke } from "@tauri-apps/api/core";
import { listen } from "@tauri-apps/api/event";
import { getCurrentWindow } from "@tauri-apps/api/window";
import type { Backend } from "./backend";

export const tauriBackend: Backend = {
  native: true,
  boot: () => invoke("boot"),
  takePending: () => invoke("take_pending"),
  onOpenPaths: (cb) => void listen("open-paths", cb),
  onClose: (flush) =>
    void getCurrentWindow().onCloseRequested(async () => {
      // A slow or failing save must not trap the window; the recovery draft covers it.
      await Promise.race([Promise.resolve(flush()).catch(() => {}), new Promise((done) => setTimeout(done, 2000))]);
    }),
  pickWorkspace: () => invoke("pick_workspace"),
  pickFiles: () => invoke("pick_files"),
  removeWorkspace: (root) => invoke("remove_workspace", { root }),
  listTree: (root) => invoke("list_tree", { root }),
  readFile: (path) => invoke("read_file", { path }),
  writeFile: (path, content, expected) => invoke("write_file", { path, content, expected }),
  createFile: (dir, name, content) => invoke("create_file", { dir, name, content }),
  createFolder: (dir, name) => invoke("create_folder", { dir, name }),
  rename: (path, name) => invoke("rename_entry", { path, name }),
  move: (path, dir) => invoke("move_entry", { path, dir }),
  remove: (path) => invoke("remove_entry", { path }),
  search: (query) => invoke("search", { query }),
  tags: () => invoke("tags"),
  readAsset: (doc, src) => invoke("read_asset", { doc, src }),
  mediaUrl: async (doc, src) => convertFileSrc(await invoke<string>("media_path", { doc, src })),
  openAsset: (doc, src) => invoke("open_asset", { doc, src }),
  saveAsset: (doc, name, bytes) => invoke("save_asset", bytes, { headers: { doc: encodeURIComponent(doc), name: encodeURIComponent(name) } }),
  attachDropped: (doc) => invoke("attach_dropped", { doc }),
  onDropFiles: (cb) => void listen<[number, number]>("drop-files", (e) => cb(...e.payload)),
  importText: (name, content) => invoke("import_text", { name, content }),
  kvGet: (key) => invoke("kv_get", { key }),
  kvSet: (key, value) => invoke("kv_set", { key, value }),
  draftSave: (path, content) => invoke("draft_save", { path, content }),
  draftClear: (path) => invoke("draft_clear", { path }),
  drafts: () => invoke("drafts"),
  historyAdd: (path, content) => invoke("history_add", { path, content }),
  historyList: (path) => invoke("history_list", { path }),
  historyGet: (id) => invoke("history_get", { id }),
  exportFile: (name, content) => invoke("export_file", { name, content }),
  print: () => invoke("print_page"),
  appPath: () => invoke("app_path"),
  openExternal: (url) => invoke("open_external", { url }),
  reveal: (path) => invoke("reveal", { path }),
  revealExport: () => invoke("reveal_export"),
};
