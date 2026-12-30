//! Analysis: duplicate detection (size -> partial hash -> full SHA-256),
//! treemap construction and dashboard aggregation.

use crate::database::{Database, DupCandidate};
use crate::model::*;
use crate::util;
use rayon::prelude::*;
use sha2::{Digest, Sha256};
use std::collections::HashMap;
use std::fs::File;
use std::io::Read;
use std::path::Path;
use std::sync::atomic::{AtomicBool, AtomicU64, Ordering};
use std::sync::Arc;

const PARTIAL_BYTES: u64 = 64 * 1024;

/// Group candidates by size. Groups with fewer than two members are dropped.
pub fn group_by_size(candidates: &[DupCandidate], min_size: u64) -> Vec<Vec<DupCandidate>> {
    let mut by_size: HashMap<u64, Vec<DupCandidate>> = HashMap::new();
    for c in candidates {
        if c.size_bytes >= min_size && c.size_bytes > 0 {
            by_size.entry(c.size_bytes).or_default().push(c.clone());
        }
    }
    by_size.into_values().filter(|v| v.len() > 1).collect()
}

fn hash_file(path: &Path, partial: bool) -> Option<String> {
    let mut file = File::open(path).ok()?;
    let len = file.metadata().ok()?.len();
    let mut hasher = Sha256::new();
    let mut buf = vec![0u8; 128 * 1024];
    if partial {
        let head = len.min(PARTIAL_BYTES) as usize;
        file.read_exact(&mut buf[..head]).ok()?;
        hasher.update(&buf[..head]);
    } else {
        loop {
            let n = file.read(&mut buf).ok()?;
            if n == 0 {
                break;
            }
            hasher.update(&buf[..n]);
        }
    }
    let digest = hasher.finalize();
    Some(digest.iter().map(|b| format!("{:02x}", b)).collect())
}

/// Find duplicate groups for a scan and store them. Returns the number of groups.
pub fn find_duplicates(
    db: &Arc<Database>,
    scan_id: &str,
    min_size: u64,
    cancel: &Arc<AtomicBool>,
    emit: &(dyn Fn(ScanProgress) + Send + Sync),
    base: &ScanProgress,
) -> Result<u64, String> {
    let candidates = db.duplicate_candidates(scan_id, min_size)?;
    let size_groups = group_by_size(&candidates, min_size);
    let total_candidates: u64 = size_groups.iter().map(|g| g.len() as u64).sum();
    let mut checked: u64 = 0;

    // Stage 1: partial hash (first 64 KiB) for every same-size candidate.
    let mut partial_groups: Vec<(u64, Vec<DupCandidate>)> = Vec::new();
    for group in size_groups {
        if cancel.load(Ordering::SeqCst) {
            return Ok(0);
        }
        let size = group[0].size_bytes;
        let hashed: Vec<(Option<String>, DupCandidate)> = group
            .into_par_iter()
            .map(|c| (hash_file(Path::new(&c.path), true), c))
            .collect();
        checked += hashed.len() as u64;
        emit(ScanProgress {
            phase: "hashing".into(),
            message: format!("Comparing candidates: {} of {}", checked, total_candidates),
            percent: if total_candidates > 0 {
                Some((checked as f64 / total_candidates as f64) * 40.0)
            } else {
                None
            },
            ..base.clone()
        });
        let mut by_hash: HashMap<String, Vec<DupCandidate>> = HashMap::new();
        for (h, c) in hashed {
            if let Some(h) = h {
                by_hash.entry(h).or_default().push(c);
            }
        }
        for (_, members) in by_hash {
            if members.len() > 1 {
                partial_groups.push((size, members));
            }
        }
    }

    // Stage 2: full hash for files that matched in stage 1.
    let total_full: u64 = partial_groups.iter().map(|(_, m)| m.len() as u64).sum();
    let done_full = Arc::new(AtomicU64::new(0));
    let mut full_groups: Vec<DuplicateGroup> = Vec::new();
    for (size, members) in partial_groups {
        if cancel.load(Ordering::SeqCst) {
            return Ok(0);
        }
        let done_ref = done_full.clone();
        let total_for_closure = total_full.max(1);
        let emit_ref = emit;
        let base_ref = base;
        let hashed: Vec<(Option<String>, DupCandidate)> = members
            .into_par_iter()
            .map(|c| {
                let h = hash_file(Path::new(&c.path), false);
                let n = done_ref.fetch_add(1, Ordering::SeqCst) + 1;
                if n % 8 == 0 || n == total_for_closure {
                    emit_ref(ScanProgress {
                        phase: "hashing".into(),
                        message: format!("Hashing matching files: {} of {}", n, total_for_closure),
                        percent: Some(40.0 + (n as f64 / total_for_closure as f64) * 60.0),
                        ..base_ref.clone()
                    });
                }
                (h, c)
            })
            .collect();
        let mut by_hash: HashMap<String, Vec<DupCandidate>> = HashMap::new();
        for (h, c) in hashed {
            if let Some(h) = h {
                by_hash.entry(h).or_default().push(c);
            }
        }
        for (hash, members) in by_hash {
            if members.len() < 2 {
                continue;
            }
            let ids: Vec<i64> = members.iter().map(|m| m.id).collect();
            let rows = db.files_by_ids(&ids)?;
            if rows.len() < 2 {
                continue;
            }
            // Keep suggestion: prefer files outside temp/cache, then the shortest path.
            let keep = rows
                .iter()
                .min_by_key(|r| {
                    (
                        if r.is_temp || r.is_cache { 1 } else { 0 },
                        r.path.len(),
                        r.path.clone(),
                    )
                })
                .map(|r| r.path.clone())
                .unwrap_or_default();
            let wasted = size.saturating_mul((rows.len() as u64).saturating_sub(1));
            full_groups.push(DuplicateGroup {
                id: uuid::Uuid::new_v4().to_string(),
                hash,
                size_bytes: size,
                wasted_bytes: wasted,
                keep_suggestion: keep,
                members: rows,
            });
        }
    }
    full_groups.sort_by(|a, b| b.wasted_bytes.cmp(&a.wasted_bytes));
    db.replace_duplicates(scan_id, &full_groups)?;
    Ok(full_groups.len() as u64)
}

