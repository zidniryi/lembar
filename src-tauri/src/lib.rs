#[cfg(target_os = "android")]
mod android;
mod access;
mod attach;
mod db;
mod docs;
#[cfg(desktop)]
mod mcp;

use access::Grants;
use base64::Engine;
use db::Db;
use docs::s;
use std::path::{Path, PathBuf};
use std::sync::Mutex;
use tauri::{AppHandle, Emitter, Manager, State, WebviewWindow};
use tauri_plugin_opener::OpenerExt;

const WELCOME: &str = include_str!("../../src/native/welcome.md");

struct AppState {
    db: Mutex<Db>,
    grants: Mutex<Grants>,
    #[cfg_attr(desktop, allow(dead_code))]
    data_dir: PathBuf,
    default_root: PathBuf,
    pending: Mutex<Vec<String>>,
    /// Files from the last drag and drop. Only the OS can put paths here.
    dropped: Mutex<Vec<PathBuf>>,
    /// The last exported file. It may sit outside every granted folder.
    exported: Mutex<Option<PathBuf>>,
}

type St<'a> = State<'a, AppState>;
type R<T> = Result<T, String>;

fn err<E: std::fmt::Display>(e: E) -> String {
    e.to_string()
}

impl AppState {
    fn db(&self) -> std::sync::MutexGuard<'_, Db> {
        self.db.lock().unwrap_or_else(|e| e.into_inner())
    }
    fn grants(&self) -> std::sync::MutexGuard<'_, Grants> {
        self.grants.lock().unwrap_or_else(|e| e.into_inner())
    }
    fn persist(&self, g: &Grants) {
        if let Ok(json) = serde_json::to_string(g) {
            let _ = self.db().kv_set("grants", &json);
        }
    }
    fn doc(&self, path: &str) -> R<PathBuf> {
        self.grants().check_doc(path)
    }
    fn any(&self, path: &str) -> R<PathBuf> {
        self.grants().check(path)
    }
    fn is_root(&self, p: &Path) -> bool {
        self.grants().roots.iter().any(|r| r == p)
    }
}

/// Grants access to files handed over by the OS and tells the UI to open them.
fn receive(app: &AppHandle, paths: Vec<PathBuf>) {
    let Some(state) = app.try_state::<AppState>() else { return };
    let opened: Vec<String> = {
        let mut g = state.grants();
        let out = paths
            .iter()
            .filter_map(|p| if p.is_dir() { g.grant_root(p) } else { g.grant_file(p) })
            .map(|p| s(&p))
            .collect();
        state.persist(&g);
        out
    };
    if !opened.is_empty() {
        state.pending.lock().unwrap_or_else(|e| e.into_inner()).extend(opened);
        let _ = app.emit("open-paths", ());
    }
}

/// Files the OS hands over before `setup` has run, which macOS does on a cold start.
#[cfg(any(target_os = "macos", target_os = "ios", target_os = "android"))]
static EARLY: Mutex<Vec<tauri::Url>> = Mutex::new(Vec::new());

/// "Open with" from Finder, Files and the like.
#[cfg(any(target_os = "macos", target_os = "ios", target_os = "android"))]
fn opened(app: &AppHandle, urls: Vec<tauri::Url>) {
    if app.try_state::<AppState>().is_none() {
        EARLY.lock().unwrap_or_else(|e| e.into_inner()).extend(urls);
        return;
    }
    #[cfg(not(target_os = "android"))]
    receive(app, urls.iter().filter_map(|u| u.to_file_path().ok()).collect());
    // Reading a content:// URI calls into Java, which must not block the event loop.
    #[cfg(target_os = "android")]
    {
        let app = app.clone();
        std::thread::spawn(move || import_opened(&app, urls));
    }
}

