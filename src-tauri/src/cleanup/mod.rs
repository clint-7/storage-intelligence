//! Safe, reviewed cleanup. Every path is validated in the backend and sent to the
//! Windows Recycle Bin. Nothing is deleted permanently and nothing runs automatically.

use crate::database::Database;
use crate::model::*;
use crate::util::{self, TempRoots};
use std::path::Path;

/// Validate one path and return a cleanup item with its allowed/blocked decision.
fn evaluate(path_raw: &str, scan_root: Option<&str>, roots: &TempRoots) -> CleanupItem {
    let mut item = CleanupItem {
        path: path_raw.to_string(),
        name: Path::new(path_raw)
            .file_name()
            .map(|s| s.to_string_lossy().to_string())
            .unwrap_or_else(|| path_raw.to_string()),
        size_bytes: 0,
        category: util::category_for_name(path_raw).to_string(),
        is_dir: false,
        exists: false,
        status: "blocked".into(),
        reason: String::new(),
        is_temp: false,
        is_cache: false,
    };

    let path = match util::validate_absolute_path(path_raw) {
        Ok(p) => p,
        Err(e) => {
            item.reason = e;
            return item;
        }
    };
    let norm = util::norm_case(&path.to_string_lossy());

    match std::fs::symlink_metadata(&path) {
        Ok(meta) => {
            item.exists = true;
            item.is_dir = meta.is_dir();
            item.size_bytes = if meta.is_file() { meta.len() } else { 0 };
            if meta.file_type().is_symlink() {
                item.reason = "Links and junctions are not cleaned.".into();
                return item;
            }
        }
        Err(_) => {
            item.reason = "The file no longer exists or cannot be read.".into();
            return item;
        }
    }

    item.is_temp = util::is_temp_file(&norm, &item.name.to_ascii_lowercase(), roots);
    item.is_cache = util::is_cache_path(&norm, roots);

    if item.is_dir {
        item.reason = "Folders cannot be cleaned here. Select the files inside the folder.".into();
        return item;
    }
    if let Some(reason) = util::protected_reason(&norm, roots) {
        item.reason = reason.to_string();
        return item;
    }

    // Scope check: allowed inside the recorded scan root, or inside a known temp/cache location.
    let in_scan = scan_root
        .map(|r| {
            let root = util::norm_case(r);
            !root.is_empty() && (norm.starts_with(&format!("{}/", root)))
        })
        .unwrap_or(false);
    if !in_scan && !item.is_temp && !item.is_cache {
        item.reason = "This path is outside the scanned folder and is not a temp or cache file.".into();
        return item;
    }

    item.status = "allowed".into();
    item.reason = if item.is_cache {
        "Cache file inside a known cache location. It goes to the Recycle Bin.".into()
    } else if item.is_temp {
        "Temp file inside a known temp location. It goes to the Recycle Bin.".into()
    } else {
        "Inside the scanned folder. It goes to the Recycle Bin.".into()
    };
    item
}

fn scan_root_for(db: &Database, scan_id: Option<&str>) -> Result<Option<String>, String> {
    match scan_id {
        Some(id) if !id.trim().is_empty() => match db.get_scan(id)? {
            Some(scan) => Ok(Some(scan.root_path)),
            None => Err("The scan was not found.".into()),
        },
        _ => Ok(None),
    }
}

/// Build a preview for a set of paths without touching anything.
pub fn preview(db: &Database, scan_id: Option<&str>, paths: &[String]) -> Result<CleanupPreview, String> {
    if paths.len() > 10_000 {
        return Err("Too many items in one cleanup request (limit 10,000).".into());
    }
    let roots = TempRoots::from_env();
    let root = scan_root_for(db, scan_id)?;
    let items: Vec<CleanupItem> = paths
        .iter()
        .map(|p| evaluate(p.trim(), root.as_deref(), &roots))
        .collect();
    let allowed: Vec<&CleanupItem> = items.iter().filter(|i| i.status == "allowed").collect();
    let blocked: Vec<&CleanupItem> = items.iter().filter(|i| i.status != "allowed").collect();
    Ok(CleanupPreview {
        allowed_count: allowed.len(),
        allowed_bytes: allowed.iter().map(|i| i.size_bytes).sum(),
        blocked_count: blocked.len(),
        blocked_bytes: blocked.iter().map(|i| i.size_bytes).sum(),
        total_count: items.len(),
        total_bytes: items.iter().map(|i| i.size_bytes).sum(),
        items,
    })
}