/// Build a directory treemap from the stored directory totals.
pub fn build_treemap(
    root: &str,
    dirs: &[(String, u64, u64)],
    max_depth: usize,
    min_size: u64,
) -> TreemapNode {
    #[derive(Default)]
    struct Acc {
        size: u64,
        files: u64,
        children: HashMap<String, String>, // child path -> child path (ordered later)
    }
    let root_norm = util::norm_case(root);
    let mut map: HashMap<String, Acc> = HashMap::new();
    let mut display: HashMap<String, String> = HashMap::new();

    // Register each directory and every ancestor up to the scan root.
    // A path counts only when it is the root itself or below it on a folder boundary.
    let root_prefix = format!("{}/", root_norm);
    for (path, size, files) in dirs {
        let norm = util::norm_case(path);
        if norm != root_norm && !norm.starts_with(&root_prefix) {
            continue;
        }
        let mut current = norm.clone();
        let mut is_first = true;
        loop {
            let entry = map.entry(current.clone()).or_default();
            display.entry(current.clone()).or_insert_with(|| path.clone());
            if is_first {
                entry.size = entry.size.saturating_add(*size);
                entry.files = entry.files.saturating_add(*files);
                is_first = false;
            }
            if current == root_norm {
                break;
            }
            let parent = match current.rfind('/') {
                Some(idx) => current[..idx].to_string(),
                None => break,
            };
            if parent.len() < root_norm.len() {
                break;
            }
            let parent_entry = map.entry(parent.clone()).or_default();
            parent_entry.children.insert(current.clone(), current.clone());
            current = parent;
        }
    }

    fn build(
        key: &str,
        display_root: &str,
        depth: usize,
        max_depth: usize,
        min_size: u64,
        map: &HashMap<String, Acc>,
        display: &HashMap<String, String>,
    ) -> TreemapNode {
        let acc = map.get(key);
        let size = acc.map(|a| a.size).unwrap_or(0);
        let files = acc.map(|a| a.files).unwrap_or(0);
        let path = display.get(key).cloned().unwrap_or_else(|| key.to_string());
        let name = if key == util::norm_case(display_root) {
            crate::util::dir_file_name(Path::new(&path))
        } else {
            Path::new(&path)
                .file_name()
                .map(|s| s.to_string_lossy().to_string())
                .unwrap_or_else(|| path.clone())
        };
        let mut children: Vec<TreemapNode> = Vec::new();
        if depth < max_depth {
            if let Some(a) = acc {
                let mut keys: Vec<&String> = a.children.keys().collect();
                keys.sort();
                for child in keys {
                    let child_node = build(child, display_root, depth + 1, max_depth, min_size, map, display);
                    if child_node.size_bytes >= min_size {
                        children.push(child_node);
                    }
                }
                children.sort_by(|a, b| b.size_bytes.cmp(&a.size_bytes));
                // A folder with exactly one child folder would show as one solid block.
                // Skip that level and show the grandchildren instead.
                if children.len() == 1 && !children[0].children.is_empty() {
                    children = std::mem::take(&mut children[0].children);
                    children.sort_by(|a, b| b.size_bytes.cmp(&a.size_bytes));
                }
            }
        }
        TreemapNode {
            name,
            path,
            size_bytes: size,
            file_count: files,
            is_dir: true,
            category: None,
            children,
        }
    }

    build(
        &root_norm,
        &root_norm,
        0,
        max_depth.max(1),
        min_size,
        &map,
        &display,
    )
}