/// Android hands over content rather than a path, so Lembar works on a copy of it.
#[cfg(target_os = "android")]
fn import_opened(app: &AppHandle, urls: Vec<tauri::Url>) {
    use tauri_plugin_fs::FsExt;
    let Some(state) = app.try_state::<AppState>() else { return };
    let dir = state.default_root.join("Opened");
    let mut out = vec![];
    for url in urls {
        let (name, content) = match url.scheme() {
            "content" | "file" => {
                let name = app.path().file_name(url.as_str()).unwrap_or_else(|| "Opened.md".into());
                (name, app.fs().read_to_string(url.clone()).map_err(err))
            }
            // Text shared from another app.
            "data" => {
                let text = url.path().split_once(',').map(|(_, t)| t).unwrap_or("");
                let text = percent_encoding::percent_decode_str(text).decode_utf8_lossy().into_owned();
                ("Shared text.md".into(), Ok(text))
            }
            _ => continue,
        };
        match content.and_then(|c| docs::import_once(&dir, &name, &c)) {
            Ok(p) => out.push(p),
            Err(e) => eprintln!("could not open {url}: {e}"),
        }
    }
    if out.is_empty() {
        return;
    }
    let mut g = state.grants();
    g.grant_root(&state.default_root);
    state.persist(&g);
    drop(g);
    state.pending.lock().unwrap_or_else(|e| e.into_inner()).extend(out.iter().map(|p| s(p)));
    let _ = app.emit("open-paths", ());
}

#[derive(serde::Serialize)]
struct Boot {
    mobile: bool,
    workspaces: Vec<String>,
}

#[tauri::command]
fn boot(state: St) -> Boot {
    Boot {
        mobile: cfg!(any(target_os = "android", target_os = "ios")),
        workspaces: state.grants().roots.iter().filter(|r| r.is_dir()).map(|r| s(r)).collect(),
    }
}

#[tauri::command]
fn take_pending(state: St) -> Vec<String> {
    std::mem::take(&mut *state.pending.lock().unwrap_or_else(|e| e.into_inner()))
}

#[tauri::command]
async fn pick_workspace(app: AppHandle) -> R<Option<String>> {
    #[cfg(desktop)]
    {
        use tauri_plugin_dialog::DialogExt;
        let Some(picked) = app.dialog().file().blocking_pick_folder() else { return Ok(None) };
        let state = app.state::<AppState>();
        let mut g = state.grants();
        let p = g.grant_root(&picked.into_path().map_err(err)?).ok_or("Folder is not available")?;
        state.persist(&g);
        Ok(Some(s(&p)))
    }
    #[cfg(mobile)]
    {
        let _ = app;
        Err("Folders can't be picked on this device".into())
    }
}

#[tauri::command]
async fn pick_files(app: AppHandle) -> R<Vec<String>> {
    use tauri_plugin_dialog::DialogExt;
    let picked = app
        .dialog()
        .file()
        .add_filter("Markdown", &access::TEXT_EXTS)
        .blocking_pick_files()
        .unwrap_or_default();
    let state = app.state::<AppState>();
    let mut g = state.grants();
    let out = picked
        .into_iter()
        .filter_map(|f| f.into_path().ok())
        .filter_map(|p| g.grant_file(&p))
        .map(|p| s(&p))
        .collect();
    state.persist(&g);
    Ok(out)
}

#[tauri::command]
fn remove_workspace(state: St, root: String) {
    let mut g = state.grants();
    g.roots.retain(|r| s(r) != root);
    state.persist(&g);
}

#[tauri::command]
async fn list_tree(state: St<'_>, root: String) -> R<Vec<docs::Node>> {
    let p = state.any(&root)?;
    Ok(docs::tree(&p, 0, &mut 5000))
}

#[derive(serde::Serialize)]
struct FileData {
    content: String,
    mtime: u64,
}

#[tauri::command]
fn read_file(state: St, path: String) -> R<FileData> {
    let p = state.doc(&path)?;
    let bytes = std::fs::read(&p).map_err(err)?;
    let content = String::from_utf8(bytes).map_err(|_| "This file is not UTF-8 text, so it was left untouched")?;
    Ok(FileData { content, mtime: docs::mtime(&p) })
}

#[tauri::command]
fn write_file(state: St, path: String, content: String, expected: Option<u64>) -> R<u64> {
    let p = state.doc(&path)?;
    if let Some(expected) = expected {
        if !p.exists() || docs::mtime(&p) != expected {
            return Err("CONFLICT".into());
        }
    }
    if let Ok(old) = std::fs::read_to_string(&p) {
        if old != content {
            state.db().history_add(&s(&p), &old, 120_000).map_err(err)?;
        }
    }
    docs::atomic_write(&p, &content)?;
    state.db().draft_clear(&s(&p)).map_err(err)?;
    Ok(docs::mtime(&p))
}

#[tauri::command]
fn create_file(state: St, dir: String, name: String, content: String) -> R<String> {
    let dir = state.any(&dir)?;
    let name = docs::valid_name(&name)?;
    let p = docs::unique(&dir, name.trim_end_matches(".md"), "md");
    docs::atomic_write(&p, &content)?;
    Ok(s(&p))
}

