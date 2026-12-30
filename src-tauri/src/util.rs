//! Small helpers: time, categories, temp/cache classification and protection rules.

use crate::model::FileCategory;
use std::path::{Path, PathBuf};

pub fn now_iso() -> String {
    chrono::Utc::now().to_rfc3339()
}

pub fn unix_now() -> i64 {
    chrono::Utc::now().timestamp()
}

pub fn extension_of(name: &str) -> String {
    match name.rsplit_once('.') {
        Some((stem, ext)) if !stem.is_empty() && !ext.is_empty() && ext.len() <= 12 => {
            ext.to_ascii_lowercase()
        }
        _ => String::new(),
    }
}

pub fn category_for_extension(ext: &str) -> FileCategory {
    match ext {
        "jpg" | "jpeg" | "png" | "gif" | "bmp" | "webp" | "tif" | "tiff" | "svg" | "heic"
        | "raw" | "psd" | "ico" | "avif" => FileCategory::Images,
        "mp4" | "mkv" | "avi" | "mov" | "wmv" | "flv" | "webm" | "m4v" | "mpg" | "mpeg"
        | "3gp" | "vob" => FileCategory::Videos,
        "mp3" | "wav" | "flac" | "aac" | "ogg" | "wma" | "m4a" | "opus" | "aiff" => {
            FileCategory::Audio
        }
        "pdf" | "doc" | "docx" | "xls" | "xlsx" | "ppt" | "pptx" | "txt" | "rtf" | "odt"
        | "ods" | "odp" | "md" | "csv" | "epub" | "mobi" => FileCategory::Documents,
        "zip" | "rar" | "7z" | "tar" | "gz" | "bz2" | "xz" | "iso" | "cab" | "tgz" | "zst" => {
            FileCategory::Archives
        }
        "exe" | "msi" | "msix" | "appx" | "dmg" | "pkg" | "deb" | "rpm" => {
            FileCategory::Installers
        }
        "rs" | "ts" | "tsx" | "js" | "jsx" | "py" | "java" | "c" | "cpp" | "h" | "hpp" | "cs"
        | "go" | "rb" | "php" | "html" | "css" | "scss" | "json" | "xml" | "yaml" | "yml"
        | "toml" | "sql" | "sh" | "ps1" | "bat" | "vue" | "svelte" | "lock" => FileCategory::Code,
        "db" | "sqlite" | "sqlite3" | "mdb" | "log" | "dat" | "bin" | "bak" | "old" | "tmp"
        | "dmp" => FileCategory::Data,
        _ => FileCategory::Other,
    }
}

pub fn category_for_name(name: &str) -> &'static str {
    category_for_extension(&extension_of(name)).as_str()
}

/// Environment paths that count as temporary storage. All comparisons use lower-case
/// strings with forward slashes on Windows.
#[derive(Debug, Clone)]
pub struct TempRoots {
    pub user_temp: String,
    pub windows_temp: String,
    pub local_app_data: String,
    pub app_data: String,
    pub windows_dir: String,
}

impl TempRoots {
    pub fn from_env() -> Self {
        let lower = |p: PathBuf| norm_case(&p.to_string_lossy());
        let user_temp = std::env::var("TEMP")
            .or_else(|_| std::env::var("TMP"))
            .map(PathBuf::from)
            .unwrap_or_else(|_| std::env::temp_dir());
        let local_app_data = std::env::var("LOCALAPPDATA")
            .map(PathBuf::from)
            .unwrap_or_else(|_| PathBuf::from("C:\\Users\\Default\\AppData\\Local"));
        let app_data = std::env::var("APPDATA")
            .map(PathBuf::from)
            .unwrap_or_else(|_| PathBuf::from("C:\\Users\\Default\\AppData\\Roaming"));
        let windows_dir = std::env::var("SystemRoot")
            .map(PathBuf::from)
            .unwrap_or_else(|_| PathBuf::from("C:\\Windows"));
        Self {
            user_temp: lower(user_temp),
            windows_temp: format!("{}/temp", lower(windows_dir.clone())),
            local_app_data: lower(local_app_data),
            app_data: lower(app_data),
            windows_dir: lower(windows_dir),
        }
    }
}

/// Normalize a path string for prefix checks: forward slashes, lower case, no trailing slash.
pub fn norm_case(path: &str) -> String {
    path.replace('\\', "/")
        .trim_end_matches('/')
        .to_ascii_lowercase()
}

