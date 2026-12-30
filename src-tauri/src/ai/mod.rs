//! Optional AI advisor. The app builds a redacted metadata summary, the user reviews
//! and approves it, and only then is it sent to the chosen provider. No file contents
//! and no full personal paths are included. The AI never deletes or changes files.

use crate::database::Database;
use crate::model::*;
use crate::util;
use serde_json::{json, Value};
use std::collections::BTreeMap;
use std::path::Path;
use std::time::{Duration, Instant};

pub const PROVIDERS: [&str; 3] = ["openai", "gemini", "ollama"];
const KEYRING_SERVICE: &str = "storage-intelligence";

// ----------------------------------------------------------------- credentials

pub fn save_key(provider: &str, key: &str) -> Result<(), String> {
    let provider = normalize_provider(provider)?;
    if key.trim().is_empty() {
        return Err("The API key is empty.".into());
    }
    let entry = keyring::Entry::new(KEYRING_SERVICE, &provider).map_err(|e| format!("Credential store error: {}", e))?;
    entry
        .set_password(key.trim())
        .map_err(|e| format!("Could not save the key in Windows Credential Manager: {}", e))
}

pub fn get_key(provider: &str) -> Result<Option<String>, String> {
    let provider = normalize_provider(provider)?;
    let entry = keyring::Entry::new(KEYRING_SERVICE, &provider).map_err(|e| format!("Credential store error: {}", e))?;
    match entry.get_password() {
        Ok(k) => Ok(Some(k)),
        Err(keyring::Error::NoEntry) => Ok(None),
        Err(e) => Err(format!("Could not read the key from Windows Credential Manager: {}", e)),
    }
}

pub fn delete_key(provider: &str) -> Result<bool, String> {
    let provider = normalize_provider(provider)?;
    let entry = keyring::Entry::new(KEYRING_SERVICE, &provider).map_err(|e| format!("Credential store error: {}", e))?;
    match entry.delete_credential() {
        Ok(()) => Ok(true),
        Err(keyring::Error::NoEntry) => Ok(false),
        Err(e) => Err(format!("Could not delete the saved key: {}", e)),
    }
}

pub fn key_status() -> BTreeMap<String, bool> {
    let mut map = BTreeMap::new();
    for p in PROVIDERS {
        map.insert(p.to_string(), get_key(p).ok().flatten().map(|k| !k.is_empty()).unwrap_or(false));
    }
    map
}

fn normalize_provider(provider: &str) -> Result<String, String> {
    let p = provider.trim().to_ascii_lowercase();
    if PROVIDERS.contains(&p.as_str()) {
        Ok(p)
    } else {
        Err(format!("Unknown AI provider: {}", provider))
    }
}

pub fn is_local(provider: &str) -> bool {
    provider.eq_ignore_ascii_case("ollama")
}

// ----------------------------------------------------------------- payload build

fn redacted_folder_name(path: &str, root: &str) -> String {
    let norm = util::norm_case(path);
    let root_norm = util::norm_case(root);
    let rel = norm.strip_prefix(&root_norm).unwrap_or(&norm).trim_start_matches('/');
    if rel.is_empty() {
        // Name of the scan root only, never its full path.
        return Path::new(path)
            .file_name()
            .map(|s| s.to_string_lossy().to_string())
            .unwrap_or_else(|| "scan root".into());
    }
    rel.split('/').take(2).collect::<Vec<_>>().join("/")
}

