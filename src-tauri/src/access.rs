//! Scoped filesystem access. The webview can only touch paths the user granted
//! through a native dialog, drag and drop, or "open with".
use std::path::{Component, Path, PathBuf};

pub const TEXT_EXTS: [&str; 4] = ["md", "markdown", "mdx", "txt"];

#[derive(Default, serde::Serialize, serde::Deserialize, Clone)]
pub struct Grants {
    pub roots: Vec<PathBuf>,
    pub files: Vec<PathBuf>,
}

pub fn is_text(path: &Path) -> bool {
    path.extension()
        .and_then(|e| e.to_str())
        .is_some_and(|e| TEXT_EXTS.contains(&e.to_ascii_lowercase().as_str()))
}

/// Canonical form of a path that may not exist yet. Rejects `..`.
pub fn normalize(path: &Path) -> Result<PathBuf, String> {
    if !path.is_absolute() || path.components().any(|c| c == Component::ParentDir) {
        return Err("Path not allowed".into());
    }
    if path.exists() {
        return dunce::canonicalize(path).map_err(|e| e.to_string());
    }
    let name = path.file_name().ok_or("Path not allowed")?;
    let parent = path.parent().ok_or("Path not allowed")?;
    Ok(normalize(parent)?.join(name))
}

impl Grants {
    pub fn check(&self, path: &str) -> Result<PathBuf, String> {
        let p = normalize(Path::new(path))?;
        if self.roots.iter().any(|r| p.starts_with(r)) || self.files.contains(&p) {
            Ok(p)
        } else {
            Err("Lembar has no access to this location".into())
        }
    }

    /// Like `check`, but only for document files.
    pub fn check_doc(&self, path: &str) -> Result<PathBuf, String> {
        let p = self.check(path)?;
        if is_text(&p) {
            Ok(p)
        } else {
            Err("Only Markdown and text files can be opened".into())
        }
    }

    pub fn grant_file(&mut self, path: &Path) -> Option<PathBuf> {
        let p = normalize(path).ok()?;
        if !p.is_file() || !is_text(&p) {
            return None;
        }
        if !self.files.contains(&p) {
            self.files.push(p.clone());
        }
        Some(p)
    }

    pub fn grant_root(&mut self, path: &Path) -> Option<PathBuf> {
        let p = normalize(path).ok()?;
        if !p.is_dir() {
            return None;
        }
        if !self.roots.contains(&p) {
            self.roots.push(p.clone());
        }
        Some(p)
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn scope_is_enforced() {
        let inside = tempfile::tempdir().unwrap();
        let outside = tempfile::tempdir().unwrap();
        let mut g = Grants::default();
        g.grant_root(inside.path()).unwrap();
        let ok = inside.path().join("a.md");
        assert!(g.check_doc(ok.to_str().unwrap()).is_ok());
        let no = outside.path().join("a.md");
        assert!(g.check_doc(no.to_str().unwrap()).is_err());
        let traversal = inside.path().join("..").join("a.md");
        assert!(g.check_doc(traversal.to_str().unwrap()).is_err());
        let exe = inside.path().join("a.exe");
        assert!(g.check_doc(exe.to_str().unwrap()).is_err());
    }
}
