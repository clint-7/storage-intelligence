//! Data types shared between the backend modules and the frontend (serde camelCase).

use serde::{Deserialize, Serialize};

pub type CmdResult<T> = Result<T, String>;

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct DriveInfo {
    pub id: String,
    pub name: String,
    pub mount_point: String,
    pub file_system: String,
    pub kind: String,
    pub total_bytes: u64,
    pub free_bytes: u64,
    pub used_bytes: u64,
    pub is_removable: bool,
    pub is_system: bool,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct AppInfo {
    pub name: String,
    pub version: String,
    pub platform: String,
    pub data_dir: String,
    pub database_path: String,
    pub access_time_reliable: bool,
    pub access_time_note: String,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "lowercase")]
pub enum ScanStatus {
    Running,
    Completed,
    Cancelled,
    Failed,
}

impl ScanStatus {
    pub fn as_str(&self) -> &'static str {
        match self {
            ScanStatus::Running => "running",
            ScanStatus::Completed => "completed",
            ScanStatus::Cancelled => "cancelled",
            ScanStatus::Failed => "failed",
        }
    }
    pub fn from_str(s: &str) -> Self {
        match s {
            "completed" => ScanStatus::Completed,
            "cancelled" => ScanStatus::Cancelled,
            "failed" => ScanStatus::Failed,
            _ => ScanStatus::Running,
        }
    }
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ScanRequest {
    pub root_path: String,
    pub label: Option<String>,
    pub max_files: Option<u64>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ScanRecord {
    pub id: String,
    pub root_path: String,
    pub label: String,
    pub started_at: String,
    pub finished_at: Option<String>,
    pub status: ScanStatus,
    pub files_scanned: u64,
    pub dirs_scanned: u64,
    pub total_bytes: u64,
    pub duplicates_done: bool,
    pub error: Option<String>,
    pub access_time_reliable: bool,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ScanProgress {
    pub scan_id: String,
    pub phase: String,
    pub files_scanned: u64,
    pub dirs_scanned: u64,
    pub bytes_scanned: u64,
    pub current_path: String,
    pub message: String,
    pub percent: Option<f64>,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "lowercase")]
pub enum FileCategory {
    Images,
    Videos,
    Audio,
    Documents,
    Archives,
    Installers,
    Code,
    Data,
    Other,
}

impl FileCategory {
    pub fn as_str(&self) -> &'static str {
        match self {
            FileCategory::Images => "Images",
            FileCategory::Videos => "Videos",
            FileCategory::Audio => "Audio",
            FileCategory::Documents => "Documents",
            FileCategory::Archives => "Archives",
            FileCategory::Installers => "Installers",
            FileCategory::Code => "Code",
            FileCategory::Data => "Data",
            FileCategory::Other => "Other",
        }
    }
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct FileRow {
    pub id: i64,
    pub path: String,
    pub name: String,
    pub ext: String,
    pub category: String,
    pub size_bytes: u64,
    pub modified_at: i64,
    pub accessed_at: i64,
    pub is_temp: bool,
    pub is_cache: bool,
}

#[derive(Debug, Clone, Serialize, Deserialize, Default)]
#[serde(rename_all = "camelCase")]
pub struct FileQuery {
    pub scan_id: String,
    pub search: Option<String>,
    pub categories: Option<Vec<String>>,
    pub min_size_bytes: Option<u64>,
    pub max_size_bytes: Option<u64>,
    pub modified_before_days: Option<u64>,
    pub accessed_before_days: Option<u64>,
    pub temp_only: Option<bool>,
    pub sort: Option<String>,
    pub descending: Option<bool>,
    pub limit: Option<u32>,
    pub offset: Option<u32>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct FilePage {
    pub total: u64,
    pub total_bytes: u64,
    pub items: Vec<FileRow>,
    pub access_time_reliable: bool,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct DuplicateGroup {
    pub id: String,
    pub hash: String,
    pub size_bytes: u64,
    pub wasted_bytes: u64,
    pub keep_suggestion: String,
    pub members: Vec<FileRow>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct DuplicateSummary {
    pub scan_id: String,
    pub done: bool,
    pub group_count: usize,
    pub wasted_bytes: u64,
    pub groups: Vec<DuplicateGroup>,
    pub access_time_reliable: bool,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct TempBucket {
    pub key: String,
    pub label: String,
    pub description: String,
    pub count: u64,
    pub size_bytes: u64,
    pub items: Vec<FileRow>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct TempReport {
    pub scan_id: String,
    pub root_path: String,
    pub total_count: u64,
    pub total_bytes: u64,
    pub buckets: Vec<TempBucket>,
    pub access_time_reliable: bool,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct TreemapNode {
    pub name: String,
    pub path: String,
    pub size_bytes: u64,
    pub file_count: u64,
    pub is_dir: bool,
    pub category: Option<String>,
    pub children: Vec<TreemapNode>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct CleanupItem {
    pub path: String,
    pub name: String,
    pub size_bytes: u64,
    pub category: String,
    pub is_dir: bool,
    pub exists: bool,
    pub status: String,
    pub reason: String,
    pub is_temp: bool,
    pub is_cache: bool,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct CleanupPreview {
    pub items: Vec<CleanupItem>,
    pub allowed_count: usize,
    pub allowed_bytes: u64,
    pub blocked_count: usize,
    pub blocked_bytes: u64,
    pub total_count: usize,
    pub total_bytes: u64,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct CleanupRequest {
    pub scan_id: Option<String>,
    pub paths: Vec<String>,
    pub confirmation: bool,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct CleanupOutcome {
    pub path: String,
    pub name: String,
    pub size_bytes: u64,
    pub success: bool,
    pub message: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct CleanupResult {
    pub removed: Vec<CleanupOutcome>,
    pub failed: Vec<CleanupOutcome>,
    pub freed_bytes: u64,
    pub total_requested: usize,
    pub history_id: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct CleanupRecord {
    pub id: String,
    pub created_at: String,
    pub scan_id: Option<String>,
    pub item_count: usize,
    pub freed_bytes: u64,
    pub status: String,
    pub items: Vec<CleanupOutcome>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct AiSettings {
    pub enabled: bool,
    pub provider: String,
    pub model: String,
    /// Optional OpenAI-compatible base URL (for example `https://host/v1`).
    /// Empty means the official OpenAI endpoint.
    #[serde(default)]
    pub base_url: String,
    pub ollama_endpoint: String,
    pub include_large_file_names: bool,
    pub save_history: bool,
}

impl Default for AiSettings {
    fn default() -> Self {
        Self {
            enabled: false,
            provider: "openai".into(),
            model: "gpt-4o-mini".into(),
            base_url: String::new(),
            ollama_endpoint: "http://127.0.0.1:11434".into(),
            include_large_file_names: false,
            save_history: true,
        }
    }
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct Settings {
    pub theme: String,
    pub large_file_threshold_mb: u64,
    pub unused_days: u64,
    pub duplicate_min_size_kb: u64,
    pub skip_system_dirs: bool,
    pub max_files_per_scan: u64,
    pub ai: AiSettings,
}

impl Default for Settings {
    fn default() -> Self {
        Self {
            theme: "dark".into(),
            large_file_threshold_mb: 100,
            unused_days: 180,
            duplicate_min_size_kb: 4,
            skip_system_dirs: true,
            max_files_per_scan: 750_000,
            ai: AiSettings::default(),
        }
    }
}

impl Settings {
    /// Clamp every value into a safe range and keep only known providers/themes.
    pub fn sanitized(mut self) -> Self {
        if !matches!(self.theme.as_str(), "dark" | "light" | "system") {
            self.theme = "dark".into();
        }
        self.large_file_threshold_mb = self.large_file_threshold_mb.clamp(1, 100_000);
        self.unused_days = self.unused_days.clamp(1, 3650);
        self.duplicate_min_size_kb = self.duplicate_min_size_kb.clamp(1, 1024 * 1024);
        self.max_files_per_scan = self.max_files_per_scan.clamp(1_000, 5_000_000);
        let provider = self.ai.provider.trim().to_lowercase();
        let provider = match provider.as_str() {
            "openai" | "gemini" | "ollama" => provider,
            _ => "openai".to_string(),
        };
        if self.ai.model.trim().is_empty() || self.ai.model.len() > 120 {
            self.ai.model = default_model_for(&provider).to_string();
        }
        self.ai.provider = provider;
        // OpenAI-compatible base URL: empty (official OpenAI), https, or a local address.
        let base = self.ai.base_url.trim().trim_end_matches('/').to_string();
        let base_ok = base.is_empty()
            || base.starts_with("https://")
            || base.starts_with("http://127.0.0.1")
            || base.starts_with("http://localhost")
            || base.starts_with("http://[::1]");
        self.ai.base_url = if base_ok && base.len() <= 300 { base } else { String::new() };
        let endpoint = self.ai.ollama_endpoint.trim().trim_end_matches('/').to_string();
        self.ai.ollama_endpoint = if endpoint.starts_with("http://127.0.0.1")
            || endpoint.starts_with("http://localhost")
            || endpoint.starts_with("[::1]")
        {
            endpoint
        } else {
            "http://127.0.0.1:11434".to_string()
        };
        self
    }
}

pub fn default_model_for(provider: &str) -> &'static str {
    match provider {
        "gemini" => "gemini-2.0-flash",
        "ollama" => "llama3.2",
        _ => "gpt-4o-mini",
    }
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct AiShareOptions {
    pub scan_id: String,
    pub include_drives: bool,
    pub include_categories: bool,
    pub include_large_files: bool,
    pub include_duplicates: bool,
    pub include_temp: bool,
    pub include_folder_summary: bool,
    pub question: Option<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct AiPayloadPreview {
    pub payload_json: String,
    pub summary_text: String,
    pub redactions: Vec<String>,
    pub bytes: usize,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct AiAnalysis {
    pub id: String,
    pub created_at: String,
    pub provider: String,
    pub model: String,
    pub question: String,
    pub response: String,
    pub payload_bytes: usize,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ConnectionStatus {
    pub ok: bool,
    pub message: String,
    pub latency_ms: Option<u64>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct CategoryStat {
    pub category: String,
    pub count: u64,
    pub size_bytes: u64,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct FolderStat {
    pub name: String,
    pub size_bytes: u64,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct DashboardStats {
    pub scan: ScanRecord,
    pub category_counts: Vec<CategoryStat>,
    pub duplicate_group_count: u64,
    pub duplicate_wasted_bytes: u64,
    pub temp_count: u64,
    pub temp_bytes: u64,
    pub large_count: u64,
    pub large_bytes: u64,
    pub unused_count: u64,
    pub unused_bytes: u64,
    pub top_folders: Vec<FolderStat>,
}