#[tauri::command]
fn create_folder(state: St, dir: String, name: String) -> R<String> {
    let dir = state.any(&dir)?;
    let p = docs::unique(&dir, docs::valid_name(&name)?, "");
    std::fs::create_dir(&p).map_err(err)?;
    Ok(s(&p))
}

fn relocate(state: &AppState, from: &Path, to: &Path) -> R<String> {
    if to.exists() && s(from).to_lowercase() != s(to).to_lowercase() {
        return Err("Something with that name already exists".into());
    }
    let was_file = from.is_file();
    std::fs::rename(from, to).map_err(err)?;
    if was_file {
        let mut g = state.grants();
        if let Some(f) = g.files.iter_mut().find(|f| f.as_path() == from) {
            *f = to.to_path_buf();
            state.persist(&g);
        }
    }
    state.db().repath(&s(from), &s(to)).map_err(err)?;
    Ok(s(to))
}

#[tauri::command]
fn rename_entry(state: St, path: String, name: String) -> R<String> {
    let from = state.any(&path)?;
    if state.is_root(&from) {
        return Err("A workspace folder can't be renamed here".into());
    }
    let mut name = docs::valid_name(&name)?.to_string();
    if from.is_file() && !access::is_text(Path::new(&name)) {
        name = format!("{name}.md");
    }
    let to = from.with_file_name(name);
    relocate(&state, &from, &to)
}

#[tauri::command]
fn move_entry(state: St, path: String, dir: String) -> R<String> {
    let from = state.any(&path)?;
    let dir = state.any(&dir)?;
    if state.is_root(&from) || !dir.is_dir() || dir.starts_with(&from) {
        return Err("It can't be moved there".into());
    }
    let to = dir.join(from.file_name().ok_or("Invalid path")?);
    if to == from {
        return Ok(s(&to));
    }
    relocate(&state, &from, &to)
}

#[tauri::command]
fn remove_entry(state: St, path: String) -> R<()> {
    let p = state.any(&path)?;
    if state.is_root(&p) {
        return Err("A workspace folder can't be deleted from Lembar".into());
    }
    #[cfg(desktop)]
    trash::delete(&p).map_err(err)?;
    #[cfg(mobile)]
    {
        let bin = state.data_dir.join("trash");
        std::fs::create_dir_all(&bin).map_err(err)?;
        let name = p.file_name().ok_or("Invalid path")?.to_string_lossy();
        std::fs::rename(&p, bin.join(format!("{}-{name}", db::now()))).map_err(err)?;
    }
    Ok(())
}

#[tauri::command]
async fn search(state: St<'_>, query: String) -> R<Vec<docs::Hit>> {
    Ok(docs::search(&granted(&state), &query))
}

#[tauri::command]
async fn tags(state: St<'_>) -> R<Vec<docs::Tag>> {
    Ok(docs::tag_index(&granted(&state)))
}

/// Every document the user has opened.
fn granted(state: &AppState) -> Vec<PathBuf> {
    let grants = state.grants().clone();
    let mut paths = vec![];
    for root in &grants.roots {
        docs::files(&docs::tree(root, 0, &mut 5000), &mut paths);
    }
    for f in grants.files {
        if f.is_file() && !paths.contains(&f) {
            paths.push(f);
        }
    }
    paths
}

/// A linked file: anything beside the document, or elsewhere inside a granted folder.
fn linked(state: &AppState, doc: &str, src: &str) -> R<PathBuf> {
    let doc = state.doc(doc)?;
    let real = attach::resolve(&doc, src)?;
    if !real.starts_with(doc.parent().ok_or("Invalid path")?) {
        state.grants().check(&s(&real))?;
    }
    Ok(real)
}

fn extension(p: &Path) -> String {
    p.extension().and_then(|e| e.to_str()).unwrap_or("").to_ascii_lowercase()
}

/// Local images referenced by a document, returned as data URLs.
#[tauri::command]
fn read_asset(state: St, doc: String, src: String) -> R<String> {
    let real = linked(&state, &doc, &src)?;
    let mime = match extension(&real).as_str() {
        "png" => "image/png",
        "jpg" | "jpeg" => "image/jpeg",
        "gif" => "image/gif",
        "webp" => "image/webp",
        "svg" => "image/svg+xml",
        "avif" => "image/avif",
        "bmp" => "image/bmp",
        _ => return Err("Not an image".into()),
    };
    if std::fs::metadata(&real).map_err(err)?.len() > 40_000_000 {
        return Err("Image too large".into());
    }
    let data = base64::engine::general_purpose::STANDARD.encode(std::fs::read(&real).map_err(err)?);
    Ok(format!("data:{mime};base64,{data}"))
}