/// Build the redacted JSON payload for a scan. Only aggregates and folder names are
/// included. Full paths, user names and file contents are never included.
pub fn build_payload(
    db: &Database,
    settings: &Settings,
    options: &AiShareOptions,
) -> Result<AiPayloadPreview, String> {
    let scan = db
        .get_scan(&options.scan_id)?
        .ok_or_else(|| "The scan was not found.".to_string())?;
    let stats = crate::analyzer::dashboard_stats(db, &scan, settings)?;
    let mut redactions: Vec<String> = Vec::new();
    let mut payload = serde_json::Map::new();
    let mut summary_sections: Vec<String> = Vec::new();

    payload.insert(
        "scan".into(),
        json!({
            "status": scan.status.as_str(),
            "filesScanned": scan.files_scanned,
            "foldersScanned": scan.dirs_scanned,
            "totalSizeBytes": scan.total_bytes,
            "duplicateAnalysisDone": scan.duplicates_done,
        }),
    );
    summary_sections.push("Scan totals (file count, folder count, total size)".into());

    if options.include_drives {
        let drives: Vec<Value> = crate::windows::list_drives()
            .into_iter()
            .map(|d| {
                json!({
                    "type": if d.is_removable { "removable" } else { "fixed" },
                    "fileSystem": d.file_system,
                    "totalBytes": d.total_bytes,
                    "freeBytes": d.free_bytes,
                })
            })
            .collect();
        payload.insert("drives".into(), json!(drives));
        redactions.push("Drive letters and volume names removed".into());
        summary_sections.push("Drive capacity summary (no drive letters or volume names)".into());
    }

    if options.include_categories {
        let cats: Vec<Value> = stats
            .category_counts
            .iter()
            .map(|c| json!({"category": c.category, "files": c.count, "sizeBytes": c.size_bytes}))
            .collect();
        payload.insert("categories".into(), json!(cats));
        summary_sections.push("File categories by count and size".into());
    }

    if options.include_large_files {
        let min = settings.large_file_threshold_mb.saturating_mul(1024 * 1024);
        let page = db.query_files(
            &FileQuery {
                scan_id: options.scan_id.clone(),
                min_size_bytes: Some(min),
                sort: Some("size".into()),
                descending: Some(true),
                limit: Some(12),
                offset: Some(0),
                ..Default::default()
            },
            scan.access_time_reliable,
        )?;
        let items: Vec<Value> = page
            .items
            .iter()
            .map(|f| {
                if settings.ai.include_large_file_names {
                    json!({
                        "fileName": f.name,
                        "sizeBytes": f.size_bytes,
                        "category": f.category,
                        "folder": redacted_folder_name(Path::new(&f.path).parent().map(|p| p.to_string_lossy().to_string()).unwrap_or_default().as_str(), &scan.root_path),
                    })
                } else {
                    json!({"sizeBytes": f.size_bytes, "category": f.category})
                }
            })
            .collect();
        payload.insert(
            "largestFiles".into(),
            json!({"thresholdMb": settings.large_file_threshold_mb, "count": page.total, "totalBytes": page.total_bytes, "top": items}),
        );
        if settings.ai.include_large_file_names {
            redactions.push("Full paths replaced by relative folder names".into());
            summary_sections.push("Largest files (name, size, relative folder)".into());
        } else {
            redactions.push("Large file names and paths removed (size and category only)".into());
            summary_sections.push("Largest files (size and category only)".into());
        }
    }

    if options.include_duplicates {
        let dup = db.get_duplicates(&options.scan_id, scan.access_time_reliable)?;
        let top: Vec<Value> = dup
            .groups
            .iter()
            .take(8)
            .map(|g| {
                json!({
                    "copies": g.members.len(),
                    "sizeBytes": g.size_bytes,
                    "wastedBytes": g.wasted_bytes,
                    "extensions": g.members.iter().map(|m| m.ext.clone()).collect::<Vec<_>>(),
                })
            })
            .collect();
        payload.insert(
            "duplicates".into(),
            json!({"groups": dup.group_count, "wastedBytes": dup.wasted_bytes, "topGroups": top}),
        );
        redactions.push("Duplicate file names and paths removed".into());
        summary_sections.push("Duplicate summary (group count, wasted space, top groups by size)".into());
    }

    if options.include_temp {
        payload.insert(
            "temporaryData".into(),
            json!({"files": stats.temp_count, "sizeBytes": stats.temp_bytes}),
        );
        summary_sections.push("Temporary and cache data totals".into());
    }

    if options.include_folder_summary {
        let folders: Vec<Value> = stats
            .top_folders
            .iter()
            .map(|f| json!({"folder": f.name, "sizeBytes": f.size_bytes}))
            .collect();
        payload.insert("largestFolders".into(), json!(folders));
        redactions.push("Only top-level folder names are included; user profile paths are hidden".into());
        summary_sections.push("Largest top-level folders (folder name and size)".into());
    }

    redactions.push("No file contents are ever included".into());
    redactions.push("No user name, computer name or full path is included".into());

    let payload_json = serde_json::to_string_pretty(&payload).map_err(|e| e.to_string())?;
    let bytes = payload_json.len();
    let summary_text = if summary_sections.is_empty() {
        "Only the scan totals are included.".to_string()
    } else {
        format!("This summary includes: {}.", summary_sections.join("; "))
    };

    Ok(AiPayloadPreview {
        payload_json,
        summary_text,
        redactions,
        bytes,
    })
}

// ----------------------------------------------------------------- providers

fn system_prompt() -> &'static str {
    "You are a disk-space advisor inside a Windows cleanup app. You receive a redacted metadata summary (no file contents, no full paths). Give short, practical, prioritized advice: what is safe to review first, what to keep, and how to verify before cleaning. Never claim you deleted anything. Never ask for personal data. Use plain text with short sections and bullets."
}

fn build_user_message(payload_json: &str, question: Option<&str>) -> String {
    let q = question.map(|s| s.trim()).filter(|s| !s.is_empty());
    match q {
        Some(q) => format!("Scan summary (JSON):\n{}\n\nMy question: {}", payload_json, q),
        None => format!(
            "Scan summary (JSON):\n{}\n\nWhat should I review first to free space safely?",
            payload_json
        ),
    }
}

