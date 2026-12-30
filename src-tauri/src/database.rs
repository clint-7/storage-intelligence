//! SQLite-compatible persistence using Turso (pure Rust, no C compiler required).
//!
//! All calls block on one shared Tokio runtime and one connection guarded by a
//! Tokio mutex. That keeps SQL writes serialized and matches SQLite's single-writer model.

use crate::model::*;
use crate::util;
use std::future::Future;
use std::sync::OnceLock;
use tokio::runtime::Runtime;
use tokio::sync::Mutex;
use turso::{Builder, Connection, Row};

fn runtime() -> &'static Runtime {
    static RT: OnceLock<Runtime> = OnceLock::new();
    RT.get_or_init(|| {
        tokio::runtime::Builder::new_multi_thread()
            .worker_threads(2)
            .enable_all()
            .build()
            .expect("create Tokio runtime for the database")
    })
}

fn dbe<E: std::fmt::Display>(e: E) -> String {
    format!("Database error: {}", e)
}

/// One file row ready to be inserted into the `files` table.
#[derive(Debug, Clone)]
pub struct NewFile {
    pub path: String,
    pub name: String,
    pub ext: String,
    pub category: String,
    pub size_bytes: u64,
    pub modified_at: i64,
    pub accessed_at: i64,
    pub is_temp: bool,
    pub is_cache: bool,
    pub temp_bucket: String,
}

#[derive(Debug, Clone)]
pub struct DupCandidate {
    pub id: i64,
    pub path: String,
    pub size_bytes: u64,
}

pub struct Database {
    conn: Mutex<Connection>,
    path: String,
}

const FILE_COLS: &str = "id, path, name, ext, category, size_bytes, modified_at, accessed_at, is_temp, is_cache";

fn file_from_row(row: &Row) -> Result<FileRow, String> {
    Ok(FileRow {
        id: row.get::<i64>(0).map_err(dbe)?,
        path: row.get::<String>(1).map_err(dbe)?,
        name: row.get::<String>(2).map_err(dbe)?,
        ext: row.get::<String>(3).map_err(dbe)?,
        category: row.get::<String>(4).map_err(dbe)?,
        size_bytes: row.get::<i64>(5).map_err(dbe)?.max(0) as u64,
        modified_at: row.get::<i64>(6).map_err(dbe)?,
        accessed_at: row.get::<i64>(7).map_err(dbe)?,
        is_temp: row.get::<i64>(8).map_err(dbe)? != 0,
        is_cache: row.get::<i64>(9).map_err(dbe)? != 0,
    })
}

fn scan_from_row(row: &Row) -> Result<ScanRecord, String> {
    let finished: String = row.get::<String>(4).map_err(dbe)?;
    let error: String = row.get::<String>(10).map_err(dbe)?;
    let status: String = row.get::<String>(5).map_err(dbe)?;
    Ok(ScanRecord {
        id: row.get::<String>(0).map_err(dbe)?,
        root_path: row.get::<String>(1).map_err(dbe)?,
        label: row.get::<String>(2).map_err(dbe)?,
        started_at: row.get::<String>(3).map_err(dbe)?,
        finished_at: if finished.is_empty() { None } else { Some(finished) },
        status: ScanStatus::from_str(&status),
        files_scanned: row.get::<i64>(6).map_err(dbe)?.max(0) as u64,
        dirs_scanned: row.get::<i64>(7).map_err(dbe)?.max(0) as u64,
        total_bytes: row.get::<i64>(8).map_err(dbe)?.max(0) as u64,
        duplicates_done: row.get::<i64>(9).map_err(dbe)? != 0,
        error: if error.is_empty() { None } else { Some(error) },
        access_time_reliable: row.get::<i64>(11).map_err(dbe)? != 0,
    })
}

const SCAN_COLS: &str = "id, root_path, label, started_at, finished_at, status, files_scanned, dirs_scanned, total_bytes, duplicates_done, error, access_time_reliable";

