//! Pure document operations (no Tauri types, unit tested).
use crate::access::is_text;
use std::fs;
use std::io::Write;
use std::path::{Path, PathBuf};
use std::time::UNIX_EPOCH;

#[derive(serde::Serialize)]
pub struct Node {
    pub name: String,
    pub path: String,
    pub dir: bool,
    pub mtime: u64,
    pub children: Vec<Node>,
}

#[derive(serde::Serialize)]
pub struct Hit {
    pub path: String,
    pub line: usize,
    pub text: String,
}

pub fn s(p: &Path) -> String {
    p.to_string_lossy().into_owned()
}

pub fn mtime(p: &Path) -> u64 {
    fs::metadata(p)
        .and_then(|m| m.modified())
        .ok()
        .and_then(|t| t.duration_since(UNIX_EPOCH).ok())
        .map(|d| d.as_millis() as u64)
        .unwrap_or(0)
}

fn skipped(name: &str) -> bool {
    name.starts_with('.') || name == "node_modules" || name == "target"
}

pub fn tree(dir: &Path, depth: usize, budget: &mut usize) -> Vec<Node> {
    let Ok(entries) = fs::read_dir(dir) else { return vec![] };
    let mut out = vec![];
    for entry in entries.flatten() {
        if *budget == 0 {
            break;
        }
        let name = entry.file_name().to_string_lossy().into_owned();
        // file_type() does not follow symlinks, so links are never traversed.
        let Ok(kind) = entry.file_type() else { continue };
        let path = entry.path();
        if skipped(&name) || kind.is_symlink() || (kind.is_file() && !is_text(&path)) {
            continue;
        }
        *budget -= 1;
        let children = if kind.is_dir() && depth < 12 { tree(&path, depth + 1, budget) } else { vec![] };
        out.push(Node { name, mtime: mtime(&path), path: s(&path), dir: kind.is_dir(), children });
    }
    out.sort_by(|a, b| b.dir.cmp(&a.dir).then_with(|| a.name.to_lowercase().cmp(&b.name.to_lowercase())));
    out
}

pub fn files(nodes: &[Node], out: &mut Vec<PathBuf>) {
    for n in nodes {
        if n.dir {
            files(&n.children, out);
        } else {
            out.push(PathBuf::from(&n.path));
        }
    }
}

pub fn search(paths: &[PathBuf], query: &str) -> Vec<Hit> {
    let q = query.to_lowercase();
    let mut hits = vec![];
    if q.is_empty() {
        return hits;
    }
    for path in paths {
        if fs::metadata(path).map(|m| m.len() > 4_000_000).unwrap_or(true) {
            continue;
        }
        let Ok(body) = fs::read_to_string(path) else { continue };
        let name_match = path.file_name().is_some_and(|n| n.to_string_lossy().to_lowercase().contains(&q));
        let mut found = 0;
        for (i, line) in body.lines().enumerate() {
            if line.to_lowercase().contains(&q) {
                hits.push(Hit { path: s(path), line: i + 1, text: line.trim().chars().take(180).collect() });
                found += 1;
                if found == 5 {
                    break;
                }
            }
        }
        if found == 0 && name_match {
            hits.push(Hit { path: s(path), line: 0, text: String::new() });
        }
        if hits.len() >= 200 {
            break;
        }
    }
    hits
}

/// Tags of a note: `tags:` in the front matter and `#tag` in the text, lowercased.
pub fn tags(body: &str) -> Vec<String> {
    let mut out: Vec<String> = vec![];
    let mut add = |raw: &str| {
        let tag = raw.trim().trim_matches(['"', '\'']).trim_start_matches('#').trim_end_matches(['/', '-']).to_lowercase();
        if tag.chars().any(char::is_alphabetic) && !out.contains(&tag) {
            out.push(tag);
        }
    };
    let mut lines = body.trim_start_matches('\u{feff}').lines().peekable();
    if lines.next_if(|l| l.trim_end() == "---").is_some() {
        let mut list = false;
        for line in lines.by_ref().take_while(|l| l.trim_end() != "---") {
            if let Some(value) = line.strip_prefix("tags:").or_else(|| line.strip_prefix("tag:")) {
                list = value.trim().is_empty();
                value.trim().trim_matches(['[', ']']).split(',').for_each(&mut add);
            } else if let Some(item) = line.trim_start().strip_prefix("- ").filter(|_| list) {
                add(item);
            } else {
                list = false;
            }
        }
    }
    let mut fence = false;
    for line in lines {
        if line.trim_start().starts_with("```") || line.trim_start().starts_with("~~~") {
            fence = !fence;
            continue;
        }
        if fence {
            continue;
        }
        // Every other piece between backticks is inline code.
        for text in line.split('`').step_by(2) {
            let mut before = ' ';
            for (i, c) in text.char_indices() {
                if c == '#' && before.is_whitespace() {
                    let rest = &text[i + 1..];
                    let end = rest.find(|c: char| !(c.is_alphanumeric() || "-_/".contains(c))).unwrap_or(rest.len());
                    add(&rest[..end]);
                }
                before = c;
            }
        }
    }
    out
}