/// Send validated files to the Windows Recycle Bin and record the result.
pub fn execute(db: &Database, req: &CleanupRequest) -> Result<CleanupResult, String> {
    if !req.confirmation {
        return Err("Cleanup needs your explicit confirmation.".into());
    }
    if req.paths.is_empty() {
        return Err("No items were selected for cleanup.".into());
    }
    let preview = preview(db, req.scan_id.as_deref(), &req.paths)?;
    let mut removed: Vec<CleanupOutcome> = Vec::new();
    let mut failed: Vec<CleanupOutcome> = Vec::new();

    for item in &preview.items {
        if item.status != "allowed" {
            failed.push(CleanupOutcome {
                path: item.path.clone(),
                name: item.name.clone(),
                size_bytes: item.size_bytes,
                success: false,
                message: item.reason.clone(),
            });
            continue;
        }
        // Re-check right before touching the file system.
        let roots = TempRoots::from_env();
        let root = scan_root_for(db, req.scan_id.as_deref())?;
        let fresh = evaluate(&item.path, root.as_deref(), &roots);
        if fresh.status != "allowed" {
            failed.push(CleanupOutcome {
                path: item.path.clone(),
                name: item.name.clone(),
                size_bytes: item.size_bytes,
                success: false,
                message: fresh.reason,
            });
            continue;
        }
        match trash::delete(&fresh.path) {
            Ok(()) => removed.push(CleanupOutcome {
                path: fresh.path.clone(),
                name: fresh.name.clone(),
                size_bytes: fresh.size_bytes,
                success: true,
                message: "Moved to the Recycle Bin.".into(),
            }),
            Err(e) => failed.push(CleanupOutcome {
                path: fresh.path.clone(),
                name: fresh.name.clone(),
                size_bytes: fresh.size_bytes,
                success: false,
                message: format!("Could not move to the Recycle Bin: {}", e),
            }),
        }
    }

    let freed_bytes: u64 = removed.iter().map(|r| r.size_bytes).sum();
    let history_id = uuid::Uuid::new_v4().to_string();
    let status = if removed.is_empty() {
        "failed"
    } else if failed.is_empty() {
        "completed"
    } else {
        "partial"
    };
    let mut all_items = removed.clone();
    all_items.extend(failed.clone());
    let record = CleanupRecord {
        id: history_id.clone(),
        created_at: util::now_iso(),
        scan_id: req.scan_id.clone(),
        item_count: all_items.len(),
        freed_bytes,
        status: status.to_string(),
        items: all_items,
    };
    db.insert_cleanup_history(&record)?;

    Ok(CleanupResult {
        removed,
        failed,
        freed_bytes,
        total_requested: preview.total_count,
        history_id,
    })
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::fs;

    fn temp_fixture(name: &str) -> std::path::PathBuf {
        let dir = std::env::temp_dir().join(format!("si-cleanup-test-{}-{}", name, uuid::Uuid::new_v4()));
        fs::create_dir_all(&dir).unwrap();
        dir
    }

    #[test]
    fn blocks_relative_empty_and_missing_paths() {
        let roots = TempRoots::from_env();
        for bad in ["", "relative\\file.txt", "C:\\definitely\\missing\\file-xyz.tmp"] {
            let item = evaluate(bad, None, &roots);
            assert_eq!(item.status, "blocked", "path should be blocked: {}", bad);
            assert!(!item.reason.is_empty());
        }
    }

    #[test]
    fn blocks_files_outside_scan_root_and_temp() {
        let roots = TempRoots::from_env();
        // Build the fixture outside the Temp folder so the temp allowlist does not apply.
        let base = std::env::current_dir()
            .unwrap()
            .join("target")
            .join("si-test-fixtures")
            .join(format!("outside-{}", uuid::Uuid::new_v4()));
        fs::create_dir_all(&base).unwrap();
        let file = base.join("data.bin");
        fs::write(&file, b"hello").unwrap();
        let item = evaluate(&file.to_string_lossy(), None, &roots);
        assert_eq!(item.status, "blocked", "reason: {}", item.reason);
        assert!(item.reason.contains("outside"));
        fs::remove_dir_all(&base).unwrap();
    }

    #[test]
    fn allows_files_in_known_temp_folder() {
        let roots = TempRoots::from_env();
        let dir = temp_fixture("temp-allowed");
        let file = dir.join("cache.tmp");
        fs::write(&file, b"hello").unwrap();
        let item = evaluate(&file.to_string_lossy(), None, &roots);
        assert_eq!(item.status, "allowed", "reason: {}", item.reason);
        fs::remove_dir_all(&dir).unwrap();
    }

    #[test]
    fn allows_file_inside_scan_root() {
        let roots = TempRoots::from_env();
        let dir = temp_fixture("inside");
        let file = dir.join("data.bin");
        fs::write(&file, b"hello").unwrap();
        let item = evaluate(&file.to_string_lossy(), Some(&dir.to_string_lossy()), &roots);
        assert_eq!(item.status, "allowed");
        fs::remove_dir_all(&dir).unwrap();
    }

    #[test]
    fn blocks_folders_and_drive_roots() {
        let roots = TempRoots::from_env();
        assert_eq!(evaluate("C:\\", Some("C:\\"), &roots).status, "blocked");
        let dir = temp_fixture("folder");
        let item = evaluate(&dir.to_string_lossy(), Some(&dir.to_string_lossy()), &roots);
        assert_eq!(item.status, "blocked");
        assert!(item.reason.contains("Folders"));
        fs::remove_dir_all(&dir).unwrap();
    }
}