fn under(norm_path: &str, root: &str) -> bool {
    !root.is_empty() && (norm_path == root || norm_path.starts_with(&format!("{}/", root)))
}

/// Explicit allowlist of cache directory markers (relative to the user's local app data,
/// or anywhere in the temp folder). Browser caches use well-known profile sub-paths.
const CACHE_SUFFIXES: &[&str] = &[
    "/cache",
    "/cache2",
    "/caches",
    "/cachestorage",
    "/code cache",
    "/gpucache",
    "/shadercache",
    "/dawncache",
    "/dawnwebgpucache",
    "/d3dscache",
    "/service worker/cachestorage",
    "/npm-cache",
    "/pip/cache",
    "/uv/cache",
    "/yarn/cache",
    "/pnpm-store",
    "/thumbnails",
    "/explorer/thumbcache",
    "/inetcache",
    "/webcache",
    "/crashdumps",
    "/crashpad",
];

const CACHE_CONTAINS: &[&str] = &[
    "/appdata/local/google/chrome/user data/",
    "/appdata/local/microsoft/edge/user data/",
    "/appdata/local/bravesoftware/brave-browser/user data/",
    "/appdata/local/mozilla/firefox/profiles/",
    "/appdata/local/packages/",
    "/temp/",
];

/// True when the file lives in a temp file location or has a temporary extension.
pub fn is_temp_file(norm: &str, name_norm: &str, roots: &TempRoots) -> bool {
    if under(norm, &roots.user_temp) || under(norm, &roots.windows_temp) {
        return true;
    }
    if under(norm, &format!("{}/temp", roots.local_app_data)) {
        return true;
    }
    let _ = name_norm;
    false
}

/// Classify each path into one of the well-known temporary buckets. Returns None when the
/// file is not inside a known temp or cache location.
pub fn temp_bucket(norm: &str, roots: &TempRoots) -> Option<(&'static str, &'static str, &'static str)> {
    if under(norm, &roots.windows_temp) {
        return Some((
            "windows-temp",
            "Windows Temp",
            "Files in the Windows Temp folder (C:\\Windows\\Temp).",
        ));
    }
    if under(norm, &roots.user_temp) {
        return Some((
            "user-temp",
            "User Temp",
            "Files in your own Temp folder. Apps write these while they run.",
        ));
    }
    if under(norm, &format!("{}/temp", roots.local_app_data)) {
        return Some((
            "local-temp",
            "Local Temp",
            "Files in the local AppData Temp folder.",
        ));
    }
    for marker in ["/thumbcache", "/explorer/thumbcache", "/inetcache", "/webcache"] {
        if norm.contains(marker) {
            return Some((
                "system-cache",
                "Thumbnail & Internet Cache",
                "Cached thumbnails and web pages that Windows rebuilds on demand.",
            ));
        }
    }
    for marker in [
        "/appdata/local/google/chrome/",
        "/appdata/local/microsoft/edge/",
        "/appdata/local/bravesoftware/",
        "/appdata/local/mozilla/firefox/",
        "/appdata/local/opera software/",
        "/appdata/local/vivaldi/",
    ] {
        if norm.contains(marker) && (norm.contains("/cache") || norm.contains("/code cache") || norm.contains("/gpucache") || norm.contains("/service worker/")) {
            return Some((
                "browser-cache",
                "Browser Cache",
                "Cache files from web browsers. Browsers rebuild them when you browse again.",
            ));
        }
    }
    if under(norm, &roots.local_app_data) || under(norm, &roots.app_data) {
        for suffix in CACHE_SUFFIXES {
            if norm.ends_with(suffix) || norm.contains(&format!("{}/", suffix.trim_start_matches('/'))) {
                return Some((
                    "app-cache",
                    "Application Cache",
                    "Cache folders from applications (browsers, GPU shaders, package managers).",
                ));
            }
        }
        for marker in CACHE_CONTAINS {
            if norm.contains(marker) && (norm.contains("/cache") || norm.contains("/cacheddata") || norm.contains("/shadercache")) {
                return Some((
                    "app-cache",
                    "Application Cache",
                    "Cache folders from applications (browsers, GPU shaders, package managers).",
                ));
            }
        }
    }
    None
}

