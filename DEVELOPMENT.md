# Development Guide

## Requirements

- Windows 10 or 11 with WebView2 (preinstalled on current Windows).
- Node.js 20 or newer and npm.
- Rust stable with the `x86_64-pc-windows-gnu` toolchain (`rustup default stable-gnu` or `rustup target add x86_64-pc-windows-gnu`).
- GNU binutils for the target: `dlltool.exe`, `as.exe`, `windres.exe` must be on `PATH`.
  - The GNU toolchain needs `dlltool` and `as` to build Windows import libraries, and `windres` (with a C preprocessor named `gcc`) for crate resource files.
  - On this machine they are installed in `%USERPROFILE%\.local\mingw-binutils\mingw64\bin` from MSYS2 packages (`binutils`, `zlib`, `zstd`, `xz`, `bzip2`, `gettext-runtime`, `libiconv`), plus a small `gcc.exe` preprocessor shim built from `tools/rc_preprocessor.rs` (run from the repository root).
  - No C compiler is needed: the database engine is pure Rust.
- No Visual Studio Build Tools are needed with the GNU toolchain.

Add the tools to `PATH` before building:

```bash
export PATH="$HOME/.cargo/bin:$HOME/.local/mingw-binutils/mingw64/bin:$PATH"
```

## Install and run

```bash
cd storage-intelligence
npm install
npm run tauri dev
```

`npm run tauri dev` starts Vite on `http://127.0.0.1:1420` and opens the desktop window.

## Checks

```bash
npm run typecheck      # TypeScript, strict, no emit
npm test               # frontend unit tests (vitest)
npm run build          # typecheck + production frontend bundle into dist/
cd src-tauri && cargo test --lib    # Rust unit tests
cd src-tauri && cargo check         # backend type-check
```

## Architecture in short

- `src-tauri/src/lib.rs` exposes Tauri commands. Commands call into the modules and never accept raw commands or shell text.
- `state.rs` holds the `AppState`: the database, data folder, last-access status, a cancel flag and a "scan running" flag.
- `scanner/mod.rs` walks the folder with `walkdir` (no link following), writes files in chunks of 2048 inside a transaction, stores folder totals and sends `scan-progress` events to the window.
- `analyzer/mod.rs` groups same-size files, hashes the first 64 KiB with Rayon in parallel, then hashes full files with SHA-256. It also builds the treemap and dashboard totals.
- `database.rs` wraps the pure-Rust SQLite-compatible engine Turso. One connection is guarded by a Tokio mutex and all calls run on one shared runtime.
- `cleanup/mod.rs` has one `evaluate` function used by both preview and execution. Execution re-checks each path right before calling `trash::delete`.
- `ai/mod.rs` builds the redacted JSON payload, stores API keys with `keyring` (Windows Credential Manager), and calls OpenAI, an OpenAI-compatible endpoint, Gemini or Ollama with `reqwest`.
- `windows/mod.rs` lists drives with `sysinfo`, reads the last-access registry value with `winreg`, and opens Explorer for "show in folder".

## Frontend

- `src/lib/api.ts` — typed wrappers for every Tauri command.
- `src/types.ts` — types that mirror `src-tauri/src/model.rs` (serde `camelCase`).
- `src/components/` — sidebar, shared UI parts, file table, cleanup review dialog, treemap.
- `src/pages/` — one file per page.
- Active scan is kept in `localStorage` as `si.activeScan`.

## Adding a command

1. Add or reuse a model in `src-tauri/src/model.rs`.
2. Implement the logic in the right module (database access goes through `Database`).
3. Add a `#[tauri::command]` in `lib.rs` and register it in `generate_handler!`.
4. Add a typed wrapper in `src/lib/api.ts`.

## Build notes

See [docs/BUILD.md](docs/BUILD.md) and [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md).
