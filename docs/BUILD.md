# Build and Installer Notes

## Toolchain on this machine

- Rust: stable `x86_64-pc-windows-gnu` at `%USERPROFILE%\.cargo\bin`.
- GNU binutils for the target at `%USERPROFILE%\.local\mingw-binutils\mingw64\bin` (from MSYS2 packages: binutils, zlib, zstd, xz, bzip2, gettext-runtime, libiconv). This folder contains `dlltool.exe`, `as.exe`, `windres.exe` and the DLLs they need.
- `gcc.exe` in the same folder is a small preprocessor shim built from `tools/rc_preprocessor.rs`. `windres` calls `gcc -E` for `.rc` files and crate build scripts (for example `turso_sdk_kit`) need `windres`. The shim expands simple `#define` macros only.
- No MSVC, no Windows SDK and no C compiler are needed.

## Environment

```bash
export PATH="$HOME/.cargo/bin:$HOME/.local/mingw-binutils/mingw64/bin:$PATH"
```

## Build steps

```bash
cd storage-intelligence
npm install
npm run build                 # tsc --noEmit + vite build → dist/
cd src-tauri
cargo test --lib              # Rust unit tests
cargo build --release         # release binary (compiles the app + frontend dist)
```

Full installer build (NSIS `.exe` and MSI):

```bash
cd storage-intelligence
npm run tauri build
```

Outputs:

- `src-tauri/target/release/storage-intelligence.exe`
- `src-tauri/target/release/bundle/nsis/Storage Intelligence_1.0.1_x64-setup.exe`
- `src-tauri/target/release/bundle/msi/Storage Intelligence_1.0.1_x64_en-US.msi`

Notes:

- `bundle.targets` in `tauri.conf.json` is `["nsis", "msi"]`. The MSI target needs the WiX toolset, which Tauri downloads automatically on first use. If MSI packaging is unavailable offline, build only NSIS with `npm run tauri build -- --bundles nsis`.
- The first release build compiles all dependencies and can take a long time. Later builds reuse `src-tauri/target`.

## Icons

Source icon: `app-icon.png` (drawn by `tools/make_icon.ps1`). All platform icons in `src-tauri/icons/` were generated with:

```bash
npx tauri icon app-icon.png
```

## Build troubleshooting (Windows GNU toolchain)

| Symptom | Cause | Fix |
| --- | --- | --- |
| `dlltool.exe: program not found` | binutils not on `PATH` | add the binutils folder to `PATH` |
| `dlltool could not create import library ... CreateProcess` | `as.exe` missing next to `dlltool` | install GNU binutils with `as.exe` |
| `Windows version resource compiler failed` | `windres` missing or it cannot find `gcc` for preprocessing | add `windres.exe` and the `gcc.exe` preprocessor shim to `PATH` |
| `linker ... not found` with MSVC target | no Visual Studio linker | use the GNU target as above |

## Other platforms

The code compiles on Windows by design. Drive listing, the last-access registry check and Explorer reveal are Windows-specific. On other systems those helpers return safe fallbacks, but the app is only supported and tested on Windows.
