//! Files pasted or dropped into a document are copied to `assets/` beside it.
use crate::access::normalize;
use crate::docs::unique;
use std::fs;
use std::io::Write;
use std::path::{Component, Path, PathBuf};

const FOLDER: &str = "assets";

/// A file name that is safe on every system and needs no escaping beyond URL encoding.
pub fn safe_name(name: &str) -> String {
    let cleaned: String = name
        .chars()
        .map(|c| if c.is_alphanumeric() || "._-".contains(c) { c } else { '-' })
        .collect();
    let mut cleaned = cleaned;
    while cleaned.contains("--") {
        cleaned = cleaned.replace("--", "-");
    }
    let cleaned = cleaned.trim_matches(|c| c == '.' || c == '-');
    if cleaned.is_empty() {
        return "file".into();
    }
    // Keep the end, so a long name does not lose its extension.
    let skip = cleaned.chars().count().saturating_sub(80);
    cleaned.chars().skip(skip).collect()
}

fn destination(doc: &Path, name: &str) -> Result<(PathBuf, String), String> {
    let base = doc.parent().ok_or("Invalid path")?;
    let dir = base.join(FOLDER);
    fs::create_dir_all(&dir).map_err(|e| e.to_string())?;
    // An `assets` link pointing elsewhere must not redirect the write.
    if !normalize(&dir)?.starts_with(base) {
        return Err("The assets folder points outside this folder".into());
    }
    let name = safe_name(name);
    let (stem, ext) = name.rsplit_once('.').unwrap_or((&name, ""));
    let stem = stem.trim_matches('-');
    let path = unique(&dir, if stem.is_empty() { "file" } else { stem }, ext);
    let file = path.file_name().ok_or("Invalid path")?.to_string_lossy().into_owned();
    Ok((path, format!("{FOLDER}/{file}")))
}

/// Saves bytes beside the document and returns the relative link. Never overwrites.
pub fn save(doc: &Path, name: &str, bytes: &[u8]) -> Result<String, String> {
    let (path, rel) = destination(doc, name)?;
    let mut file = fs::OpenOptions::new().write(true).create_new(true).open(&path).map_err(|e| e.to_string())?;
    file.write_all(bytes).map_err(|e| e.to_string())?;
    Ok(rel)
}

pub fn copy(doc: &Path, from: &Path) -> Result<String, String> {
    let name = from.file_name().ok_or("Invalid path")?.to_string_lossy();
    let (path, rel) = destination(doc, &name)?;
    fs::copy(from, &path).map_err(|e| e.to_string())?;
    Ok(rel)
}

/// The file a relative link in a document points at.
pub fn resolve(doc: &Path, src: &str) -> Result<PathBuf, String> {
    let mut full = doc.parent().ok_or("Invalid path")?.to_path_buf();
    for part in Path::new(src).components() {
        match part {
            Component::ParentDir => {
                full.pop();
            }
            Component::CurDir => {}
            other => full.push(other),
        }
    }
    normalize(&full)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn saved_beside_the_document_without_overwriting() {
        let d = tempfile::tempdir().unwrap();
        let root = normalize(d.path()).unwrap();
        let doc = root.join("note.md");
        assert_eq!(save(&doc, "my photo (1).png", b"a").unwrap(), "assets/my-photo-1.png");
        assert_eq!(save(&doc, "my photo (1).png", b"b").unwrap(), "assets/my-photo-1 2.png");
        assert_eq!(fs::read(resolve(&doc, "assets/my-photo-1.png").unwrap()).unwrap(), b"a");
        assert_eq!(safe_name("../../evil.exe"), "evil.exe");
        assert_eq!(safe_name("..."), "file");
    }
}
