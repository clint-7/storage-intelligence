//! File system scanner. Walks a folder without following links, records file metadata
//! and per-directory totals, and reports progress through a callback.

use crate::analyzer;
use crate::database::{Database, NewFile};
use crate::model::*;
use crate::util::{self, TempRoots};
use std::collections::HashMap;
use std::path::PathBuf;
use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::Arc;
use std::time::{Duration, Instant, SystemTime, UNIX_EPOCH};
use walkdir::WalkDir;

pub type ProgressFn = Arc<dyn Fn(ScanProgress) + Send + Sync>;

/// Validate the scan root: absolute, existing directory.
pub fn validate_root(raw: &str) -> Result<PathBuf, String> {
    let path = util::validate_absolute_path(raw)?;
    if !path.exists() {
        return Err("The folder or drive does not exist.".into());
    }
    if !path.is_dir() {
        return Err("The scan target must be a folder or drive.".into());
    }
    Ok(path)
}

fn unix_secs(t: Option<SystemTime>) -> i64 {
    t.and_then(|t| t.duration_since(UNIX_EPOCH).ok())
        .map(|d| d.as_secs() as i64)
        .unwrap_or(0)
}

/// Run the full scan lifecycle: walk, save, find duplicates, finalize.
pub fn execute_scan(
    scan: &ScanRecord,
    settings: &Settings,
    db: Arc<Database>,
    cancel: Arc<AtomicBool>,
    emit: ProgressFn,
) {
    let scan_id = scan.id.clone();
    let base = ScanProgress {
        scan_id: scan_id.clone(),
        phase: "preparing".into(),
        files_scanned: 0,
        dirs_scanned: 0,
        bytes_scanned: 0,
        current_path: String::new(),
        message: "Preparing scan...".into(),
        percent: None,
    };
    emit(base.clone());

    let result = walk_and_store(scan, settings, &db, &cancel, &emit, &base);
    match result {
        Err(e) => {
            let files = 0;
            let dirs = 0;
            let bytes = 0;
            if let Err(fe) = db.finalize_scan(&scan_id, ScanStatus::Failed, files, dirs, bytes, false, Some(&e)) {
                eprintln!("finalize_scan (failed) error: {}", fe);
            }
            emit(ScanProgress {
                phase: "error".into(),
                message: e,
                percent: None,
                ..base.clone()
            });
        }
        Ok(outcome) if outcome.cancelled => {
            let _ = db.finalize_scan(
                &scan_id,
                ScanStatus::Cancelled,
                outcome.files,
                outcome.dirs,
                outcome.bytes,
                false,
                None,
            );
            emit(ScanProgress {
                phase: "cancelled".into(),
                files_scanned: outcome.files,
                dirs_scanned: outcome.dirs,
                bytes_scanned: outcome.bytes,
                message: "Scan cancelled. Files saved so far stay available.".into(),
                percent: None,
                ..base.clone()
            });
        }
        Ok(outcome) => {
            let mut duplicates_done = false;
            let mut dup_error: Option<String> = None;
            if outcome.reached_limit {
                // Partial results are still useful, but duplicate analysis is skipped for a cut-off scan.
                emit(ScanProgress {
                    phase: "duplicates".into(),
                    files_scanned: outcome.files,
                    dirs_scanned: outcome.dirs,
                    bytes_scanned: outcome.bytes,
                    message: "File limit reached. Skipping duplicate analysis.".into(),
                    percent: None,
                    ..base.clone()
                });
            } else {
                emit(ScanProgress {
                    phase: "duplicates".into(),
                    files_scanned: outcome.files,
                    dirs_scanned: outcome.dirs,
                    bytes_scanned: outcome.bytes,
                    message: "Finding duplicate files...".into(),
                    percent: Some(0.0),
                    ..base.clone()
                });
                let dup_base = ScanProgress {
                    phase: "hashing".into(),
                    files_scanned: outcome.files,
                    dirs_scanned: outcome.dirs,
                    bytes_scanned: outcome.bytes,
                    percent: Some(0.0),
                    ..base.clone()
                };
                let min_size = settings.duplicate_min_size_kb.saturating_mul(1024);
                match analyzer::find_duplicates(&db, &scan_id, min_size, &cancel, emit.as_ref(), &dup_base) {
                    Ok(_) => {
                        if cancel.load(Ordering::SeqCst) {
                            // The user cancelled during duplicate analysis: keep the collected
                            // files, but never present the partial result as "no duplicates".
                            let _ = db.finalize_scan(
                                &scan_id,
                                ScanStatus::Cancelled,
                                outcome.files,
                                outcome.dirs,
                                outcome.bytes,
                                false,
                                None,
                            );
                            emit(ScanProgress {
                                phase: "cancelled".into(),
                                files_scanned: outcome.files,
                                dirs_scanned: outcome.dirs,
                                bytes_scanned: outcome.bytes,
                                message: "Scan cancelled during duplicate analysis. Duplicate results are not complete.".into(),
                                percent: None,
                                ..base.clone()
                            });
                            return;
                        }
                        duplicates_done = true;
                    }
                    Err(e) => dup_error = Some(e),
                }
            }
            if let Err(fe) = db.finalize_scan(
                &scan_id,
                ScanStatus::Completed,
                outcome.files,
                outcome.dirs,
                outcome.bytes,
                duplicates_done,
                dup_error.as_deref(),
            ) {
                eprintln!("finalize_scan (completed) error: {}", fe);
            }
            emit(ScanProgress {
                phase: "done".into(),
                files_scanned: outcome.files,
                dirs_scanned: outcome.dirs,
                bytes_scanned: outcome.bytes,
                message: if outcome.reached_limit {
                    "Scan finished at the file limit.".into()
                } else {
                    "Scan finished.".into()
                },
                percent: Some(100.0),
                ..base.clone()
            });
        }
    }
}

