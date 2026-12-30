//! Storage Intelligence backend: Tauri commands, scan orchestration and local storage.

pub mod ai;
pub mod analyzer;
pub mod cleanup;
pub mod database;
pub mod model;
pub mod scanner;
pub mod state;
pub mod util;
pub mod windows;

use database::Database;
use model::*;
use state::{AppState, Inner};
use std::collections::BTreeMap;
use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::Arc;
use tauri::Emitter;
use tauri::Manager;

#[tauri::command]
fn get_app_info(state: tauri::State<'_, AppState>) -> AppInfo {
    AppInfo {
        name: "Storage Intelligence".into(),
        version: env!("CARGO_PKG_VERSION").into(),
        platform: windows::platform_name().into(),
        data_dir: state.inner.data_dir.to_string_lossy().to_string(),
        database_path: state.inner.db.path().to_string(),
        access_time_reliable: state.inner.access_reliable,
        access_time_note: state.inner.access_note.clone(),
    }
}

#[tauri::command]
fn list_drives() -> Vec<DriveInfo> {
    windows::list_drives()
}

#[tauri::command]
fn list_scans(state: tauri::State<'_, AppState>, limit: Option<u32>) -> CmdResult<Vec<ScanRecord>> {
    state.inner.db.list_scans(limit.unwrap_or(30).clamp(1, 200))
}

#[tauri::command]
fn get_scan(state: tauri::State<'_, AppState>, scan_id: String) -> CmdResult<ScanRecord> {
    state.inner
        .db
        .get_scan(&scan_id)?
        .ok_or_else(|| "The scan was not found.".to_string())
}

#[tauri::command]
fn start_scan(
    app: tauri::AppHandle,
    state: tauri::State<'_, AppState>,
    request: ScanRequest,
) -> CmdResult<ScanRecord> {
    // Only one scan can run at a time.
    if state
        .inner
        .scanning
        .compare_exchange(false, true, Ordering::SeqCst, Ordering::SeqCst)
        .is_err()
    {
        return Err("A scan is already running. Wait for it to finish or cancel it.".into());
    }

    let root = match scanner::validate_root(&request.root_path) {
        Ok(r) => r,
        Err(e) => {
            state.inner.scanning.store(false, Ordering::SeqCst);
            return Err(e);
        }
    };
    let settings = match state.inner.settings() {
        Ok(s) => s,
        Err(e) => {
            state.inner.scanning.store(false, Ordering::SeqCst);
            return Err(e);
        }
    };

    let root_text = root.to_string_lossy().to_string();
    let label = request
        .label
        .map(|l| l.trim().to_string())
        .filter(|l| !l.is_empty())
        .unwrap_or_else(|| {
            let trimmed = root_text.trim_end_matches(['\\', '/']);
            if trimmed.len() <= 3 {
                trimmed.to_string()
            } else {
                util::dir_file_name(&root)
            }
        });
    let mut scan = ScanRecord {
        id: uuid::Uuid::new_v4().to_string(),
        root_path: root_text,
        label,
        started_at: util::now_iso(),
        finished_at: None,
        status: ScanStatus::Running,
        files_scanned: 0,
        dirs_scanned: 0,
        total_bytes: 0,
        duplicates_done: false,
        error: None,
        access_time_reliable: state.inner.access_reliable,
    };
    if let Some(max) = request.max_files {
        if max > 0 && (max as u64) < settings.max_files_per_scan {
            let mut s = settings.clone();
            s.max_files_per_scan = (max as u64).clamp(1_000, 5_000_000);
            state.inner.db.insert_scan(&scan)?;
            state.inner.cancel.store(false, Ordering::SeqCst);
            spawn_scan(app.clone(), state.inner.clone(), &scan, &s);
            return Ok(scan);
        }
    }
    state.inner.db.insert_scan(&scan)?;
    state.inner.cancel.store(false, Ordering::SeqCst);
    spawn_scan(app, state.inner.clone(), &scan, &settings);
    let _ = &mut scan;
    Ok(scan)
}