const SCHEMA: &str = r#"
CREATE TABLE IF NOT EXISTS scans (
    id TEXT PRIMARY KEY,
    root_path TEXT NOT NULL,
    label TEXT NOT NULL,
    started_at TEXT NOT NULL,
    finished_at TEXT NOT NULL DEFAULT '',
    status TEXT NOT NULL,
    files_scanned INTEGER NOT NULL DEFAULT 0,
    dirs_scanned INTEGER NOT NULL DEFAULT 0,
    total_bytes INTEGER NOT NULL DEFAULT 0,
    duplicates_done INTEGER NOT NULL DEFAULT 0,
    error TEXT NOT NULL DEFAULT '',
    access_time_reliable INTEGER NOT NULL DEFAULT 0
);
CREATE TABLE IF NOT EXISTS files (
    id INTEGER PRIMARY KEY,
    scan_id TEXT NOT NULL,
    path TEXT NOT NULL,
    name TEXT NOT NULL,
    ext TEXT NOT NULL,
    category TEXT NOT NULL,
    size_bytes INTEGER NOT NULL,
    modified_at INTEGER NOT NULL,
    accessed_at INTEGER NOT NULL,
    is_temp INTEGER NOT NULL DEFAULT 0,
    is_cache INTEGER NOT NULL DEFAULT 0,
    temp_bucket TEXT NOT NULL DEFAULT '',
    sha256 TEXT NOT NULL DEFAULT ''
);
CREATE INDEX IF NOT EXISTS idx_files_scan ON files(scan_id);
CREATE INDEX IF NOT EXISTS idx_files_scan_size ON files(scan_id, size_bytes);
CREATE TABLE IF NOT EXISTS dir_totals (
    scan_id TEXT NOT NULL,
    path TEXT NOT NULL,
    size_bytes INTEGER NOT NULL,
    file_count INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_dirs_scan ON dir_totals(scan_id);
CREATE TABLE IF NOT EXISTS dup_groups (
    id TEXT PRIMARY KEY,
    scan_id TEXT NOT NULL,
    hash TEXT NOT NULL,
    size_bytes INTEGER NOT NULL,
    wasted_bytes INTEGER NOT NULL,
    keep_suggestion TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS dup_members (
    group_id TEXT NOT NULL,
    file_id INTEGER NOT NULL,
    path TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_dup_members_group ON dup_members(group_id);
CREATE TABLE IF NOT EXISTS cleanup_history (
    id TEXT PRIMARY KEY,
    created_at TEXT NOT NULL,
    scan_id TEXT NOT NULL DEFAULT '',
    item_count INTEGER NOT NULL,
    freed_bytes INTEGER NOT NULL,
    status TEXT NOT NULL,
    items_json TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS settings (
    key TEXT PRIMARY KEY,
    value TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS ai_analyses (
    id TEXT PRIMARY KEY,
    created_at TEXT NOT NULL,
    provider TEXT NOT NULL,
    model TEXT NOT NULL,
    question TEXT NOT NULL,
    response TEXT NOT NULL,
    payload_bytes INTEGER NOT NULL
);
"#;

impl Database {
    pub fn open(path: &str) -> Result<Self, String> {
        let database = runtime()
            .block_on(async { Builder::new_local(path).build().await })
            .map_err(dbe)?;
        let conn = database.connect().map_err(dbe)?;
        let db = Database {
            conn: Mutex::new(conn),
            path: path.to_string(),
        };
        runtime().block_on(db.migrate())?;
        Ok(db)
    }

    pub fn path(&self) -> &str {
        &self.path
    }

    async fn migrate(&self) -> Result<(), String> {
        let conn = self.conn.lock().await;
        // WAL is optional; ignore engines that do not support changing it.
        let _ = conn.execute_batch("PRAGMA journal_mode = WAL;").await;
        let _ = conn.execute_batch("PRAGMA busy_timeout = 5000;").await;
        conn.execute_batch(SCHEMA).await.map_err(dbe)?;
        Ok(())
    }

    /// Run a database future to completion on the shared runtime.
    pub fn block<F: Future>(&self, fut: F) -> F::Output {
        runtime().block_on(fut)
    }

    // ----------------------------------------------------------------- scans

    pub fn insert_scan(&self, rec: &ScanRecord) -> Result<(), String> {
        let rec = rec.clone();
        self.block(async move {
            let conn = self.conn.lock().await;
            conn.execute(
                "INSERT INTO scans (id, root_path, label, started_at, finished_at, status, files_scanned, dirs_scanned, total_bytes, duplicates_done, error, access_time_reliable) VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9, ?10, ?11, ?12)",
                (
                    rec.id.as_str(),
                    rec.root_path.as_str(),
                    rec.label.as_str(),
                    rec.started_at.as_str(),
                    rec.finished_at.clone().unwrap_or_default().as_str(),
                    rec.status.as_str(),
                    rec.files_scanned as i64,
                    rec.dirs_scanned as i64,
                    rec.total_bytes as i64,
                    if rec.duplicates_done { 1i64 } else { 0i64 },
                    rec.error.clone().unwrap_or_default().as_str(),
                    if rec.access_time_reliable { 1i64 } else { 0i64 },
                ),
            )
            .await
            .map_err(dbe)?;
            Ok(())
        })
    }

    pub fn finalize_scan(
        &self,
        id: &str,
        status: ScanStatus,
        files_scanned: u64,
        dirs_scanned: u64,
        total_bytes: u64,
        duplicates_done: bool,
        error: Option<&str>,
    ) -> Result<(), String> {
        let id = id.to_string();
        let status = status.as_str().to_string();
        let error = error.unwrap_or("").to_string();
        self.block(async move {
            let conn = self.conn.lock().await;
            let affected = conn.execute(
                "UPDATE scans SET finished_at = ?1, status = ?2, files_scanned = ?3, dirs_scanned = ?4, total_bytes = ?5, duplicates_done = ?6, error = ?7 WHERE id = ?8",
                (
                    util::now_iso().as_str(),
                    status.as_str(),
                    files_scanned as i64,
                    dirs_scanned as i64,
                    total_bytes as i64,
                    if duplicates_done { 1i64 } else { 0i64 },
                    error.as_str(),
                    id.as_str(),
                ),
            )
            .await
            .map_err(dbe)?;
            let _ = affected;
            Ok(())
        })
    }

    /// Mark scans left in `running` state by a previous app session as failed.
    pub fn mark_stale_scans(&self) -> Result<(), String> {
        self.block(async move {
            let conn = self.conn.lock().await;
            conn.execute(
                "UPDATE scans SET status = 'failed', finished_at = ?1, error = 'The app closed while this scan was running.' WHERE status = 'running'",
                (util::now_iso().as_str(),),
            )
            .await
            .map_err(dbe)?;
            Ok(())
        })
    }

    pub fn get_scan(&self, id: &str) -> Result<Option<ScanRecord>, String> {
        let id = id.to_string();
        self.block(async move {
            let conn = self.conn.lock().await;
            let mut stmt = conn
                .prepare(&format!("SELECT {} FROM scans WHERE id = ?1", SCAN_COLS))
                .await
                .map_err(dbe)?;
            let mut rows = stmt.query((id.as_str(),)).await.map_err(dbe)?;
            match rows.next().await.map_err(dbe)? {
                Some(row) => Ok(Some(scan_from_row(&row)?)),
                None => Ok(None),
            }
        })
    }

    pub fn list_scans(&self, limit: u32) -> Result<Vec<ScanRecord>, String> {
        self.block(async move {
            let conn = self.conn.lock().await;
            let mut stmt = conn
                .prepare(&format!(
                    "SELECT {} FROM scans ORDER BY started_at DESC LIMIT ?1",
                    SCAN_COLS
                ))
                .await
                .map_err(dbe)?;
            let mut rows = stmt.query((limit as i64,)).await.map_err(dbe)?;
            let mut out = Vec::new();
            while let Some(row) = rows.next().await.map_err(dbe)? {
                out.push(scan_from_row(&row)?);
            }
            Ok(out)
        })
    }

    // ----------------------------------------------------------------- files

    pub fn insert_files(&self, scan_id: &str, files: &[NewFile]) -> Result<(), String> {
        if files.is_empty() {
            return Ok(());
        }
        let scan_id = scan_id.to_string();
        let files = files.to_vec();
        self.block(async move {
            let conn = self.conn.lock().await;
            conn.execute("BEGIN", ()).await.map_err(dbe)?;
            let result = async {
                let mut stmt = conn
                    .prepare(
                        "INSERT INTO files (scan_id, path, name, ext, category, size_bytes, modified_at, accessed_at, is_temp, is_cache, temp_bucket, sha256) VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9, ?10, ?11, '')",
                    )
                    .await
                    .map_err(dbe)?;
                for f in &files {
                    stmt.execute((
                        scan_id.as_str(),
                        f.path.as_str(),
                        f.name.as_str(),
                        f.ext.as_str(),
                        f.category.as_str(),
                        f.size_bytes as i64,
                        f.modified_at,
                        f.accessed_at,
                        if f.is_temp { 1i64 } else { 0i64 },
                        if f.is_cache { 1i64 } else { 0i64 },
                        f.temp_bucket.as_str(),
                    ))
                    .await
                    .map_err(dbe)?;
                }
                Ok::<(), String>(())
            }
            .await;
            match result {
                Ok(()) => {
                    conn.execute("COMMIT", ()).await.map_err(dbe)?;
                    Ok(())
                }
                Err(e) => {
                    let _ = conn.execute("ROLLBACK", ()).await;
                    Err(e)
                }
            }
        })
    }

    pub fn insert_dir_totals(
        &self,
        scan_id: &str,
        dirs: &[(String, u64, u64)],
    ) -> Result<(), String> {
        if dirs.is_empty() {
            return Ok(());
        }
        let scan_id = scan_id.to_string();
        let dirs = dirs.to_vec();
        self.block(async move {
            let conn = self.conn.lock().await;
            conn.execute("BEGIN", ()).await.map_err(dbe)?;
            let result = async {
                let mut stmt = conn
                    .prepare("INSERT INTO dir_totals (scan_id, path, size_bytes, file_count) VALUES (?1, ?2, ?3, ?4)")
                    .await
                    .map_err(dbe)?;
                for (path, size, count) in &dirs {
                    stmt.execute((scan_id.as_str(), path.as_str(), *size as i64, *count as i64))
                        .await
                        .map_err(dbe)?;
                }
                Ok::<(), String>(())
            }
            .await;
            match result {
                Ok(()) => {
                    conn.execute("COMMIT", ()).await.map_err(dbe)?;
                    Ok(())
                }
                Err(e) => {
                    let _ = conn.execute("ROLLBACK", ()).await;
                    Err(e)
                }
            }
        })
    }

    pub fn list_dir_totals(&self, scan_id: &str) -> Result<Vec<(String, u64, u64)>, String> {
        let scan_id = scan_id.to_string();
        self.block(async move {
            let conn = self.conn.lock().await;
            let mut stmt = conn
                .prepare("SELECT path, size_bytes, file_count FROM dir_totals WHERE scan_id = ?1")
                .await
                .map_err(dbe)?;
            let mut rows = stmt.query((scan_id.as_str(),)).await.map_err(dbe)?;
            let mut out = Vec::new();
            while let Some(row) = rows.next().await.map_err(dbe)? {
                out.push((
                    row.get::<String>(0).map_err(dbe)?,
                    row.get::<i64>(1).map_err(dbe)?.max(0) as u64,
                    row.get::<i64>(2).map_err(dbe)?.max(0) as u64,
                ));
            }
            Ok(out)
        })
    }

    /// Filtered, sorted file listing used by Large Files and Unused Files.
    pub fn query_files(&self, q: &FileQuery, access_reliable: bool) -> Result<FilePage, String> {
        let scan_id = q.scan_id.clone();
        let search_raw = q
            .search
            .as_deref()
            .map(|s| s.trim().to_string())
            .filter(|s| !s.is_empty());
        let search_param = match &search_raw {
            Some(s) => format!("%{}%", escape_like(&s.to_ascii_lowercase())),
            None => String::new(),
        };
        let now = util::unix_now();
        let mod_before = q
            .modified_before_days
            .map(|d| now.saturating_sub((d as i64).saturating_mul(86_400)))
            .unwrap_or(i64::MAX);
        let acc_before = q
            .accessed_before_days
            .map(|d| now.saturating_sub((d as i64).saturating_mul(86_400)))
            .unwrap_or(i64::MAX);
        let min_size = q.min_size_bytes.unwrap_or(0) as i64;
        let max_size = q.max_size_bytes.map(|v| v.min(i64::MAX as u64) as i64).unwrap_or(i64::MAX);
        let temp_only: i64 = if q.temp_only.unwrap_or(false) { 1 } else { 0 };
        let limit = q.limit.unwrap_or(100).clamp(1, 1000) as i64;
        let offset = q.offset.unwrap_or(0) as i64;

        let mut category_clause = String::new();
        if let Some(cats) = &q.categories {
            let known: Vec<String> = cats
                .iter()
                .filter(|c| {
                    matches!(
                        c.as_str(),
                        "Images" | "Videos" | "Audio" | "Documents" | "Archives" | "Installers" | "Code" | "Data" | "Other"
                    )
                })
                .map(|c| format!("'{}'", c))
                .collect();
            if !known.is_empty() {
                category_clause = format!(" AND category IN ({})", known.join(", "));
            }
        }

        let sort_col = match q.sort.as_deref().unwrap_or("size") {
            "modified" => "modified_at",
            "accessed" => "accessed_at",
            "name" => "LOWER(name)",
            _ => "size_bytes",
        };
        let dir = if q.descending.unwrap_or(true) { "DESC" } else { "ASC" };
        let where_sql = format!(
            "WHERE scan_id = ?1 AND (?2 = '' OR LOWER(name) LIKE ?2 ESCAPE '\\' OR LOWER(path) LIKE ?2 ESCAPE '\\') AND size_bytes >= ?3 AND size_bytes <= ?4 AND modified_at <= ?5 AND accessed_at <= ?6 AND (?7 = 0 OR is_temp = 1 OR is_cache = 1){}",
            category_clause
        );

        self.block(async move {
            let conn = self.conn.lock().await;
            let mut count_stmt = conn
                .prepare(&format!(
                    "SELECT COUNT(*), COALESCE(SUM(size_bytes), 0) FROM files {}",
                    where_sql
                ))
                .await
                .map_err(dbe)?;
            let mut rows = count_stmt
                .query((
                    scan_id.as_str(),
                    search_param.as_str(),
                    min_size,
                    max_size,
                    mod_before,
                    acc_before,
                    temp_only,
                ))
                .await
                .map_err(dbe)?;
            let mut total = 0u64;
            let mut total_bytes = 0u64;
            if let Some(row) = rows.next().await.map_err(dbe)? {
                total = row.get::<i64>(0).map_err(dbe)?.max(0) as u64;
                total_bytes = row.get::<i64>(1).map_err(dbe)?.max(0) as u64;
            }
            drop(rows);
            drop(count_stmt);

            let mut stmt = conn
                .prepare(&format!(
                    "SELECT {} FROM files {} ORDER BY {} {}, id LIMIT ?8 OFFSET ?9",
                    FILE_COLS, where_sql, sort_col, dir
                ))
                .await
                .map_err(dbe)?;
            let mut rows = stmt
                .query((
                    scan_id.as_str(),
                    search_param.as_str(),
                    min_size,
                    max_size,
                    mod_before,
                    acc_before,
                    temp_only,
                    limit,
                    offset,
                ))
                .await
                .map_err(dbe)?;
            let mut items = Vec::new();
            while let Some(row) = rows.next().await.map_err(dbe)? {
                items.push(file_from_row(&row)?);
            }
            Ok(FilePage {
                total,
                total_bytes,
                items,
                access_time_reliable: access_reliable,
            })
        })
    }

    pub fn category_stats(&self, scan_id: &str) -> Result<Vec<CategoryStat>, String> {
        let scan_id = scan_id.to_string();
        self.block(async move {
            let conn = self.conn.lock().await;
            let mut stmt = conn
                .prepare("SELECT category, COUNT(*), COALESCE(SUM(size_bytes), 0) FROM files WHERE scan_id = ?1 GROUP BY category ORDER BY 3 DESC")
                .await
                .map_err(dbe)?;
            let mut rows = stmt.query((scan_id.as_str(),)).await.map_err(dbe)?;
            let mut out = Vec::new();
            while let Some(row) = rows.next().await.map_err(dbe)? {
                out.push(CategoryStat {
                    category: row.get::<String>(0).map_err(dbe)?,
                    count: row.get::<i64>(1).map_err(dbe)?.max(0) as u64,
                    size_bytes: row.get::<i64>(2).map_err(dbe)?.max(0) as u64,
                });
            }
            Ok(out)
        })
    }

    pub fn count_files(&self, scan_id: &str, min_size: u64, max_size: u64, modified_before: i64) -> Result<(u64, u64), String> {
        let scan_id = scan_id.to_string();
        // Bind sizes as i64; clamp so large u64 values never wrap to a negative number.
        let min_size = min_size.min(i64::MAX as u64);
        let max_size = max_size.min(i64::MAX as u64);
        self.block(async move {
            let conn = self.conn.lock().await;
            let mut stmt = conn
                .prepare("SELECT COUNT(*), COALESCE(SUM(size_bytes), 0) FROM files WHERE scan_id = ?1 AND size_bytes >= ?2 AND size_bytes <= ?3 AND modified_at <= ?4")
                .await
                .map_err(dbe)?;
            let mut rows = stmt
                .query((scan_id.as_str(), min_size as i64, max_size as i64, modified_before))
                .await
                .map_err(dbe)?;
            if let Some(row) = rows.next().await.map_err(dbe)? {
                Ok((
                    row.get::<i64>(0).map_err(dbe)?.max(0) as u64,
                    row.get::<i64>(1).map_err(dbe)?.max(0) as u64,
                ))
            } else {
                Ok((0, 0))
            }
        })
    }

    pub fn temp_totals(&self, scan_id: &str) -> Result<(u64, u64), String> {
        let scan_id = scan_id.to_string();
        self.block(async move {
            let conn = self.conn.lock().await;
            let mut stmt = conn
                .prepare("SELECT COUNT(*), COALESCE(SUM(size_bytes), 0) FROM files WHERE scan_id = ?1 AND (is_temp = 1 OR is_cache = 1)")
                .await
                .map_err(dbe)?;
            let mut rows = stmt.query((scan_id.as_str(),)).await.map_err(dbe)?;
            if let Some(row) = rows.next().await.map_err(dbe)? {
                Ok((
                    row.get::<i64>(0).map_err(dbe)?.max(0) as u64,
                    row.get::<i64>(1).map_err(dbe)?.max(0) as u64,
                ))
            } else {
                Ok((0, 0))
            }
        })
    }

    /// Fetch file rows by numeric id (safe: ids are integers, never interpolated text).
    pub fn files_by_ids(&self, ids: &[i64]) -> Result<Vec<FileRow>, String> {
        if ids.is_empty() {
            return Ok(Vec::new());
        }
        let ids: Vec<i64> = ids.iter().copied().collect();
        self.block(async move {
            let conn = self.conn.lock().await;
            let mut out = Vec::new();
            for chunk in ids.chunks(200) {
                let list = chunk.iter().map(|i| i.to_string()).collect::<Vec<_>>().join(",");
                let mut stmt = conn
                    .prepare(&format!("SELECT {} FROM files WHERE id IN ({})", FILE_COLS, list))
                    .await
                    .map_err(dbe)?;
                let mut rows = stmt.query(()).await.map_err(dbe)?;
                while let Some(row) = rows.next().await.map_err(dbe)? {
                    out.push(file_from_row(&row)?);
                }
            }
            Ok(out)
        })
    }

    pub fn duplicate_totals(&self, scan_id: &str) -> Result<(u64, u64), String> {
        let scan_id = scan_id.to_string();
        self.block(async move {
            let conn = self.conn.lock().await;
            let mut stmt = conn
                .prepare("SELECT COUNT(*), COALESCE(SUM(wasted_bytes), 0) FROM dup_groups WHERE scan_id = ?1")
                .await
                .map_err(dbe)?;
            let mut rows = stmt.query((scan_id.as_str(),)).await.map_err(dbe)?;
            if let Some(row) = rows.next().await.map_err(dbe)? {
                Ok((
                    row.get::<i64>(0).map_err(dbe)?.max(0) as u64,
                    row.get::<i64>(1).map_err(dbe)?.max(0) as u64,
                ))
            } else {
                Ok((0, 0))
            }
        })
    }

    #[allow(dead_code)]
    pub fn find_file_in_scan(&self, scan_id: &str, path: &str) -> Result<Option<FileRow>, String> {
        let scan_id = scan_id.to_string();
        let path = path.to_string();
        self.block(async move {
            let conn = self.conn.lock().await;
            let mut stmt = conn
                .prepare(&format!(
                    "SELECT {} FROM files WHERE scan_id = ?1 AND path = ?2 LIMIT 1",
                    FILE_COLS
                ))
                .await
                .map_err(dbe)?;
            let mut rows = stmt.query((scan_id.as_str(), path.as_str())).await.map_err(dbe)?;
            match rows.next().await.map_err(dbe)? {
                Some(row) => Ok(Some(file_from_row(&row)?)),
                None => Ok(None),
            }
        })
    }

    // ------------------------------------------------------------ duplicates

    pub fn duplicate_candidates(&self, scan_id: &str, min_size: u64) -> Result<Vec<DupCandidate>, String> {
        let scan_id = scan_id.to_string();
        self.block(async move {
            let conn = self.conn.lock().await;
            let mut stmt = conn
                .prepare("SELECT id, path, size_bytes FROM files WHERE scan_id = ?1 AND size_bytes >= ?2 ORDER BY size_bytes DESC")
                .await
                .map_err(dbe)?;
            let mut rows = stmt.query((scan_id.as_str(), min_size as i64)).await.map_err(dbe)?;
            let mut out = Vec::new();
            while let Some(row) = rows.next().await.map_err(dbe)? {
                out.push(DupCandidate {
                    id: row.get::<i64>(0).map_err(dbe)?,
                    path: row.get::<String>(1).map_err(dbe)?,
                    size_bytes: row.get::<i64>(2).map_err(dbe)?.max(0) as u64,
                });
            }
            Ok(out)
        })
    }

    pub fn replace_duplicates(&self, scan_id: &str, groups: &[DuplicateGroup]) -> Result<(), String> {
        let scan_id = scan_id.to_string();
        let groups = groups.to_vec();
        self.block(async move {
            let conn = self.conn.lock().await;
            conn.execute("BEGIN", ()).await.map_err(dbe)?;
            let result = async {
                // Remove old groups and their members for this scan.
                {
                    let mut sel = conn
                        .prepare("SELECT id FROM dup_groups WHERE scan_id = ?1")
                        .await
                        .map_err(dbe)?;
                    let mut rows = sel.query((scan_id.as_str(),)).await.map_err(dbe)?;
                    let mut ids = Vec::new();
                    while let Some(row) = rows.next().await.map_err(dbe)? {
                        ids.push(row.get::<String>(0).map_err(dbe)?);
                    }
                    drop(rows);
                    drop(sel);
                    for gid in ids {
                        conn.execute("DELETE FROM dup_members WHERE group_id = ?1", (gid.as_str(),))
                            .await
                            .map_err(dbe)?;
                    }
                }
                conn.execute("DELETE FROM dup_groups WHERE scan_id = ?1", (scan_id.as_str(),))
                    .await
                    .map_err(dbe)?;
                let mut gstmt = conn
                    .prepare("INSERT INTO dup_groups (id, scan_id, hash, size_bytes, wasted_bytes, keep_suggestion) VALUES (?1, ?2, ?3, ?4, ?5, ?6)")
                    .await
                    .map_err(dbe)?;
                let mut mstmt = conn
                    .prepare("INSERT INTO dup_members (group_id, file_id, path) VALUES (?1, ?2, ?3)")
                    .await
                    .map_err(dbe)?;
                for g in &groups {
                    gstmt
                        .execute((
                            g.id.as_str(),
                            scan_id.as_str(),
                            g.hash.as_str(),
                            g.size_bytes as i64,
                            g.wasted_bytes as i64,
                            g.keep_suggestion.as_str(),
                        ))
                        .await
                        .map_err(dbe)?;
                    for m in &g.members {
                        mstmt
                            .execute((g.id.as_str(), m.id, m.path.as_str()))
                            .await
                            .map_err(dbe)?;
                    }
                }
                Ok::<(), String>(())
            }
            .await;
            match result {
                Ok(()) => {
                    conn.execute("COMMIT", ()).await.map_err(dbe)?;
                    Ok(())
                }
                Err(e) => {
                    let _ = conn.execute("ROLLBACK", ()).await;
                    Err(e)
                }
            }
        })
    }

    pub fn get_duplicates(&self, scan_id: &str, access_reliable: bool) -> Result<DuplicateSummary, String> {
        let scan_id = scan_id.to_string();
        self.block(async move {
            let conn = self.conn.lock().await;
            let mut stmt = conn
                .prepare(
                    "SELECT g.id, g.hash, g.size_bytes, g.wasted_bytes, g.keep_suggestion, f.id, f.path, f.name, f.ext, f.category, f.size_bytes, f.modified_at, f.accessed_at, f.is_temp, f.is_cache
                     FROM dup_groups g
                     JOIN dup_members m ON m.group_id = g.id
                     JOIN files f ON f.id = m.file_id
                     WHERE g.scan_id = ?1
                     ORDER BY g.wasted_bytes DESC, g.id, f.size_bytes DESC",
                )
                .await
                .map_err(dbe)?;
            let mut rows = stmt.query((scan_id.as_str(),)).await.map_err(dbe)?;
            let mut groups: Vec<DuplicateGroup> = Vec::new();
            let mut wasted = 0u64;
            while let Some(row) = rows.next().await.map_err(dbe)? {
                let gid: String = row.get::<String>(0).map_err(dbe)?;
                let member = FileRow {
                    id: row.get::<i64>(5).map_err(dbe)?,
                    path: row.get::<String>(6).map_err(dbe)?,
                    name: row.get::<String>(7).map_err(dbe)?,
                    ext: row.get::<String>(8).map_err(dbe)?,
                    category: row.get::<String>(9).map_err(dbe)?,
                    size_bytes: row.get::<i64>(10).map_err(dbe)?.max(0) as u64,
                    modified_at: row.get::<i64>(11).map_err(dbe)?,
                    accessed_at: row.get::<i64>(12).map_err(dbe)?,
                    is_temp: row.get::<i64>(13).map_err(dbe)? != 0,
                    is_cache: row.get::<i64>(14).map_err(dbe)? != 0,
                };
                if let Some(last) = groups.last_mut() {
                    if last.id == gid {
                        last.members.push(member);
                        continue;
                    }
                }
                let size_bytes = row.get::<i64>(2).map_err(dbe)?.max(0) as u64;
                let group_wasted = row.get::<i64>(3).map_err(dbe)?.max(0) as u64;
                wasted += group_wasted;
                groups.push(DuplicateGroup {
                    id: gid,
                    hash: row.get::<String>(1).map_err(dbe)?,
                    size_bytes,
                    wasted_bytes: group_wasted,
                    keep_suggestion: row.get::<String>(4).map_err(dbe)?,
                    members: vec![member],
                });
            }
            let group_count = groups.len();
            Ok(DuplicateSummary {
                scan_id,
                done: true,
                group_count,
                wasted_bytes: wasted,
                groups,
                access_time_reliable: access_reliable,
            })
        })
    }

    // ------------------------------------------------------------- temp data

    pub fn temp_report(&self, scan_id: &str, root_path: &str, access_reliable: bool) -> Result<TempReport, String> {
        let scan_id = scan_id.to_string();
        let root_path = root_path.to_string();
        self.block(async move {
            let conn = self.conn.lock().await;
            let mut stmt = conn
                .prepare("SELECT temp_bucket, COUNT(*), COALESCE(SUM(size_bytes), 0) FROM files WHERE scan_id = ?1 AND (is_temp = 1 OR is_cache = 1) GROUP BY temp_bucket ORDER BY 3 DESC")
                .await
                .map_err(dbe)?;
            let mut rows = stmt.query((scan_id.as_str(),)).await.map_err(dbe)?;
            let mut buckets: Vec<TempBucket> = Vec::new();
            let mut total_count = 0u64;
            let mut total_bytes = 0u64;
            while let Some(row) = rows.next().await.map_err(dbe)? {
                let key: String = row.get::<String>(0).map_err(dbe)?;
                let count = row.get::<i64>(1).map_err(dbe)?.max(0) as u64;
                let size = row.get::<i64>(2).map_err(dbe)?.max(0) as u64;
                let (label, description) = bucket_meta(&key);
                total_count += count;
                total_bytes += size;
                buckets.push(TempBucket {
                    key,
                    label: label.to_string(),
                    description: description.to_string(),
                    count,
                    size_bytes: size,
                    items: Vec::new(),
                });
            }
            drop(rows);
            drop(stmt);
            for b in buckets.iter_mut() {
                let mut istmt = conn
                    .prepare(&format!(
                        "SELECT {} FROM files WHERE scan_id = ?1 AND temp_bucket = ?2 ORDER BY size_bytes DESC LIMIT 15",
                        FILE_COLS
                    ))
                    .await
                    .map_err(dbe)?;
                let mut irows = istmt
                    .query((scan_id.as_str(), b.key.as_str()))
                    .await
                    .map_err(dbe)?;
                while let Some(row) = irows.next().await.map_err(dbe)? {
                    b.items.push(file_from_row(&row)?);
                }
            }
            Ok(TempReport {
                scan_id,
                root_path,
                total_count,
                total_bytes,
                buckets,
                access_time_reliable: access_reliable,
            })
        })
    }

    // ---------------------------------------------------------------- history

    pub fn insert_cleanup_history(&self, rec: &CleanupRecord) -> Result<(), String> {
        let rec = rec.clone();
        let items_json = serde_json::to_string(&rec.items).map_err(|e| e.to_string())?;
        self.block(async move {
            let conn = self.conn.lock().await;
            conn.execute(
                "INSERT INTO cleanup_history (id, created_at, scan_id, item_count, freed_bytes, status, items_json) VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7)",
                (
                    rec.id.as_str(),
                    rec.created_at.as_str(),
                    rec.scan_id.clone().unwrap_or_default().as_str(),
                    rec.item_count as i64,
                    rec.freed_bytes as i64,
                    rec.status.as_str(),
                    items_json.as_str(),
                ),
            )
            .await
            .map_err(dbe)?;
            Ok(())
        })
    }

    pub fn list_cleanup_history(&self, limit: u32) -> Result<Vec<CleanupRecord>, String> {
        self.block(async move {
            let conn = self.conn.lock().await;
            let mut stmt = conn
                .prepare("SELECT id, created_at, scan_id, item_count, freed_bytes, status, items_json FROM cleanup_history ORDER BY created_at DESC LIMIT ?1")
                .await
                .map_err(dbe)?;
            let mut rows = stmt.query((limit as i64,)).await.map_err(dbe)?;
            let mut out = Vec::new();
            while let Some(row) = rows.next().await.map_err(dbe)? {
                let scan_id: String = row.get::<String>(2).map_err(dbe)?;
                let items_json: String = row.get::<String>(6).map_err(dbe)?;
                let items: Vec<CleanupOutcome> = serde_json::from_str(&items_json).unwrap_or_default();
                out.push(CleanupRecord {
                    id: row.get::<String>(0).map_err(dbe)?,
                    created_at: row.get::<String>(1).map_err(dbe)?,
                    scan_id: if scan_id.is_empty() { None } else { Some(scan_id) },
                    item_count: row.get::<i64>(3).map_err(dbe)?.max(0) as usize,
                    freed_bytes: row.get::<i64>(4).map_err(dbe)?.max(0) as u64,
                    status: row.get::<String>(5).map_err(dbe)?,
                    items,
                });
            }
            Ok(out)
        })
    }

    // --------------------------------------------------------------- settings

    pub fn get_settings(&self) -> Result<Settings, String> {
        self.block(async move {
            let conn = self.conn.lock().await;
            let mut stmt = conn
                .prepare("SELECT value FROM settings WHERE key = 'settings'")
                .await
                .map_err(dbe)?;
            let mut rows = stmt.query(()).await.map_err(dbe)?;
            if let Some(row) = rows.next().await.map_err(dbe)? {
                let value: String = row.get::<String>(0).map_err(dbe)?;
                if let Ok(s) = serde_json::from_str::<Settings>(&value) {
                    return Ok(s.sanitized());
                }
            }
            Ok(Settings::default())
        })
    }

    pub fn save_settings(&self, settings: &Settings) -> Result<(), String> {
        let value = serde_json::to_string(settings).map_err(|e| e.to_string())?;
        self.block(async move {
            let conn = self.conn.lock().await;
            conn.execute("DELETE FROM settings WHERE key = 'settings'", ())
                .await
                .map_err(dbe)?;
            conn.execute(
                "INSERT INTO settings (key, value) VALUES ('settings', ?1)",
                (value.as_str(),),
            )
            .await
            .map_err(dbe)?;
            Ok(())
        })
    }

    // ------------------------------------------------------------ AI history

    pub fn insert_ai_analysis(&self, a: &AiAnalysis) -> Result<(), String> {
        let a = a.clone();
        self.block(async move {
            let conn = self.conn.lock().await;
            conn.execute(
                "INSERT INTO ai_analyses (id, created_at, provider, model, question, response, payload_bytes) VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7)",
                (
                    a.id.as_str(),
                    a.created_at.as_str(),
                    a.provider.as_str(),
                    a.model.as_str(),
                    a.question.as_str(),
                    a.response.as_str(),
                    a.payload_bytes as i64,
                ),
            )
            .await
            .map_err(dbe)?;
            Ok(())
        })
    }

    pub fn list_ai_analyses(&self, limit: u32) -> Result<Vec<AiAnalysis>, String> {
        self.block(async move {
            let conn = self.conn.lock().await;
            let mut stmt = conn
                .prepare("SELECT id, created_at, provider, model, question, response, payload_bytes FROM ai_analyses ORDER BY created_at DESC LIMIT ?1")
                .await
                .map_err(dbe)?;
            let mut rows = stmt.query((limit as i64,)).await.map_err(dbe)?;
            let mut out = Vec::new();
            while let Some(row) = rows.next().await.map_err(dbe)? {
                out.push(AiAnalysis {
                    id: row.get::<String>(0).map_err(dbe)?,
                    created_at: row.get::<String>(1).map_err(dbe)?,
                    provider: row.get::<String>(2).map_err(dbe)?,
                    model: row.get::<String>(3).map_err(dbe)?,
                    question: row.get::<String>(4).map_err(dbe)?,
                    response: row.get::<String>(5).map_err(dbe)?,
                    payload_bytes: row.get::<i64>(6).map_err(dbe)?.max(0) as usize,
                });
            }
            Ok(out)
        })
    }

    pub fn delete_ai_analysis(&self, id: &str) -> Result<(), String> {
        let id = id.to_string();
        self.block(async move {
            let conn = self.conn.lock().await;
            conn.execute("DELETE FROM ai_analyses WHERE id = ?1", (id.as_str(),))
                .await
                .map_err(dbe)?;
            Ok(())
        })
    }
}

fn bucket_meta(key: &str) -> (&'static str, &'static str) {
    match key {
        "user-temp" => (
            "User Temp",
            "Files in your own Temp folder. Apps write these while they run.",
        ),
        "windows-temp" => (
            "Windows Temp",
            "Files in the Windows Temp folder (C:\\Windows\\Temp).",
        ),
        "local-temp" => ("Local Temp", "Files in the local AppData Temp folder."),
        "browser-cache" => (
            "Browser Cache",
            "Cache files from web browsers. Browsers rebuild them when you browse again.",
        ),
        "app-cache" => (
            "Application Cache",
            "Cache folders from applications (browsers, GPU shaders, package managers).",
        ),
        "system-cache" => (
            "Thumbnail & Internet Cache",
            "Cached thumbnails and web pages that Windows rebuilds on demand.",
        ),
        _ => ("Other Temp", "Temporary files found during the scan."),
    }
}

fn escape_like(s: &str) -> String {
    s.replace('\\', "\\\\").replace('%', "\\%").replace('_', "\\_")
}