struct WalkOutcome {
    files: u64,
    dirs: u64,
    bytes: u64,
    cancelled: bool,
    reached_limit: bool,
}

#[allow(unused_assignments)]
fn walk_and_store(
    scan: &ScanRecord,
    settings: &Settings,
    db: &Arc<Database>,
    cancel: &Arc<AtomicBool>,
    emit: &ProgressFn,
    base: &ScanProgress,
) -> Result<WalkOutcome, String> {
    let root = validate_root(&scan.root_path)?;
    let roots = TempRoots::from_env();
    let root_str = root.to_string_lossy().to_string();
    let root_norm = util::norm_case(&root_str);

    let mut files: u64 = 0;
    let mut dirs: u64 = 0;
    let mut bytes: u64 = 0;
    let mut cancelled = false;
    let mut reached_limit = false;
    let mut chunk: Vec<NewFile> = Vec::with_capacity(2048);
    let mut dir_sizes: HashMap<String, (u64, u64)> = HashMap::new();
    let mut last_emit = Instant::now();
    let mut last_path = root_str.clone();

    let walker = WalkDir::new(&root)
        .follow_links(false)
        .into_iter()
        .filter_entry(|e| {
            if e.depth() == 0 {
                return true;
            }
            let ft = e.file_type();
            if ft.is_dir() {
                let name = e.file_name().to_string_lossy();
                return !util::skip_dir_name(&name, settings.skip_system_dirs);
            }
            true
        });

    for entry in walker {
        if cancel.load(Ordering::SeqCst) {
            cancelled = true;
            break;
        }
        let entry = match entry {
            Ok(e) => e,
            Err(_) => continue,
        };
        // Never follow links or junctions.
        if entry.depth() > 0 && entry.path_is_symlink() {
            continue;
        }
        let ft = entry.file_type();
        if ft.is_dir() {
            dirs += 1;
            continue;
        }
        if !ft.is_file() {
            continue;
        }
        if files >= settings.max_files_per_scan {
            reached_limit = true;
            break;
        }
        let meta = match entry.metadata() {
            Ok(m) => m,
            Err(_) => continue,
        };
        let path = entry.path();
        let path_str = path.to_string_lossy().to_string();
        let name = entry.file_name().to_string_lossy().to_string();
        let ext = util::extension_of(&name);
        let category = util::category_for_extension(&ext).as_str().to_string();
        let size = meta.len();
        let modified = unix_secs(meta.modified().ok());
        let accessed = unix_secs(meta.accessed().ok());
        let norm = util::norm_case(&path_str);
        let bucket = util::temp_bucket(&norm, &roots);
        let (is_temp, is_cache, bucket_key) = match bucket {
            Some((key, _, _)) => {
                let cache = matches!(key, "browser-cache" | "app-cache" | "system-cache");
                (true, cache, key.to_string())
            }
            None => {
                // Loose temporary files keep a temporary extension wherever they live.
                if matches!(ext.as_str(), "tmp" | "temp" | "dmp") {
                    (true, false, "other-temp".to_string())
                } else {
                    (false, false, String::new())
                }
            }
        };

        chunk.push(NewFile {
            path: path_str.clone(),
            name,
            ext,
            category,
            size_bytes: size,
            modified_at: modified,
            accessed_at: accessed,
            is_temp,
            is_cache,
            temp_bucket: bucket_key,
        });
        files += 1;
        bytes = bytes.saturating_add(size);

        // Add this file's size to its parent folder and every ancestor up to the scan root.
        if let Some(parent) = path.parent() {
            let mut current = util::norm_case(&parent.to_string_lossy());
            loop {
                let entry = dir_sizes.entry(current.clone()).or_insert((0, 0));
                entry.0 = entry.0.saturating_add(size);
                entry.1 += 1;
                if current == root_norm {
                    break;
                }
                match current.rfind('/') {
                    Some(idx) => {
                        let next = current[..idx].to_string();
                        if next.len() < root_norm.len() {
                            break;
                        }
                        current = next;
                    }
                    None => break,
                }
            }
        }

        last_path = path_str;

        if chunk.len() >= 2048 {
            db.insert_files(&scan.id, &chunk)?;
            chunk.clear();
        }
        if last_emit.elapsed() >= Duration::from_millis(150) {
            last_emit = Instant::now();
            emit(ScanProgress {
                phase: "walking".into(),
                files_scanned: files,
                dirs_scanned: dirs,
                bytes_scanned: bytes,
                current_path: last_path.clone(),
                message: "Reading file details...".into(),
                percent: None,
                ..base.clone()
            });
        }
    }

    if !chunk.is_empty() {
        db.insert_files(&scan.id, &chunk)?;
    }

    emit(ScanProgress {
        phase: "saving".into(),
        files_scanned: files,
        dirs_scanned: dirs,
        bytes_scanned: bytes,
        current_path: String::new(),
        message: "Saving folder totals...".into(),
        percent: None,
        ..base.clone()
    });
    let mut dirs_vec: Vec<(String, u64, u64)> = dir_sizes
        .into_iter()
        .map(|(path, (size, count))| (display_path(&path), size, count))
        .collect();
    dirs_vec.sort_by(|a, b| a.0.cmp(&b.0));
    db.insert_dir_totals(&scan.id, &dirs_vec)?;

    Ok(WalkOutcome {
        files,
        dirs,
        bytes,
        cancelled,
        reached_limit,
    })
}