fn spawn_scan(app: tauri::AppHandle, inner: Arc<Inner>, scan: &ScanRecord, settings: &Settings) {
    let scan = scan.clone();
    let settings = settings.clone();
    let db = inner.db.clone();
    let cancel = inner.cancel.clone();
    let emitter_inner = inner.clone();
    let emit: scanner::ProgressFn = Arc::new(move |progress: ScanProgress| {
        let _ = app.emit("scan-progress", &progress);
        if matches!(progress.phase.as_str(), "done" | "error" | "cancelled") {
            emitter_inner.scanning.store(false, Ordering::SeqCst);
        }
    });
    std::thread::spawn(move || {
        scanner::execute_scan(&scan, &settings, db, cancel, emit);
        // Safety net in case the walk returns without a terminal event.
        inner.scanning.store(false, Ordering::SeqCst);
    });
}

#[tauri::command]
fn cancel_scan(state: tauri::State<'_, AppState>) {
    state.inner.cancel.store(true, Ordering::SeqCst);
}

#[tauri::command]
fn get_scan_files(state: tauri::State<'_, AppState>, query: FileQuery) -> CmdResult<FilePage> {
    state
        .inner
        .db
        .query_files(&query, state.inner.access_reliable)
}

#[tauri::command]
fn get_duplicates(state: tauri::State<'_, AppState>, scan_id: String) -> CmdResult<DuplicateSummary> {
    let scan = state
        .inner
        .db
        .get_scan(&scan_id)?
        .ok_or_else(|| "The scan was not found.".to_string())?;
    if !scan.duplicates_done {
        return Ok(DuplicateSummary {
            scan_id,
            done: false,
            group_count: 0,
            wasted_bytes: 0,
            groups: Vec::new(),
            access_time_reliable: state.inner.access_reliable,
        });
    }
    state.inner.db.get_duplicates(&scan_id, state.inner.access_reliable)
}

#[tauri::command]
fn get_temp_report(state: tauri::State<'_, AppState>, scan_id: String) -> CmdResult<TempReport> {
    let scan = state
        .inner
        .db
        .get_scan(&scan_id)?
        .ok_or_else(|| "The scan was not found.".to_string())?;
    state
        .inner
        .db
        .temp_report(&scan_id, &scan.root_path, state.inner.access_reliable)
}

#[tauri::command]
fn get_treemap(
    state: tauri::State<'_, AppState>,
    scan_id: String,
    max_depth: Option<usize>,
    min_size_bytes: Option<u64>,
) -> CmdResult<TreemapNode> {
    let scan = state
        .inner
        .db
        .get_scan(&scan_id)?
        .ok_or_else(|| "The scan was not found.".to_string())?;
    let dirs = state.inner.db.list_dir_totals(&scan_id)?;
    Ok(analyzer::build_treemap(
        &scan.root_path,
        &dirs,
        max_depth.unwrap_or(4).clamp(1, 8),
        min_size_bytes.unwrap_or(1024 * 1024),
    ))
}

#[tauri::command]
fn get_dashboard(state: tauri::State<'_, AppState>, scan_id: String) -> CmdResult<DashboardStats> {
    let scan = state
        .inner
        .db
        .get_scan(&scan_id)?
        .ok_or_else(|| "The scan was not found.".to_string())?;
    let settings = state.inner.settings()?;
    analyzer::dashboard_stats(&state.inner.db, &scan, &settings)
}

#[tauri::command]
fn preview_cleanup(
    state: tauri::State<'_, AppState>,
    scan_id: Option<String>,
    paths: Vec<String>,
) -> CmdResult<CleanupPreview> {
    cleanup::preview(&state.inner.db, scan_id.as_deref(), &paths)
}

#[tauri::command]
fn execute_cleanup(
    state: tauri::State<'_, AppState>,
    request: CleanupRequest,
) -> CmdResult<CleanupResult> {
    cleanup::execute(&state.inner.db, &request)
}

#[tauri::command]
fn list_cleanup_history(
    state: tauri::State<'_, AppState>,
    limit: Option<u32>,
) -> CmdResult<Vec<CleanupRecord>> {
    state.inner.db.list_cleanup_history(limit.unwrap_or(50).clamp(1, 200))
}