fn client() -> Result<reqwest::Client, String> {
    reqwest::Client::builder()
        .timeout(Duration::from_secs(90))
        .connect_timeout(Duration::from_secs(10))
        .build()
        .map_err(|e| format!("Could not create the network client: {}", e))
}

/// Chat completions URL for the OpenAI provider. An empty `base_url` uses OpenAI;
/// any other value is treated as an OpenAI-compatible endpoint (for example
/// `https://host/v1` or `https://host/v1/chat/completions`).
fn openai_chat_url(base_url: &str) -> String {
    let base = base_url.trim().trim_end_matches('/');
    if base.is_empty() {
        return "https://api.openai.com/v1/chat/completions".to_string();
    }
    if base.ends_with("/chat/completions") {
        base.to_string()
    } else {
        format!("{}/chat/completions", base)
    }
}

async fn call_openai(base_url: &str, model: &str, key: &str, user: &str, max_tokens: u32) -> Result<String, String> {
    let url = openai_chat_url(base_url);
    let label = if base_url.trim().is_empty() { "OpenAI" } else { "The AI service" };
    let resp = client()?
        .post(&url)
        .bearer_auth(key)
        .json(&json!({
            "model": model,
            "messages": [
                {"role": "system", "content": system_prompt()},
                {"role": "user", "content": user}
            ],
            "temperature": 0.2,
            "max_tokens": max_tokens
        }))
        .send()
        .await
        .map_err(|e| format!("{} request failed: {}", label, e))?;
    let status = resp.status();
    let body: Value = resp.json().await.map_err(|e| format!("{} returned an invalid response: {}", label, e))?;
    if !status.is_success() {
        let msg = body
            .get("error")
            .and_then(|e| e.get("message"))
            .and_then(|m| m.as_str())
            .unwrap_or("unknown error");
        return Err(format!("{} error ({}): {}", label, status.as_u16(), msg));
    }
    body.pointer("/choices/0/message/content")
        .and_then(|c| c.as_str())
        .map(|s| s.trim().to_string())
        .filter(|s| !s.is_empty())
        .ok_or_else(|| format!("{} returned an empty answer.", label))
}

async fn call_gemini(model: &str, key: &str, user: &str, max_tokens: u32) -> Result<String, String> {
    let url = format!(
        "https://generativelanguage.googleapis.com/v1beta/models/{}:generateContent",
        model
    );
    let resp = client()?
        .post(&url)
        .header("x-goog-api-key", key)
        .json(&json!({
            "systemInstruction": {"parts": [{"text": system_prompt()}]},
            "contents": [{"role": "user", "parts": [{"text": user}]}],
            "generationConfig": {"temperature": 0.2, "maxOutputTokens": max_tokens}
        }))
        .send()
        .await
        .map_err(|e| format!("Gemini request failed: {}", e))?;
    let status = resp.status();
    let body: Value = resp.json().await.map_err(|e| format!("Gemini returned an invalid response: {}", e))?;
    if !status.is_success() {
        let msg = body
            .pointer("/error/message")
            .and_then(|m| m.as_str())
            .unwrap_or("unknown error");
        return Err(format!("Gemini error ({}): {}", status.as_u16(), msg));
    }
    let text = body
        .pointer("/candidates/0/content/parts")
        .and_then(|p| p.as_array())
        .map(|parts| {
            parts
                .iter()
                .filter_map(|p| p.get("text").and_then(|t| t.as_str()))
                .collect::<Vec<_>>()
                .join("")
        })
        .unwrap_or_default();
    let text = text.trim().to_string();
    if text.is_empty() {
        Err("Gemini returned an empty answer. The prompt may have been blocked.".into())
    } else {
        Ok(text)
    }
}

async fn call_ollama(endpoint: &str, model: &str, user: &str) -> Result<String, String> {
    let url = format!("{}/api/chat", endpoint.trim_end_matches('/'));
    let resp = client()?
        .post(&url)
        .json(&json!({
            "model": model,
            "messages": [
                {"role": "system", "content": system_prompt()},
                {"role": "user", "content": user}
            ],
            "stream": false,
            "options": {"temperature": 0.2}
        }))
        .send()
        .await
        .map_err(|e| format!("Ollama request failed. Is Ollama running? {}", e))?;
    let status = resp.status();
    let body: Value = resp.json().await.map_err(|e| format!("Ollama returned an invalid response: {}", e))?;
    if !status.is_success() {
        let msg = body.get("error").and_then(|m| m.as_str()).unwrap_or("unknown error");
        return Err(format!("Ollama error ({}): {}", status.as_u16(), msg));
    }
    body.pointer("/message/content")
        .and_then(|c| c.as_str())
        .map(|s| s.trim().to_string())
        .filter(|s| !s.is_empty())
        .ok_or_else(|| "Ollama returned an empty answer.".into())
}

