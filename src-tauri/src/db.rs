//! SQLite: settings, crash-recovery drafts and version history.
use rusqlite::{params, Connection, OptionalExtension};
use std::path::Path;
use std::time::{SystemTime, UNIX_EPOCH};

#[derive(serde::Serialize)]
pub struct Draft {
    pub path: String,
    pub content: String,
    pub updated: i64,
}

#[derive(serde::Serialize)]
pub struct Version {
    pub id: i64,
    pub created: i64,
    pub size: i64,
}

pub struct Db(Connection);

pub fn now() -> i64 {
    SystemTime::now().duration_since(UNIX_EPOCH).map(|d| d.as_millis() as i64).unwrap_or(0)
}

type R<T> = rusqlite::Result<T>;

impl Db {
    pub fn open(path: &Path) -> R<Self> {
        Self::init(Connection::open(path)?)
    }

    fn init(c: Connection) -> R<Self> {
        c.execute_batch(
            "PRAGMA journal_mode=WAL;
             CREATE TABLE IF NOT EXISTS kv(key TEXT PRIMARY KEY, value TEXT NOT NULL);
             CREATE TABLE IF NOT EXISTS drafts(path TEXT PRIMARY KEY, content TEXT NOT NULL, updated INTEGER NOT NULL);
             CREATE TABLE IF NOT EXISTS history(id INTEGER PRIMARY KEY, path TEXT NOT NULL, content TEXT NOT NULL, created INTEGER NOT NULL);
             CREATE INDEX IF NOT EXISTS history_path ON history(path, id);",
        )?;
        Ok(Db(c))
    }

    pub fn kv_get(&self, key: &str) -> R<Option<String>> {
        self.0.query_row("SELECT value FROM kv WHERE key=?1", [key], |r| r.get(0)).optional()
    }

    pub fn kv_set(&self, key: &str, value: &str) -> R<()> {
        self.0.execute("INSERT OR REPLACE INTO kv VALUES(?1,?2)", [key, value]).map(drop)
    }

    pub fn draft_save(&self, path: &str, content: &str) -> R<()> {
        self.0.execute("INSERT OR REPLACE INTO drafts VALUES(?1,?2,?3)", params![path, content, now()]).map(drop)
    }

    pub fn draft_clear(&self, path: &str) -> R<()> {
        self.0.execute("DELETE FROM drafts WHERE path=?1", [path]).map(drop)
    }

    pub fn drafts(&self) -> R<Vec<Draft>> {
        let mut q = self.0.prepare("SELECT path, content, updated FROM drafts ORDER BY updated DESC")?;
        let rows = q.query_map([], |r| Ok(Draft { path: r.get(0)?, content: r.get(1)?, updated: r.get(2)? }))?;
        rows.collect()
    }

    /// Adds a snapshot unless it repeats the latest one, or the latest is younger than `min_age` ms.
    pub fn history_add(&self, path: &str, content: &str, min_age: i64) -> R<()> {
        let last: Option<(String, i64)> = self
            .0
            .query_row("SELECT content, created FROM history WHERE path=?1 ORDER BY id DESC LIMIT 1", [path], |r| Ok((r.get(0)?, r.get(1)?)))
            .optional()?;
        if let Some((body, created)) = last {
            if body == content || now() - created < min_age {
                return Ok(());
            }
        }
        self.0.execute("INSERT INTO history(path,content,created) VALUES(?1,?2,?3)", params![path, content, now()])?;
        self.0.execute(
            "DELETE FROM history WHERE path=?1 AND id NOT IN (SELECT id FROM history WHERE path=?1 ORDER BY id DESC LIMIT 50)",
            [path],
        )?;
        Ok(())
    }

    pub fn history_list(&self, path: &str) -> R<Vec<Version>> {
        let mut q = self.0.prepare("SELECT id, created, length(content) FROM history WHERE path=?1 ORDER BY id DESC")?;
        let rows = q.query_map([path], |r| Ok(Version { id: r.get(0)?, created: r.get(1)?, size: r.get(2)? }))?;
        rows.collect()
    }

    pub fn history_get(&self, id: i64) -> R<(String, String)> {
        self.0.query_row("SELECT path, content FROM history WHERE id=?1", [id], |r| Ok((r.get(0)?, r.get(1)?)))
    }

    /// Keeps drafts and history attached to a renamed file or folder.
    pub fn repath(&self, from: &str, to: &str) -> R<()> {
        let sep = std::path::MAIN_SEPARATOR.to_string();
        for table in ["history", "drafts"] {
            self.0.execute(
                &format!("UPDATE OR REPLACE {table} SET path = ?2 || substr(path, length(?1) + 1) WHERE path = ?1 OR substr(path, 1, length(?1) + 1) = ?1 || ?3"),
                params![from, to, sep],
            )?;
        }
        Ok(())
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn history_dedupes_and_follows_renames() {
        let db = Db::init(Connection::open_in_memory().unwrap()).unwrap();
        let sep = std::path::MAIN_SEPARATOR;
        let a = format!("dir{sep}a.md");
        db.history_add(&a, "1", 0).unwrap();
        db.history_add(&a, "1", 0).unwrap();
        db.history_add(&a, "2", 60_000).unwrap();
        assert_eq!(db.history_list(&a).unwrap().len(), 1);
        db.repath("dir", "moved").unwrap();
        assert_eq!(db.history_list(&format!("moved{sep}a.md")).unwrap().len(), 1);
    }
}