#[tauri::command]
fn get_settings(state: tauri::State<'_, AppState>) -> CmdResult<Settings> {
    state.inner.settings()
}

#[tauri::command]
fn save_settings(state: tauri::State<'_, AppState>, settings: Settings) -> CmdResult<Settings> {
    let clean = settings.sanitized();
    state.inner.db.save_settings(&clean)?;
    Ok(clean)
}

// ---------------------------------------------------------------------- AI

#[tauri::command]
fn ai_key_status() -> BTreeMap<String, bool> {
    ai::key_status()
}

#[tauri::command]
fn save_ai_key(provider: String, key: String) -> CmdResult<()> {
    ai::save_key(&provider, &key)
}

#[tauri::command]
fn delete_ai_key(provider: String) -> CmdResult<bool> {
    ai::delete_key(&provider)
}

#[tauri::command]
fn build_ai_payload(
    state: tauri::State<'_, AppState>,
    options: AiShareOptions,
) -> CmdResult<AiPayloadPreview> {
    let settings = state.inner.settings()?;
    ai::build_payload(&state.inner.db, &settings, &options)
}

#[tauri::command]
async fn ai_analyze(
    state: tauri::State<'_, AppState>,
    payload_json: String,
    question: Option<String>,
    consent: bool,
) -> CmdResult<AiAnalysis> {
    let settings = state.inner.settings()?;
    let key = if ai::is_local(&settings.ai.provider) {
        None
    } else {
        ai::get_key(&settings.ai.provider)?
    };
    let response = ai::analyze(
        &settings.ai,
        key.as_deref(),
        &payload_json,
        question.as_deref(),
        consent,
    )
    .await?;
    let analysis = AiAnalysis {
        id: uuid::Uuid::new_v4().to_string(),
        created_at: util::now_iso(),
        provider: settings.ai.provider.clone(),
        model: settings.ai.model.clone(),
        question: question.unwrap_or_default().trim().to_string(),
        response,
        payload_bytes: payload_json.len(),
    };
    if settings.ai.save_history {
        // Saving history is best effort; a write problem must not hide the answer.
        let _ = state.inner.db.insert_ai_analysis(&analysis);
    }
    Ok(analysis)
}

#[tauri::command]
async fn test_ai_connection(state: tauri::State<'_, AppState>) -> CmdResult<ConnectionStatus> {
    let settings = state.inner.settings()?;
    let key = if ai::is_local(&settings.ai.provider) {
        None
    } else {
        ai::get_key(&settings.ai.provider)?
    };
    Ok(ai::test_connection(&settings.ai, key.as_deref()).await)
}

#[tauri::command]
fn list_ai_analyses(
    state: tauri::State<'_, AppState>,
    limit: Option<u32>,
) -> CmdResult<Vec<AiAnalysis>> {
    state.inner.db.list_ai_analyses(limit.unwrap_or(20).clamp(1, 100))
}

#[tauri::command]
fn delete_ai_analysis(state: tauri::State<'_, AppState>, id: String) -> CmdResult<()> {
    state.inner.db.delete_ai_analysis(&id)
}

// ------------------------------------------------------------- file actions

#[tauri::command]
fn reveal_in_explorer(path: String) -> CmdResult<()> {
    windows::reveal_in_explorer(&path)
}