/// Send an approved payload to the configured provider. `consent` must be true.
pub async fn analyze(
    settings: &AiSettings,
    key: Option<&str>,
    payload_json: &str,
    question: Option<&str>,
    consent: bool,
) -> Result<String, String> {
    if !settings.enabled {
        return Err("AI is turned off. Enable it in Settings first.".into());
    }
    if !consent {
        return Err("Sharing needs your explicit consent. Review the payload and confirm first.".into());
    }
    if payload_json.len() > 200_000 {
        return Err("The payload is too large to send.".into());
    }
    // Make sure the payload is valid JSON so no unexpected text can slip in.
    let _: Value = serde_json::from_str(payload_json).map_err(|_| "The shared payload is not valid JSON.".to_string())?;
    let provider = normalize_provider(&settings.provider)?;
    let model = if settings.model.trim().is_empty() {
        default_model_for(&provider).to_string()
    } else {
        settings.model.trim().to_string()
    };
    let user = build_user_message(payload_json, question);
    match provider.as_str() {
        "openai" => {
            let k = key.ok_or_else(|| "No OpenAI API key is saved. Add one in Settings.".to_string())?;
            call_openai(&settings.base_url, &model, k, &user, 900).await
        }
        "gemini" => {
            let k = key.ok_or_else(|| "No Gemini API key is saved. Add one in Settings.".to_string())?;
            call_gemini(&model, k, &user, 900).await
        }
        _ => call_ollama(&settings.ollama_endpoint, &model, &user).await,
    }
}

/// Small live check of the configured provider.
pub async fn test_connection(settings: &AiSettings, key: Option<&str>) -> ConnectionStatus {
    let started = Instant::now();
    let provider = match normalize_provider(&settings.provider) {
        Ok(p) => p,
        Err(e) => {
            return ConnectionStatus {
                ok: false,
                message: e,
                latency_ms: None,
            }
        }
    };
    let model = if settings.model.trim().is_empty() {
        default_model_for(&provider).to_string()
    } else {
        settings.model.trim().to_string()
    };
    let result: Result<String, String> = match provider.as_str() {
        "openai" => match key {
            Some(k) => {
                call_openai(&settings.base_url, &model, k, "Reply with the single word: ok", 5).await
            }
            None => Err("No OpenAI API key is saved.".into()),
        },
        "gemini" => match key {
            Some(k) => call_gemini(&model, k, "Reply with the single word: ok", 5).await,
            None => Err("No Gemini API key is saved.".into()),
        },
        _ => {
            let url = format!("{}/api/tags", settings.ollama_endpoint.trim_end_matches('/'));
            match client() {
                Ok(c) => match c.get(&url).send().await {
                    Ok(r) if r.status().is_success() => Ok("Ollama is running.".into()),
                    Ok(r) => Err(format!("Ollama answered with status {}.", r.status().as_u16())),
                    Err(e) => Err(format!("Could not reach Ollama at {}. {}", settings.ollama_endpoint, e)),
                },
                Err(e) => Err(e),
            }
        }
    };
    let latency_ms = Some(started.elapsed().as_millis() as u64);
    match result {
        Ok(msg) => ConnectionStatus {
            ok: true,
            message: format!("Connection works. {}", msg.chars().take(80).collect::<String>()),
            latency_ms,
        },
        Err(e) => ConnectionStatus {
            ok: false,
            message: e,
            latency_ms,
        },
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn openai_url_uses_base_url_when_set() {
        assert_eq!(openai_chat_url(""), "https://api.openai.com/v1/chat/completions");
        assert_eq!(
            openai_chat_url("https://hub.example.com/v1/"),
            "https://hub.example.com/v1/chat/completions"
        );
        assert_eq!(
            openai_chat_url("https://hub.example.com/v1/chat/completions"),
            "https://hub.example.com/v1/chat/completions"
        );
    }

    #[test]
    fn provider_validation() {
        assert!(normalize_provider("OpenAI").is_ok());
        assert!(normalize_provider("gemini").is_ok());
        assert!(normalize_provider("ollama").is_ok());
        assert!(normalize_provider("unknown").is_err());
        assert!(is_local("ollama"));
        assert!(!is_local("openai"));
    }

    #[test]
    fn redacted_folder_removes_user_path() {
        let folder = redacted_folder_name(
            "C:\\Users\\alice\\Documents\\Projects\\app\\build",
            "C:\\Users\\alice",
        );
        assert_eq!(folder, "documents\\projects".replace('\\', "/"));
        assert!(!folder.to_lowercase().contains("c:"));
        assert!(!folder.to_lowercase().contains("alice"));
    }
}
