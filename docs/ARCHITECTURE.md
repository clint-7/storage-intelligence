# Architecture

## Overview

```
┌──────────────────────── React frontend (WebView2) ────────────────────────┐
│ 10 pages · typed api.ts · scan-progress events · active scan selection     │
└───────────────────────────────┬───────────────────────────────────────────┘
                                │ Tauri invoke (fixed command list)
┌───────────────────────────────▼───────────────────────────────────────────┐
│                         Rust backend (src-tauri)                           │
│ lib.rs commands → state.rs (AppState)                                      │
│   scanner/   walk folder, metadata, folder totals, progress events         │
│   analyzer/  duplicates (size → 64 KiB → SHA-256), treemap, dashboard      │
│   cleanup/   evaluate(path) → preview/execute → Recycle Bin → history      │
│   database.rs  SQLite-compatible engine (Turso, pure Rust)                 │
│   ai/        redacted payload → consent → provider call → history          │
│   windows/   drives, last-access registry check, Explorer reveal           │
└───────────────────────────────┬───────────────────────────────────────────┘
                                │
              Local database (app data folder) · Recycle Bin · optional AI API
```

## Scan lifecycle

1. `start_scan` validates the root path, loads settings, writes a `scans` row with status `running`, and starts one worker thread. Only one scan can run at a time.
2. The scanner walks with `walkdir` and `follow_links(false)`. It skips `$Recycle.Bin`, `System Volume Information`, and (when enabled) `WinSxS`, `Installer`, `DriverStore`, `Servicing`. Symlinks and junctions are skipped.
3. Every file gets extension, category, size, modified time, last-access time and a temp/cache classification from the explicit allowlist in `util.rs`.
4. Files are inserted in chunks of 2048 inside one transaction. Folder totals are accumulated in memory and saved at the end.
5. `saving` phase writes folder totals. Then the duplicate phase runs unless the scan hit the file limit:
   - group by size (≥ duplicate minimum size),
   - partial SHA-256 of the first 64 KiB in parallel with Rayon, keep groups of two or more,
   - full SHA-256 in parallel, keep groups of two or more,
   - store groups and members; the keep suggestion prefers files outside temp/cache and the shortest path.
6. `finalize_scan` stores status, counters and `duplicates_done`. Progress events (`preparing`, `walking`, `saving`, `duplicates`, `hashing`, `done`, `cancelled`, `error`) are emitted as Tauri events.

Cancelling sets an atomic flag. The scanner stops at the next entry and saves what it collected with status `cancelled`.

## Database schema

| Table | Purpose |
| --- | --- |
| `scans` | one row per scan: root, label, times, status, counters, duplicates flag |
| `files` | one row per file: path, name, ext, category, size, modified, accessed, temp/cache flags, bucket |
| `dir_totals` | folder path → total bytes and file count (used by treemap and dashboard) |
| `dup_groups`, `dup_members` | duplicate groups and their file members |
| `cleanup_history` | one row per confirmed cleanup with JSON outcomes |
| `settings` | one JSON row with sanitized settings |
| `ai_analyses` | saved AI answers (optional) |

The engine is Turso (`turso` crate), a pure-Rust SQLite-compatible database. It creates a standard SQLite file and needs no C compiler. Calls run on one shared Tokio runtime and one connection behind a Tokio mutex, so writes are serialized.

## Unused-file logic

Windows can be configured not to update last-access times (`NtfsDisableLastAccessUpdate`), which is the default on modern Windows. `windows::access_time_status()` reads that registry value:

- value `0` or `2` → last-access tracking is on → queries filter and sort by `accessed_at`.
- value `1` or `3`, or the value cannot be read → **"Access information unavailable"** → queries filter and sort by `modified_at`, and the UI labels the list as an estimate by last-modified date.

The flag is stored per scan so old scans keep their honest label.

## Treemap

Folder totals are saved per directory during the scan. `build_treemap` loads them for the scan, rebuilds the folder tree, prunes folders below the size filter and returns a nested node tree. The frontend draws a squarified treemap: area = total size of files in that folder and below. Clicking a folder drills into its children.

## Cleanup safety

`cleanup::evaluate` is the single decision point. Both preview and execute call it; execute calls it again right before each `trash::delete`. The rules live in `util::protected_reason`, `util::temp_bucket` and `cleanup/mod.rs`. See `SECURITY.md`.

## AI flow

1. The user enables AI in Settings and picks a provider.
2. `build_ai_payload` builds JSON from aggregates only. Folder names are converted to relative names; user profile paths are never included. Large file names are excluded unless explicitly enabled.
3. The page shows the payload, the list of redactions and its size. The user ticks consent.
4. `ai_analyze` checks `enabled`, `consent`, valid JSON and payload size, then calls the provider with a short system prompt.
5. The answer is returned as text and optionally saved to `ai_analyses`.

## Errors

Commands return `Result<T, String>`. The frontend shows the message in an error banner with a retry action where it makes sense. Walk errors for single entries are skipped; a missing root or database error fails the scan with a clear message.