#[tauri::command]
fn open_folder(path: String) -> CmdResult<()> {
    windows::open_folder(&path)
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::fs;
    use std::sync::Mutex;

    /// End-to-end backend test: database, scan, duplicates, queries, treemap,
    /// dashboard, cleanup preview and settings round trip, all on a real fixture.
    #[test]
    fn end_to_end_scan_analysis_and_cleanup_rules() {
        let base = std::env::current_dir()
            .unwrap()
            .join("target")
            .join("si-test-fixtures")
            .join(format!("e2e-{}", uuid::Uuid::new_v4()));
        let scan_root = base.join("data");
        fs::create_dir_all(scan_root.join("docs")).unwrap();
        fs::create_dir_all(scan_root.join("media")).unwrap();
        fs::create_dir_all(scan_root.join("nested").join("deep")).unwrap();

        // Two identical files, one different small file, one large file.
        let dup_bytes = vec![b'z'; 2048];
        fs::write(scan_root.join("docs").join("copy-a.bin"), &dup_bytes).unwrap();
        fs::write(scan_root.join("nested").join("deep").join("copy-b.bin"), &dup_bytes).unwrap();
        fs::write(scan_root.join("docs").join("unique.txt"), b"unique content here").unwrap();
        let big_bytes = vec![b'q'; 1_500_000];
        let big_path = scan_root.join("media").join("big-file.bin");
        fs::write(&big_path, &big_bytes).unwrap();

        let db_path = base.join("test.db");
        let db = Arc::new(Database::open(&db_path.to_string_lossy()).unwrap());

        // Settings round trip + sanitize.
        let mut settings = Settings::default();
        settings.duplicate_min_size_kb = 1;
        settings.large_file_threshold_mb = 1;
        settings.ai.provider = "not-a-provider".into();
        let clean = settings.clone().sanitized();
        assert_eq!(clean.ai.provider, "openai");
        db.save_settings(&clean).unwrap();
        let loaded = db.get_settings().unwrap();
        assert_eq!(loaded.duplicate_min_size_kb, 1);
        assert_eq!(loaded.large_file_threshold_mb, 1);

        // Scan.
        let scan = ScanRecord {
            id: uuid::Uuid::new_v4().to_string(),
            root_path: scan_root.to_string_lossy().to_string(),
            label: "fixture".into(),
            started_at: util::now_iso(),
            finished_at: None,
            status: ScanStatus::Running,
            files_scanned: 0,
            dirs_scanned: 0,
            total_bytes: 0,
            duplicates_done: false,
            error: None,
            access_time_reliable: false,
        };
        db.insert_scan(&scan).unwrap();
        let events: Arc<Mutex<Vec<String>>> = Arc::new(Mutex::new(Vec::new()));
        let events_ref = events.clone();
        let emit: scanner::ProgressFn = Arc::new(move |p: ScanProgress| {
            events_ref.lock().unwrap().push(p.phase);
        });
        scanner::execute_scan(&scan, &clean, db.clone(), Arc::new(AtomicBool::new(false)), emit);

        let saved = db.get_scan(&scan.id).unwrap().unwrap();
        assert_eq!(saved.status, ScanStatus::Completed, "scan error: {:?}", saved.error);
        assert_eq!(saved.files_scanned, 4);
        assert_eq!(saved.total_bytes, 2048 * 2 + 19 + 1_500_000);
        assert!(saved.duplicates_done, "duplicate error: {:?}", saved.error);
        let phases = events.lock().unwrap().clone();
        assert!(phases.contains(&"done".to_string()));

        // Duplicates: exactly the two identical 2 KB files.
        let dups = db.get_duplicates(&scan.id, false).unwrap();
        assert_eq!(dups.group_count, 1);
        assert_eq!(dups.groups[0].members.len(), 2);
        assert_eq!(dups.wasted_bytes, 2048);
        assert!(dups.groups[0].keep_suggestion.ends_with("copy-a.bin"));

        // Large files query.
        let large = db
            .query_files(
                &FileQuery {
                    scan_id: scan.id.clone(),
                    min_size_bytes: Some(1024 * 1024),
                    sort: Some("size".into()),
                    descending: Some(true),
                    limit: Some(50),
                    offset: Some(0),
                    ..Default::default()
                },
                false,
            )
            .unwrap();
        assert_eq!(large.total, 1);
        assert_eq!(large.items[0].name, "big-file.bin");
        assert_eq!(large.items[0].category, "Data");

        // Search filter.
        let found = db
            .query_files(
                &FileQuery {
                    scan_id: scan.id.clone(),
                    search: Some("unique".into()),
                    limit: Some(10),
                    ..Default::default()
                },
                false,
            )
            .unwrap();
        assert_eq!(found.total, 1);
        assert_eq!(found.items[0].name, "unique.txt");

        // Dashboard.
        let stats = analyzer::dashboard_stats(&db, &saved, &clean).unwrap();
        assert_eq!(stats.duplicate_group_count, 1);
        assert_eq!(stats.large_count, 1);
        assert_eq!(stats.temp_count, 0);
        assert!(stats.category_counts.iter().any(|c| c.category == "Media" || c.category == "Data"));

        // Treemap totals match the scan total.
        let dirs = db.list_dir_totals(&scan.id).unwrap();
        let tree = analyzer::build_treemap(&saved.root_path, &dirs, 4, 1);
        assert_eq!(tree.size_bytes, saved.total_bytes);
        assert!(tree.children.iter().any(|c| c.name == "media" && c.size_bytes == 1_500_000));

        // Cleanup preview: file inside scan root is allowed, outside path is blocked.
        let allowed = cleanup::preview(&db, Some(&scan.id), &[big_path.to_string_lossy().to_string()]).unwrap();
        assert_eq!(allowed.allowed_count, 1);
        assert_eq!(allowed.blocked_count, 0);

        let outside = base.join("outside.txt");
        fs::write(&outside, b"x").unwrap();
        let blocked = cleanup::preview(&db, Some(&scan.id), &[outside.to_string_lossy().to_string()]).unwrap();
        assert_eq!(blocked.allowed_count, 0);
        assert_eq!(blocked.blocked_count, 1);
        assert!(blocked.items[0].reason.contains("outside"));

        // Execute without confirmation must fail and change nothing.
        let no_confirm = cleanup::execute(
            &db,
            &CleanupRequest {
                scan_id: Some(scan.id.clone()),
                paths: vec![big_path.to_string_lossy().to_string()],
                confirmation: false,
            },
        );
        assert!(no_confirm.is_err());
        assert!(big_path.exists());

        // Confirmed request with only blocked paths: nothing goes to the Recycle Bin.
        let blocked_run = cleanup::execute(
            &db,
            &CleanupRequest {
                scan_id: Some(scan.id.clone()),
                paths: vec![outside.to_string_lossy().to_string()],
                confirmation: true,
            },
        )
        .unwrap();
        assert_eq!(blocked_run.removed.len(), 0);
        assert_eq!(blocked_run.failed.len(), 1);
        assert!(outside.exists());
        let history = db.list_cleanup_history(10).unwrap();
        assert_eq!(history.len(), 1);

        fs::remove_dir_all(&base).unwrap();
    }
}