/// Dashboard aggregation for a completed scan.
pub fn dashboard_stats(db: &Database, scan: &ScanRecord, settings: &Settings) -> Result<DashboardStats, String> {
    let scan_id = &scan.id;
    let category_counts = db.category_stats(scan_id)?;
    let (duplicate_group_count, duplicate_wasted_bytes) = db.duplicate_totals(scan_id)?;
    let (temp_count, temp_bytes) = db.temp_totals(scan_id)?;
    let large_min = settings.large_file_threshold_mb.saturating_mul(1024 * 1024);
    let (large_count, large_bytes) = db.count_files(scan_id, large_min, i64::MAX as u64, i64::MAX)?;
    let now = util::unix_now();
    let cutoff = now.saturating_sub((settings.unused_days as i64).saturating_mul(86_400));
    let (unused_count, unused_bytes) = db.count_files(scan_id, 1, i64::MAX as u64, cutoff)?;

    // Top-level folders below the scan root.
    let dirs = db.list_dir_totals(scan_id)?;
    let root_norm = util::norm_case(&scan.root_path);
    let mut top: Vec<FolderStat> = Vec::new();
    for (path, size, _files) in dirs {
        let norm = util::norm_case(&path);
        if norm == root_norm {
            continue;
        }
        if let Some(rest) = norm.strip_prefix(&format!("{}/", root_norm)) {
            if !rest.contains('/') {
                top.push(FolderStat {
                    name: util::dir_file_name(Path::new(&path)),
                    size_bytes: size,
                });
            }
        }
    }
    top.sort_by(|a, b| b.size_bytes.cmp(&a.size_bytes));
    top.truncate(12);

    Ok(DashboardStats {
        scan: scan.clone(),
        category_counts,
        duplicate_group_count,
        duplicate_wasted_bytes,
        temp_count,
        temp_bytes,
        large_count,
        large_bytes,
        unused_count,
        unused_bytes,
        top_folders: top,
    })
}

/// Probe a file for hashing tests.
#[allow(dead_code)]
pub fn hash_full(path: &Path) -> Option<String> {
    hash_file(path, false)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn treemap_collapses_single_child_and_keeps_root_boundary() {
        let dirs = vec![
            ("C:/data".to_string(), 100u64, 4u64),
            ("C:/data/only".to_string(), 100, 4),
            ("C:/data/only/alpha".to_string(), 60, 2),
            ("C:/data/only/beta".to_string(), 40, 2),
            ("C:/data2".to_string(), 50, 1),
            ("C:/data2/other".to_string(), 50, 1),
        ];
        let tree = build_treemap("C:/data", &dirs, 4, 1);
        assert_eq!(tree.size_bytes, 100);
        let names: Vec<&str> = tree.children.iter().map(|c| c.name.as_str()).collect();
        assert_eq!(names, vec!["alpha", "beta"]);
    }
}

