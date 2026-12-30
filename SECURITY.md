# Security and Safety

Storage Intelligence is designed around one rule: **the app never deletes files on its own**.

## Cleanup model

1. A page sends selected paths to `preview_cleanup`. The backend evaluates every path and returns `allowed` or `blocked` with a reason. Nothing is changed.
2. The user sees the preview and must tick an explicit confirmation checkbox.
3. `execute_cleanup` is called with `confirmation: true`. The backend evaluates every path again right before acting.
4. Allowed files are sent to the **Windows Recycle Bin** with the `trash` crate. There is no permanent-delete code path.
5. The result is written to local cleanup history.

## What is always blocked

- Relative paths, empty paths and paths containing NUL bytes.
- Folders, drive roots, top-level system folders, links and junctions.
- Anything under the Windows folder, except files inside `C:\Windows\Temp` (system file names are still blocked).
- `Program Files`, `Program Files (x86)`, `ProgramData`, `System Volume Information`, `$Recycle.Bin`, boot/recovery folders, `PerfLogs`, the `Users` folder itself.
- The Temp folders themselves and the Roaming/Local AppData roots.
- Page files, hibernation files, swap files, `ntuser.dat` and `bootmgr`.
- Paths that are outside the recorded scan root and not inside a known temp/cache location.

## No shell execution

- The backend never starts `cmd.exe`, PowerShell or any shell.
- `explorer.exe /select,<path>` is used only for "Show in Explorer", after the path is validated as absolute and existing. The path is passed as one argument, not through a shell.
- The frontend has no delete or shell API. Only the fixed command list in `lib.rs` is exposed.

## Least privilege

- No administrator rights are needed or requested.
- Protected system files cannot be cleaned even if the app is run as administrator.
- Files that Windows refuses to recycle are reported as failed and left untouched.

## AI privacy

- AI is optional and off by default.
- The payload is built in Rust from aggregates only: totals, categories, folder names (top level), and sizes. File contents, user names, computer names and full paths are never included.
- Large file names are excluded by default. Enabling them adds only the file name and a relative folder name, not a full path.
- The exact JSON payload is shown to the user before sending. Sending needs the `consent: true` flag and the AI must be enabled in Settings.
- API keys are stored in **Windows Credential Manager** through the `keyring` crate. They are not written to the database, logs or the AI payload.
- Ollama addresses are limited to localhost (`127.0.0.1` or `localhost`).
- AI responses are plain text advice. AI has no tool access and no ability to change or delete files.

## Local data

- One local database file in the app data folder (path shown in Settings).
- The frontend uses a strict Content Security Policy; no remote scripts or styles are loaded.
- No telemetry, no analytics, no account, no background service.

## Reporting a problem

If you find a path that should be blocked but is not, do not run cleanup on it. Record the path and the preview reason, and report it to the project maintainer.