/// Video and audio are streamed, so only that one file is opened to the asset protocol.
#[tauri::command]
fn media_path(app: AppHandle, state: St, doc: String, src: String) -> R<String> {
    let real = linked(&state, &doc, &src)?;
    if !["mp4", "webm", "mov", "m4v", "ogv", "mp3", "wav", "m4a", "ogg", "flac", "aac"].contains(&extension(&real).as_str()) {
        return Err("Not a video or audio file".into());
    }
    app.asset_protocol_scope().allow_file(&real).map_err(err)?;
    Ok(s(&real))
}

/// Opens everyday documents; anything that might run is only shown in its folder.
#[tauri::command]
fn open_asset(app: AppHandle, state: St, doc: String, src: String) -> R<()> {
    let real = linked(&state, &doc, &src)?;
    if !real.is_file() {
        return Err("That file is missing".into());
    }
    let safe = ["pdf", "docx", "xlsx", "pptx", "odt", "ods", "odp", "csv", "png", "jpg", "jpeg", "gif", "webp", "mp4", "webm", "mov", "mp3", "wav", "m4a"];
    if safe.contains(&extension(&real).as_str()) {
        app.opener().open_path(s(&real), None::<&str>).map_err(err)
    } else {
        app.opener().reveal_item_in_dir(real).map_err(err)
    }
}

/// A pasted file arrives as the raw request body, so large videos are not turned into JSON.
#[tauri::command]
fn save_asset(state: St, request: tauri::ipc::Request) -> R<String> {
    let header = |key: &str| -> R<String> {
        let value = request.headers().get(key).and_then(|v| v.to_str().ok()).ok_or("Missing file details")?;
        Ok(percent_encoding::percent_decode_str(value).decode_utf8().map_err(err)?.into_owned())
    };
    let tauri::ipc::InvokeBody::Raw(bytes) = request.body() else { return Err("Expected file bytes".into()) };
    attach::save(&state.doc(&header("doc")?)?, &header("name")?, bytes)
}

#[tauri::command]
async fn attach_dropped(state: St<'_>, doc: String) -> R<Vec<String>> {
    let doc = state.doc(&doc)?;
    let files = std::mem::take(&mut *state.dropped.lock().unwrap_or_else(|e| e.into_inner()));
    files.iter().map(|f| attach::copy(&doc, f)).collect()
}

#[tauri::command]
fn import_text(state: St, name: String, content: String) -> R<String> {
    let stem = name.rsplit_once('.').map(|(a, _)| a).unwrap_or(&name);
    let p = docs::unique(&state.default_root, docs::valid_name(stem).unwrap_or("Imported"), "md");
    docs::atomic_write(&p, &content)?;
    let mut g = state.grants();
    g.grant_root(&state.default_root);
    state.persist(&g);
    Ok(s(&p))
}

#[tauri::command]
fn kv_get(state: St, key: String) -> R<Option<String>> {
    state.db().kv_get(&format!("ui.{key}")).map_err(err)
}

#[tauri::command]
fn kv_set(state: St, key: String, value: String) -> R<()> {
    state.db().kv_set(&format!("ui.{key}"), &value).map_err(err)
}

#[tauri::command]
fn draft_save(state: St, path: String, content: String) -> R<()> {
    let p = state.doc(&path)?;
    state.db().draft_save(&s(&p), &content).map_err(err)
}

#[tauri::command]
fn draft_clear(state: St, path: String) -> R<()> {
    state.db().draft_clear(&path).map_err(err)
}

#[tauri::command]
fn drafts(state: St) -> R<Vec<db::Draft>> {
    state.db().drafts().map_err(err)
}

#[tauri::command]
fn history_add(state: St, path: String, content: String) -> R<()> {
    let p = state.doc(&path)?;
    state.db().history_add(&s(&p), &content, 0).map_err(err)
}

#[tauri::command]
fn history_list(state: St, path: String) -> R<Vec<db::Version>> {
    let p = state.doc(&path)?;
    state.db().history_list(&s(&p)).map_err(err)
}