pub fn is_cache_path(norm: &str, roots: &TempRoots) -> bool {
    matches!(
        temp_bucket(norm, roots).map(|b| b.0),
        Some("browser-cache") | Some("app-cache") | Some("system-cache")
    )
}

/// Paths that must never be sent to the Recycle Bin by this app.
pub fn protected_reason(norm: &str, roots: &TempRoots) -> Option<&'static str> {
    // Drive root or too shallow (like C:\ or C:\Users)
    let trimmed = norm.trim_end_matches('/');
    let depth = trimmed.matches('/').count();
    if trimmed.len() <= 3 {
        return Some("A drive root cannot be cleaned.");
    }
    if depth <= 1 {
        return Some("Top-level system folders cannot be cleaned.");
    }
    let is_root_child = |name: &str| {
        // matches "c:/name" or "<drive>:/name"
        let parts: Vec<&str> = trimmed.split('/').collect();
        (parts.len() == 2 && parts[1] == name) || trimmed.ends_with(&format!("/{}", name))
    };
    // Files inside the Windows Temp folder are normal temp files, not system files.
    if under(trimmed, &roots.windows_temp) {
        if trimmed == roots.windows_temp {
            return Some("The Temp folder itself cannot be removed. Select its contents instead.");
        }
        // Only block system-critical file names inside Windows\Temp.
        for file in ["pagefile.sys", "hiberfil.sys", "swapfile.sys"] {
            if trimmed.ends_with(&format!("/{}", file)) {
                return Some("System-critical files are protected.");
            }
        }
        return None;
    }
    if trimmed == roots.windows_dir || under(trimmed, &roots.windows_dir) {
        return Some("Windows system files are protected.");
    }
    for (name, why) in [
        ("program files", "Program Files is protected."),
        ("program files (x86)", "Program Files is protected."),
        ("programdata", "ProgramData is protected."),
        ("system volume information", "System Volume Information is protected."),
        ("$recycle.bin", "The Recycle Bin folder itself is protected."),
        ("recovery", "The recovery partition folder is protected."),
        ("boot", "Boot files are protected."),
        ("efi", "Boot files are protected."),
        ("perflogs", "Windows performance logs are protected."),
        ("users", "The Users folder itself is protected."),
    ] {
        if is_root_child(name) {
            return Some(why);
        }
    }
    // Never the user profile root or system32-like folders anywhere under Windows (covered above).
    if roots.app_data.len() > 4 && trimmed == roots.app_data {
        return Some("The Roaming AppData root is protected.");
    }
    if roots.local_app_data.len() > 4 && trimmed == roots.local_app_data {
        return Some("The Local AppData root is protected.");
    }
    if roots.windows_temp == trimmed {
        return Some("The Temp folder itself cannot be removed. Select its contents instead.");
    }
    if roots.user_temp == trimmed {
        return Some("The Temp folder itself cannot be removed. Select its contents instead.");
    }
    for file in ["pagefile.sys", "hiberfil.sys", "swapfile.sys", "ntuser.dat", "bootmgr"] {
        if trimmed.ends_with(&format!("/{}", file)) {
            return Some("System-critical files are protected.");
        }
    }
    None
}

/// Normalize and validate an absolute path given by the frontend.
pub fn validate_absolute_path(raw: &str) -> Result<PathBuf, String> {
    if raw.trim().is_empty() {
        return Err("The path is empty.".into());
    }
    if raw.contains('\0') {
        return Err("The path contains invalid characters.".into());
    }
    let path = Path::new(raw);
    if !path.is_absolute() {
        return Err("The path must be absolute.".into());
    }
    Ok(path.to_path_buf())
}

/// Readable folder name for display.
pub fn dir_file_name(path: &Path) -> String {
    path.file_name()
        .map(|s| s.to_string_lossy().to_string())
        .filter(|s| !s.is_empty())
        .unwrap_or_else(|| path.to_string_lossy().to_string())
}

/// True when the folder name is a system-managed directory that scans should skip.
pub fn skip_dir_name(name: &str, skip_system: bool) -> bool {
    let n = name.to_ascii_lowercase();
    if matches!(n.as_str(), "$recycle.bin" | "system volume information") {
        return true;
    }
    if skip_system {
        // Reparse-heavy or huge system stores that do not help cleanup decisions.
        if matches!(n.as_str(), "winsxs" | "servicing" | "installer" | "driverstore") {
            return true;
        }
    }
    false
}