pub fn run() {
    tauri::Builder::default()
        .plugin(tauri_plugin_dialog::init())
        .setup(|app| {
            let data_dir = app
                .path()
                .app_data_dir()
                .unwrap_or_else(|_| std::path::PathBuf::from("storage-intelligence-data"));
            std::fs::create_dir_all(&data_dir)
                .map_err(|e| format!("Could not create the data folder: {}", e))?;
            let db_path = data_dir.join("storage-intelligence.db");
            let db_path_str = db_path.to_string_lossy().to_string();
            let db = Database::open(&db_path_str).map_err(|e| format!("Could not open the local database: {}", e))?;
            // A scan cannot survive an app restart; do not leave it shown as running.
            db.mark_stale_scans()?;
            let (access_reliable, access_note) = windows::access_time_status();
            app.manage(AppState {
                inner: Arc::new(Inner {
                    db: Arc::new(db),
                    data_dir,
                    access_reliable,
                    access_note,
                    scanning: AtomicBool::new(false),
                    cancel: Arc::new(AtomicBool::new(false)),
                }),
            });
            Ok(())
        })
        .invoke_handler(tauri::generate_handler![
            get_app_info,
            list_drives,
            list_scans,
            get_scan,
            start_scan,
            cancel_scan,
            get_scan_files,
            get_duplicates,
            get_temp_report,
            get_treemap,
            get_dashboard,
            preview_cleanup,
            execute_cleanup,
            list_cleanup_history,
            get_settings,
            save_settings,
            ai_key_status,
            save_ai_key,
            delete_ai_key,
            build_ai_payload,
            ai_analyze,
            test_ai_connection,
            list_ai_analyses,
            delete_ai_analysis,
            reveal_in_explorer,
            open_folder
        ])
        .run(tauri::generate_context!())
        .expect("error while running Storage Intelligence");
}