#[tauri::command]
fn history_get(state: St, id: i64) -> R<String> {
    let (path, content) = state.db().history_get(id).map_err(err)?;
    state.doc(&path)?;
    Ok(content)
}

#[tauri::command]
async fn export_file(app: AppHandle, name: String, content: String) -> R<Option<String>> {
    if !name.ends_with(".html") && !name.ends_with(".md") {
        return Err("Unsupported export type".into());
    }
    #[cfg(desktop)]
    {
        use tauri_plugin_dialog::DialogExt;
        let ext = if name.ends_with(".html") { "html" } else { "md" };
        let Some(f) = app.dialog().file().set_file_name(&name).add_filter(ext, &[ext]).blocking_save_file() else {
            return Ok(None);
        };
        let p = f.into_path().map_err(err)?;
        if p.extension().and_then(|e| e.to_str()) != Some(ext) {
            return Err(format!("Please keep the .{ext} extension"));
        }
        docs::atomic_write(&p, &content)?;
        *app.state::<AppState>().exported.lock().unwrap_or_else(|e| e.into_inner()) = Some(p.clone());
        Ok(Some(s(&p)))
    }
    #[cfg(target_os = "android")]
    {
        use std::io::Write;
        use tauri_plugin_dialog::DialogExt;
        use tauri_plugin_fs::FsExt;
        let ext = if name.ends_with(".html") { "html" } else { "md" };
        let Some(f) = app.dialog().file().set_file_name(&name).add_filter(ext, &[ext]).blocking_save_file() else {
            return Ok(None);
        };
        // A content URI, not a path: only the fs plugin can write to it.
        let target = f.to_string();
        let mut options = tauri_plugin_fs::OpenOptions::new();
        options.write(true).truncate(true);
        app.fs().open(f, options).and_then(|mut file| file.write_all(content.as_bytes())).map_err(err)?;
        *app.state::<AppState>().exported.lock().unwrap_or_else(|e| e.into_inner()) = Some(PathBuf::from(&target));
        Ok(Some(target))
    }
    #[cfg(target_os = "ios")]
    {
        let dir = app.state::<AppState>().default_root.join("Exports");
        std::fs::create_dir_all(&dir).map_err(err)?;
        let p = dir.join(docs::valid_name(&name)?);
        docs::atomic_write(&p, &content)?;
        Ok(Some(s(&p)))
    }
}

/// Where this program is, for the command that connects an agent to it.
#[tauri::command]
fn app_path() -> R<String> {
    if cfg!(mobile) {
        return Err("Agents connect to the desktop app".into());
    }
    Ok(s(&std::env::current_exe().map_err(err)?))
}

#[tauri::command]
fn print_page(window: WebviewWindow) -> R<()> {
    #[cfg(desktop)]
    {
        window.print().map_err(err)
    }
    #[cfg(target_os = "android")]
    {
        android::print(&window)
    }
    #[cfg(target_os = "ios")]
    {
        let _ = window;
        Err("PDF export is not available on iOS. Export HTML here instead.".into())
    }
}

#[tauri::command]
fn open_external(app: AppHandle, url: String) -> R<()> {
    let ok = ["https://", "http://", "mailto:"].iter().any(|p| url.starts_with(p));
    if !ok {
        return Err("Only web and mail links can be opened".into());
    }
    app.opener().open_url(url, None::<&str>).map_err(err)
}

#[tauri::command]
fn reveal(app: AppHandle, path: String) -> R<()> {
    let p = app.state::<AppState>().any(&path)?;
    app.opener().reveal_item_in_dir(p).map_err(err)
}

/// Shows the last export in the file manager, or opens it on Android. Takes no path, so it can reveal nothing else.
#[tauri::command]
fn reveal_export(app: AppHandle) -> R<()> {
    let p = app.state::<AppState>().exported.lock().unwrap_or_else(|e| e.into_inner()).clone();
    let p = p.ok_or("Nothing was exported yet")?;
    #[cfg(desktop)]
    {
        app.opener().reveal_item_in_dir(p).map_err(err)
    }
    #[cfg(target_os = "android")]
    {
        android::view(&app.get_webview_window("main").ok_or("No window")?, s(&p))
    }
    #[cfg(target_os = "ios")]
    {
        let _ = p;
        Err("Use Save / share instead".into())
    }
}

