# Storage Intelligence

A local-first Windows desktop app that shows what uses space on your PC and helps you clean up safely.

Built with Tauri 2, Rust, React, TypeScript, Tailwind CSS, Recharts and Lucide. The interface is dark by default.

![Storage Intelligence — Temp & Cache page after a scan of drive C:](docs/screenshots/app-temp-cache.png)

*The Temp & Cache page after a real 750,000-file scan of drive C:.*

## Feature overview

- **Scan any drive or folder** — one pass records the size, type and dates of every file, with live progress. You can stop a scan at any time.
- **Find what uses space** — large files, files not used for a long time, duplicates (checked by content, not by name) and temp or cache files in known folders.
- **See where space goes** — a Storage Map treemap of folder sizes and a Dashboard with totals and drive usage.
- **Clean up with a safety net** — you select files, review the list and confirm. Allowed files go to the Windows Recycle Bin. System folders, folders and links are always blocked.
- **Optional AI advice** — you review a summary with personal details removed before anything goes to OpenAI, an OpenAI-compatible service, Gemini or a local Ollama model. The AI never deletes files.
- **Local and offline** — scan data stays in a local database on your PC. No account, no admin rights.

## Install on Windows

**Latest release:** [github.com/clint-7/storage-intelligence/releases/latest](https://github.com/clint-7/storage-intelligence/releases/latest)

| Installer | Download | Size |
| --- | --- | --- |
| Recommended (NSIS setup) | [Storage-Intelligence_1.0.2_x64-setup.exe](https://github.com/clint-7/storage-intelligence/releases/download/v1.0.2/Storage-Intelligence_1.0.2_x64-setup.exe) | 4.84 MiB |
| Alternative (MSI) | [Storage-Intelligence_1.0.2_x64_en-US.msi](https://github.com/clint-7/storage-intelligence/releases/download/v1.0.2/Storage-Intelligence_1.0.2_x64_en-US.msi) | 6.78 MiB |

Windows 10 or 11, x64, with WebView2 (preinstalled on current Windows). No admin rights are needed for scanning and cleanup.

SHA-256 checksums for v1.0.2:

```
1cfef79683be3f591578ef7c58249aa1ffd95cc9e368c8b24d1dbb10c5fffacb  Storage-Intelligence_1.0.2_x64-setup.exe
d4f08099cffa0b640cf9a26d5a9e112ac62fd181f4a6ed13b3bd679a94b0627b  Storage-Intelligence_1.0.2_x64_en-US.msi
```

All releases: [releases](https://github.com/clint-7/storage-intelligence/releases)

## What it does

- **Drive detection** — lists every mounted drive with used and free space.
- **Deep metadata scan** — walks a drive or folder without following links. It records file name, extension, category, size, modified time, last-access time and folder totals.
- **Large Files** — filter by size, category, name and sort order.
- **Unused Files** — finds files not used for a chosen number of days. If Windows does not update last-access times, the app says **"Access information unavailable"** and uses the last-modified date as a clearly labelled estimate.
- **Duplicates** — groups files by size, then compares the first 64 KiB, then the full SHA-256 hash. It never compares only file names.
- **Temp & Cache** — groups temporary and cache files by known location (user Temp, Windows Temp, browser caches, app caches, thumbnail caches).
- **Storage Map** — an interactive treemap of folder sizes.
- **Reviewed cleanup** — every selected path is validated in the Rust backend. Allowed files go to the **Windows Recycle Bin**. Nothing is deleted permanently and nothing runs automatically.
- **Cleanup History** — a local record of every cleanup action and its results.
- **Optional AI Advisor** — OpenAI, any OpenAI-compatible service (set its base URL and model in Settings), Google Gemini or a local Ollama model. The app builds a redacted metadata summary, you review it, and you confirm before anything is sent. AI never receives file contents or full paths by default, and it never deletes files.
- **Settings** — thresholds, theme, AI provider, model and optional OpenAI-compatible base URL. API keys live in Windows Credential Manager.

No account is needed. Scanning, analysis and cleanup work fully offline.

## Safety rules (enforced in the backend)

- The frontend never sends delete commands. It sends a list of paths to a validated cleanup command.
- Only files are cleaned. Folders, drive roots, links and junctions are blocked.
- Protected paths are always blocked: Windows, Program Files, ProgramData, System Volume Information, the Recycle Bin folder, boot folders, page files and user profile roots.
- A path is allowed only when it is inside the scan that produced it, or inside a known temp/cache folder.
- Cleanup needs an explicit confirmation flag in the request.
- The app never runs shell commands, never requires administrator rights and never starts itself.

## Project layout

```
storage-intelligence/
├─ src/                        React frontend (10 pages, components, typed API)
├─ src-tauri/
│  ├─ src/
│  │  ├─ scanner/              folder walk, metadata, progress events
│  │  ├─ analyzer/             duplicates, treemap, dashboard stats
│  │  ├─ cleanup/              path validation, Recycle Bin, history
│  │  ├─ database/             database.rs — SQLite-compatible storage
│  │  ├─ ai/                   payload redaction, providers, key storage
│  │  ├─ windows/              drives, last-access check, Explorer reveal
│  │  ├─ model.rs, state.rs, util.rs, lib.rs
│  ├─ capabilities/            Tauri permissions
│  └─ tauri.conf.json          app and installer configuration
├─ docs/                       architecture and build notes
├─ README.md, DEVELOPMENT.md, SECURITY.md
```

## Pages

Dashboard · Drive Scan · Large Files · Unused Files · Duplicates · Temp & Cache · Storage Map · Cleanup History · AI Advisor · Settings

## Build and run

See [DEVELOPMENT.md](DEVELOPMENT.md) for setup and [docs/BUILD.md](docs/BUILD.md) for installer builds.

Quick commands (inside `storage-intelligence/`):

```bash
npm install
npm run build          # typecheck + frontend build
npm test               # frontend unit tests
npm run tauri dev      # run the desktop app
npm run tauri build    # build NSIS and MSI installers
```

Rust tests:

```bash
cd src-tauri
cargo test --lib
```

## Where data is stored

- Database: `%APPDATA%\com.storageintelligence.desktop\storage-intelligence.db` (shown in Settings)
- API keys: Windows Credential Manager (service `storage-intelligence`)

## Limitations

- The last-access check reads the Windows registry value `NtfsDisableLastAccessUpdate`. If last-access tracking is off (the Windows default), unused files are estimated by last-modified date and labelled that way.
- Temp and cache detection uses an explicit allowlist of known folders. Unknown app caches are not guessed.
- Windows Temp files can be blocked by Windows permissions for non-admin users. Blocked items are shown with the reason and never forced.
- AI answers depend on the chosen provider and model. The app only sends the summary you reviewed.

## License

MIT
