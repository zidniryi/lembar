<p align="center">
  <img src="docs/icon.png" alt="Lembar logo" width="120">
</p>

<h1 align="center">Lembar</h1>

<p align="center">
  <em>A clean sheet for your Markdown.</em><br>
  A calm, local-first reader and editor built with Tauri 2, React, TypeScript, CodeMirror 6 and Rust.
</p>

<p align="center">
  <strong>Written in Rust. Very powerful and very light.</strong><br>
  2.9 MB installer · 5.7 MB app
</p>

<sub>Sizes are for the Windows x64 build of version 0.1.0. The core is Rust and the interface is TypeScript, drawn by the system WebView (WebView2 on Windows), which is not counted in these sizes.</sub>

<p align="center">
  <img src="docs/screenshots/showcase.png" alt="Lembar: the Write view, the graph view and the phone layout" width="100%">
</p>

## Download

Get the installers from the [latest release](https://github.com/zidniryi/lembar/releases/latest). Sizes are for version 0.1.0.

| Platform | File | Size |
| --- | --- | --- |
| macOS (Apple Silicon and Intel) | `universal.dmg` | 6.8 MB |
| Windows 10 and 11, x64 | `x64-setup.exe` or `x64_en-US.msi` | 2.9 MB / 3.6 MB |
| Debian, Ubuntu | `amd64.deb` or `arm64.deb` | 4 MB |
| Fedora, RHEL | `x86_64.rpm` or `aarch64.rpm` | 4 MB |
| Other Linux | `amd64.AppImage` or `aarch64.AppImage` | about 80 MB |
| Android | `android.apk` | 14.5 MB |

### First launch

Lembar is not notarized or code signed yet, so your system warns you the first time.

**macOS** may say Lembar is "damaged" or can't be verified. Move it to Applications, then run this once:

```sh
xattr -cr /Applications/Lembar.app
```

**Windows** SmartScreen may flag the installer. Click **More info**, then **Run anyway**.

**Android** warns about installing from an unknown source, because Lembar is not on the Play Store. Allow it in the install prompt.

## Write and read

Markdown marks step aside until your cursor reaches them. The text on disk stays exactly as you typed it.

<table>
<tr>
<td width="50%" align="center" valign="top"><a href="docs/screenshots/01-write.png"><img src="docs/screenshots/01-write.png" alt="Write"></a><br><sub>Write</sub></td>
<td width="50%" align="center" valign="top"><a href="docs/screenshots/02-source.png"><img src="docs/screenshots/02-source.png" alt="Source, dark"></a><br><sub>Source, dark</sub></td>
</tr>
<tr>
<td width="50%" align="center" valign="top"><a href="docs/screenshots/03-split.png"><img src="docs/screenshots/03-split.png" alt="Split view"></a><br><sub>Split view</sub></td>
<td width="50%" align="center" valign="top"><a href="docs/screenshots/04-read-sepia.png"><img src="docs/screenshots/04-read-sepia.png" alt="Reading, sepia"></a><br><sub>Reading, sepia</sub></td>
</tr>
<tr>
<td width="50%" align="center" valign="top"><a href="docs/screenshots/17-zen.png"><img src="docs/screenshots/17-zen.png" alt="Zen mode"></a><br><sub>Zen mode</sub></td>
<td width="50%" align="center" valign="top"><a href="docs/screenshots/18-sepia-write.png"><img src="docs/screenshots/18-sepia-write.png" alt="Writing in sepia"></a><br><sub>Writing in sepia</sub></td>
</tr>
</table>

## Pictures, video and files

Paste a screenshot, or drag files onto the page. Lembar copies them into an `assets` folder beside the document and writes an ordinary relative link, so the Markdown still works elsewhere. Images show in place, video and audio play, other files become links.

## Use your notes with AI

**Export for AI** copies a document, and the notes it links to, in a form a model can tell apart.

Lembar is also an [MCP](https://modelcontextprotocol.io) server. Open the **AI** dialog and copy the command, for Claude Code:

```sh
claude mcp add --scope user lembar -- "<path to Lembar>" --mcp
```

Agents get `search_notes`, `list_notes`, `read_note` and `linked_notes`, limited to the folders and files opened in Lembar. The server is read only. What an agent reads is sent to its model provider.

## See how your notes connect

Links between documents become a graph. Here: 381 documents and 1,020 links. Pinch, scroll or `Ctrl` `+` `-` `0` to zoom, click a dot to open it.

<table>
<tr>
<td width="50%" align="center" valign="top"><a href="docs/screenshots/05-graph.png"><img src="docs/screenshots/05-graph.png" alt="Graph"></a><br><sub>Graph</sub></td>
<td width="50%" align="center" valign="top"><a href="docs/screenshots/06-graph-zoom.png"><img src="docs/screenshots/06-graph-zoom.png" alt="Zoomed in, dark"></a><br><sub>Zoomed in, dark</sub></td>
</tr>
</table>

## Find your way

Command palette, full-text search, outline and export.

<table>
<tr>
<td width="50%" align="center" valign="top"><a href="docs/screenshots/07-palette.png"><img src="docs/screenshots/07-palette.png" alt="Command palette"></a><br><sub>Command palette</sub></td>
<td width="50%" align="center" valign="top"><a href="docs/screenshots/09-search.png"><img src="docs/screenshots/09-search.png" alt="Search all documents"></a><br><sub>Search all documents</sub></td>
</tr>
<tr>
<td width="50%" align="center" valign="top"><a href="docs/screenshots/10-outline.png"><img src="docs/screenshots/10-outline.png" alt="Outline"></a><br><sub>Outline</sub></td>
<td width="50%" align="center" valign="top"><a href="docs/screenshots/14-document-menu.png"><img src="docs/screenshots/14-document-menu.png" alt="Document menu"></a><br><sub>Document menu</sub></td>
</tr>
<tr>
<td width="50%" align="center" valign="top"><a href="docs/screenshots/16-export.png"><img src="docs/screenshots/16-export.png" alt="Export to HTML or PDF"></a><br><sub>Export to HTML or PDF</sub></td>
<td width="50%" align="center" valign="top"><a href="docs/screenshots/19-empty.png"><img src="docs/screenshots/19-empty.png" alt="A clean sheet"></a><br><sub>A clean sheet</sub></td>
</tr>
</table>

## Make it yours

Presets, four themes, typography and shortcuts.

<table>
<tr>
<td width="33%" align="center" valign="top"><a href="docs/screenshots/08-settings.png"><img src="docs/screenshots/08-settings.png" alt="Settings"></a><br><sub>Settings</sub></td>
<td width="33%" align="center" valign="top"><a href="docs/screenshots/11-settings-dark.png"><img src="docs/screenshots/11-settings-dark.png" alt="Settings, dark"></a><br><sub>Settings, dark</sub></td>
<td width="33%" align="center" valign="top"><a href="docs/screenshots/13-shortcuts.png"><img src="docs/screenshots/13-shortcuts.png" alt="Keyboard shortcuts"></a><br><sub>Keyboard shortcuts</sub></td>
</tr>
</table>

| Shortcut | Does |
| --- | --- |
| `Ctrl P` | Command palette and quick open |
| `Ctrl N` / `Ctrl O` | New document / open file |
| `Ctrl E` | Switch between reading and writing |
| `Ctrl Alt G` | Graph view |
| `Ctrl +` `Ctrl -` `Ctrl 0` | Zoom the graph |
| `Ctrl Shift D` | Focus mode |
| `Ctrl Alt Z` | Zen mode |
| `Ctrl Shift /` | All shortcuts |

On macOS use `Cmd` in place of `Ctrl`.

## Small screens too

The responsive layout, with bottom navigation and a formatting bar.

<table>
<tr>
<td width="25%" align="center" valign="top"><a href="docs/screenshots/m1-read.png"><img src="docs/screenshots/m1-read.png" alt="Reading"></a><br><sub>Reading</sub></td>
<td width="25%" align="center" valign="top"><a href="docs/screenshots/m2-write.png"><img src="docs/screenshots/m2-write.png" alt="Writing, dark"></a><br><sub>Writing, dark</sub></td>
<td width="25%" align="center" valign="top"><a href="docs/screenshots/m3-library.png"><img src="docs/screenshots/m3-library.png" alt="Library"></a><br><sub>Library</sub></td>
<td width="25%" align="center" valign="top"><a href="docs/screenshots/m4-search.png"><img src="docs/screenshots/m4-search.png" alt="Search"></a><br><sub>Search</sub></td>
</tr>
</table>
<table>
<tr>
<td width="25%" align="center" valign="top"><a href="docs/screenshots/m5-sepia.png"><img src="docs/screenshots/m5-sepia.png" alt="Sepia"></a><br><sub>Sepia</sub></td>
<td width="25%" align="center" valign="top"><a href="docs/screenshots/m6-settings.png"><img src="docs/screenshots/m6-settings.png" alt="Settings"></a><br><sub>Settings</sub></td>
<td width="25%" align="center" valign="top"><a href="docs/screenshots/m7-menu.png"><img src="docs/screenshots/m7-menu.png" alt="Document menu"></a><br><sub>Document menu</sub></td>
<td width="25%" align="center" valign="top"><a href="docs/screenshots/t1-tablet-graph.png"><img src="docs/screenshots/t1-tablet-graph.png" alt="Graph on a tablet"></a><br><sub>Graph on a tablet</sub></td>
</tr>
</table>

<sub>Desktop screens come from the Windows app with a real folder of Markdown open. Phone and tablet images are the same layout at those screen sizes.</sub>

## Develop

```sh
npm install
npm run tauri dev     # desktop app
npm run dev           # UI only, in a browser (data kept in localStorage)
```

## Test and build

```sh
npm test
cargo test --manifest-path src-tauri/Cargo.toml
npm run tauri build   # installer in src-tauri/target/release/bundle
```

## Android

Needs the Android SDK, NDK and JDK 17, with `ANDROID_HOME`, `NDK_HOME` and `JAVA_HOME` set.

```sh
npx tauri android init
cp -R src-tauri/icons/android/* src-tauri/gen/android/app/src/main/res/
npx tauri android build --apk --target aarch64
```

The release APK is unsigned: sign it with `apksigner` before installing. A file opened from another app is copied into `Lembar Notes/Opened`, and edits stay in that copy.

## CI and releases

- `.github/workflows/ci.yml` runs tests and a frontend build on every pull request and push to `main`, with the Rust tests on Windows, macOS and Linux.
- `.github/workflows/release.yml` runs on a `v*` tag. It repeats CI, builds Windows, macOS (universal), Linux (x86_64 and arm64) and Android packages, and publishes the release once all of them succeed.

To release, set the same version in `src-tauri/tauri.conf.json`, `src-tauri/Cargo.toml` and `package.json`, commit, then:

```sh
git tag v0.1.0
git push origin v0.1.0
```

The installers are not code signed, so Windows and macOS warn on first launch.

To let a new APK update an installed one, every release has to be signed with the same key. Create it once, keep a backup, and store it in the repository secrets:

```sh
keytool -genkeypair -keystore lembar.keystore -alias lembar -keyalg RSA -keysize 2048 -validity 10000
base64 -i lembar.keystore | gh secret set ANDROID_KEYSTORE_BASE64
gh secret set ANDROID_KEYSTORE_PASSWORD
```

Without those secrets the APK is signed with a one-off key.

## Layout

| Folder | Holds |
| --- | --- |
| `src/shell`, `src/App.tsx` | Window layout, tabs, mobile navigation |
| `src/sidebar` | Library, search, outline, file actions |
| `src/editor` | CodeMirror setup, Write mode decorations, formatting commands |
| `src/reader` | Markdown rendering and the reading view |
| `src/graph` | `[[wiki]]` links and the graph view |
| `src/workspace` | State, autosave, recovery, workspaces |
| `src/native` | Bridge to Rust, plus a browser fallback |
| `src/palette`, `src/settings`, `src/history`, `src/export`, `src/ui` | The rest of the interface |
| `src-tauri/src` | Scoped file access (`access.rs`), documents (`docs.rs`), SQLite (`db.rs`), commands (`lib.rs`) |

## Design decisions

- **Your text is never rewritten.** Write mode only decorates the source. Line endings and BOM are preserved.
- **The webview has no general filesystem access.** It can reach only what you opened through a native dialog, drag and drop, or "open with".
- **Nothing is lost quietly.** Writes are atomic, unsaved text is drafted to SQLite, external changes raise a conflict banner, and deletes go to the trash.

## Platform status

- **Windows:** primary target.
- **macOS:** opening a Markdown file with Lembar was tested on Apple Silicon.
- **Linux:** the `.deb` was built and opening a file was tested on Debian in a container, on x86_64 and arm64.
- **Android:** builds, and opening a Markdown file with Lembar was tested on an arm64 emulator (API 36). Not yet tried on a physical device.
- **iOS:** responsive layout and mobile code paths exist. The project has not been generated (`tauri ios init`) or tested. PDF export is desktop only.