fn setup(app: &mut tauri::App) -> Result<(), Box<dyn std::error::Error>> {
    let data_dir = app.path().app_data_dir()?;
    std::fs::create_dir_all(&data_dir)?;
    let db = Db::open(&data_dir.join("lembar.db"))?;
    let base = if cfg!(mobile) { data_dir.clone() } else { app.path().document_dir().unwrap_or_else(|_| data_dir.clone()) };
    let default_root = base.join("Lembar Notes");
    let first_run = db.kv_get("grants")?.is_none();
    let mut grants: Grants = db.kv_get("grants")?.and_then(|j| serde_json::from_str(&j).ok()).unwrap_or_default();
    std::fs::create_dir_all(&default_root)?;
    let default_root = access::normalize(&default_root)?;
    if first_run {
        let welcome = default_root.join("Welcome to Lembar.md");
        if !welcome.exists() {
            docs::atomic_write(&welcome, WELCOME)?;
        }
    }
    // iOS moves the app container on every install or update, which strands the stored paths.
    if first_run || cfg!(mobile) {
        grants.roots.retain(|r| r.is_dir());
        grants.grant_root(&default_root);
        db.kv_set("grants", &serde_json::to_string(&grants)?)?;
    }
    app.manage(AppState {
        db: Mutex::new(db),
        grants: Mutex::new(grants),
        data_dir,
        default_root,
        pending: Mutex::new(vec![]),
        dropped: Mutex::new(vec![]),
        exported: Mutex::new(None),
    });
    let args: Vec<PathBuf> = std::env::args_os().skip(1).map(PathBuf::from).filter(|p| p.is_file()).collect();
    receive(app.handle(), args.iter().filter_map(|p| dunce::canonicalize(p).ok()).collect());
    #[cfg(any(target_os = "macos", target_os = "ios", target_os = "android"))]
    {
        let early = std::mem::take(&mut *EARLY.lock().unwrap_or_else(|e| e.into_inner()));
        opened(app.handle(), early);
    }
    Ok(())
}

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    // Before any window or plugin: an agent launched us to serve notes over stdio.
    #[cfg(desktop)]
    if std::env::args().nth(1).as_deref() == Some("--mcp") {
        return mcp::serve(std::env::args().any(|a| a == "--write"));
    }
    let builder = tauri::Builder::default();
    // Must be the first plugin: a second launch hands its files to the open window.
    #[cfg(desktop)]
    let builder = builder.plugin(tauri_plugin_single_instance::init(|app, args, cwd| {
        let cwd = PathBuf::from(cwd);
        receive(app, args.iter().skip(1).map(|a| cwd.join(a)).filter(|p| p.is_file()).collect());
        if let Some(w) = app.get_webview_window("main") {
            let _ = w.unminimize();
            let _ = w.set_focus();
        }
    }));
    // Only used from Rust: the webview is granted none of its commands.
    #[cfg(target_os = "android")]
    let builder = builder.plugin(tauri_plugin_fs::init());
    let app = builder
        .plugin(tauri_plugin_dialog::init())
        .plugin(tauri_plugin_opener::init())
        .setup(setup)
        .on_window_event(|window, event| {
            if let tauri::WindowEvent::DragDrop(tauri::DragDropEvent::Drop { paths, position }) = event {
                receive(window.app_handle(), paths.clone());
                // Everything that is not a document can be attached to the open one.
                let files: Vec<PathBuf> = paths.iter().filter(|p| p.is_file() && !access::is_text(p)).cloned().collect();
                if let (false, Some(state)) = (files.is_empty(), window.try_state::<AppState>()) {
                    *state.dropped.lock().unwrap_or_else(|e| e.into_inner()) = files;
                    let _ = window.emit("drop-files", (position.x, position.y));
                }
            }
        })
        .invoke_handler(tauri::generate_handler![
            boot, take_pending, pick_workspace, pick_files, remove_workspace, list_tree, read_file, write_file,
            create_file, create_folder, rename_entry, move_entry, remove_entry, search, tags, read_asset, media_path, open_asset, save_asset, attach_dropped, import_text,
            kv_get, kv_set, draft_save, draft_clear, drafts, history_add, history_list, history_get, export_file,
            print_page, open_external, reveal, reveal_export, app_path
        ])
        .build(tauri::generate_context!())
        .expect("error while starting Lembar");
    app.run(|_handle, _event| {
        #[cfg(any(target_os = "macos", target_os = "ios", target_os = "android"))]
        if let tauri::RunEvent::Opened { urls } = _event {
            opened(_handle, urls);
        }
    });
}