/// Stored directory keys are normalized (lower case, forward slashes). Convert them
/// back to a readable Windows-style path for display.
fn display_path(norm: &str) -> String {
    let mut s = norm.replace('/', "\\");
    let mut chars = s.chars();
    if let Some(first) = chars.next() {
        s = format!("{}{}", first.to_ascii_uppercase(), chars.as_str());
    }
    s
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::fs;

    #[test]
    fn validates_scan_roots() {
        assert!(validate_root("").is_err());
        assert!(validate_root("relative\\path").is_err());
        let missing = std::env::temp_dir().join("si-missing-root-xyz");
        assert!(validate_root(&missing.to_string_lossy()).is_err());
        let dir = std::env::temp_dir().join(format!("si-root-{}", uuid::Uuid::new_v4()));
        fs::create_dir_all(&dir).unwrap();
        assert!(validate_root(&dir.to_string_lossy()).is_ok());
        let file = dir.join("a.txt");
        fs::write(&file, b"x").unwrap();
        assert!(validate_root(&file.to_string_lossy()).is_err());
        fs::remove_dir_all(&dir).unwrap();
    }

    #[test]
    fn display_path_capitalizes_drive_letter() {
        assert_eq!(display_path("c:/users/ayush"), "C:\\users\\ayush");
    }
}