#[derive(serde::Serialize)]
pub struct Tag {
    pub tag: String,
    pub paths: Vec<String>,
}

pub fn tag_index(paths: &[PathBuf]) -> Vec<Tag> {
    let mut all = std::collections::BTreeMap::<String, Vec<String>>::new();
    for path in paths {
        if fs::metadata(path).map(|m| m.len() > 4_000_000).unwrap_or(true) {
            continue;
        }
        let Ok(body) = fs::read_to_string(path) else { continue };
        for tag in tags(&body) {
            all.entry(tag).or_default().push(s(path));
        }
    }
    all.into_iter().map(|(tag, paths)| Tag { tag, paths }).collect()
}

/// Write through a temp file and rename, so a crash never leaves half a document.
pub fn atomic_write(path: &Path, content: &str) -> Result<(), String> {
    let name = path.file_name().ok_or("Invalid file name")?.to_string_lossy();
    let tmp = path.with_file_name(format!(".{name}.lembar-tmp"));
    let run = || -> std::io::Result<()> {
        let mut f = fs::File::create(&tmp)?;
        f.write_all(content.as_bytes())?;
        f.sync_all()?;
        if let Ok(m) = fs::metadata(path) {
            fs::set_permissions(&tmp, m.permissions())?;
        }
        fs::rename(&tmp, path)
    };
    run().map_err(|e| {
        let _ = fs::remove_file(&tmp);
        e.to_string()
    })
}

pub fn valid_name(name: &str) -> Result<&str, String> {
    let n = name.trim();
    if n.is_empty() || n.starts_with('.') || n.len() > 200 || n.chars().any(|c| "/\\:*?\"<>|".contains(c) || c.is_control()) {
        Err("That name can't be used".into())
    } else {
        Ok(n)
    }
}

/// `name.md`, then `name 2.md`, `name 3.md`, ...
pub fn unique(dir: &Path, stem: &str, ext: &str) -> PathBuf {
    let dot = if ext.is_empty() { String::new() } else { format!(".{ext}") };
    let mut p = dir.join(format!("{stem}{dot}"));
    let mut i = 2;
    while p.exists() {
        p = dir.join(format!("{stem} {i}{dot}"));
        i += 1;
    }
    p
}

/// Saves a document received as content into `dir`, reusing an identical earlier copy.
#[cfg_attr(not(target_os = "android"), allow(dead_code))]
pub fn import_once(dir: &Path, name: &str, content: &str) -> Result<PathBuf, String> {
    let (stem, ext) = match name.rsplit_once('.') {
        Some((stem, ext)) if is_text(Path::new(name)) => (stem, ext),
        _ => (name, "md"),
    };
    let stem = valid_name(stem).unwrap_or("Opened");
    fs::create_dir_all(dir).map_err(|e| e.to_string())?;
    let mut p = dir.join(format!("{stem}.{ext}"));
    let mut i = 2;
    while p.exists() {
        if fs::read_to_string(&p).is_ok_and(|old| old == content) {
            return Ok(p);
        }
        p = dir.join(format!("{stem} {i}.{ext}"));
        i += 1;
    }
    atomic_write(&p, content)?;
    Ok(p)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn write_preserves_bytes_and_search_finds_them() {
        let d = tempfile::tempdir().unwrap();
        let p = d.path().join("a.md");
        let body = "\u{feff}# Judul\r\n\r\nsecond Line\r\n";
        atomic_write(&p, body).unwrap();
        atomic_write(&p, body).unwrap();
        assert_eq!(fs::read(&p).unwrap(), body.as_bytes());
        let hits = search(&[p], "line");
        assert_eq!(hits[0].line, 3);
        assert_eq!(fs::read_dir(d.path()).unwrap().count(), 1);
    }

    #[test]
    fn opened_copies_are_not_duplicated_or_overwritten() {
        let d = tempfile::tempdir().unwrap();
        let a = import_once(d.path(), "n.md", "one").unwrap();
        assert_eq!(import_once(d.path(), "n.md", "one").unwrap(), a);
        assert_eq!(import_once(d.path(), "n.md", "two").unwrap(), d.path().join("n 2.md"));
        assert_eq!(fs::read_to_string(a).unwrap(), "one");
        assert_eq!(import_once(d.path(), "../x", "c").unwrap(), d.path().join("Opened.md"));
    }

    #[test]
    fn tags_from_front_matter_and_text() {
        let body = "---\ntitle: x\ntags: [Kerja, \"ide\"]\n---\n# Judul\nLihat #proyek/lembar dan #Kerja. Issue #12, [a](#bab) `#kode`\n```\n#juga-kode\n```\n";
        assert_eq!(tags(body), ["kerja", "ide", "proyek/lembar"]);
        assert_eq!(tags("---\ntags:\n  - a\n  - b\nother:\n  - c\n---\n"), ["a", "b"]);
    }

    #[test]
    fn names() {
        assert!(valid_name("../x").is_err());
        assert!(valid_name("Catatan baru").is_ok());
        let d = tempfile::tempdir().unwrap();
        fs::write(d.path().join("n.md"), "").unwrap();
        assert_eq!(unique(d.path(), "n", "md"), d.path().join("n 2.md"));
    }
}
