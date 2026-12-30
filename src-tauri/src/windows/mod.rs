//! Windows platform helpers: drive detection, last-access reliability and Explorer reveal.

use crate::model::DriveInfo;
use std::path::PathBuf;
use sysinfo::Disks;

/// List all mounted drives with used and free space.
pub fn list_drives() -> Vec<DriveInfo> {
    let disks = Disks::new_with_refreshed_list();
    let system_root = std::env::var("SystemRoot").unwrap_or_else(|_| "C:\\Windows".to_string());
    let system_drive = system_root
        .chars()
        .next()
        .map(|c| c.to_ascii_uppercase())
        .unwrap_or('C');

    let mut out: Vec<DriveInfo> = disks
        .list()
        .iter()
        .map(|d| {
            let mount = d.mount_point().to_string_lossy().to_string();
            let total = d.total_space();
            let free = d.available_space();
            let used = total.saturating_sub(free);
            let is_system = mount
                .chars()
                .next()
                .map(|c| c.to_ascii_uppercase() == system_drive)
                .unwrap_or(false);
            DriveInfo {
                id: mount.trim_end_matches('\\').to_string(),
                name: d.name().to_string_lossy().to_string(),
                mount_point: mount.clone(),
                file_system: d.file_system().to_string_lossy().to_string(),
                kind: format!("{:?}", d.kind()),
                total_bytes: total,
                free_bytes: free,
                used_bytes: used,
                is_removable: d.is_removable(),
                is_system,
            }
        })
        .collect();
    out.sort_by(|a, b| b.is_system.cmp(&a.is_system).then(a.mount_point.cmp(&b.mount_point)));
    out
}

/// Check whether Windows is configured to update last-access timestamps.
/// Returns (reliable, human note).
pub fn access_time_status() -> (bool, String) {
    #[cfg(windows)]
    {
        use winreg::enums::HKEY_LOCAL_MACHINE;
        use winreg::RegKey;
        let hklm = RegKey::predef(HKEY_LOCAL_MACHINE);
        match hklm
            .open_subkey("SYSTEM\\CurrentControlSet\\Control\\FileSystem")
            .and_then(|k| k.get_value::<u32, _>("NtfsDisableLastAccessUpdate"))
        {
            Ok(value) => {
                // 0 = user managed, enabled. 2 = system managed, enabled.
                // 1 = user managed, disabled. 3 = system managed, disabled (Windows default).
                if value & 1 == 0 {
                    (
                        true,
                        "Windows is set to update last-access times. Last access is used for unused-file detection."
                            .to_string(),
                    )
                } else {
                    (
                        false,
                        "Access information unavailable: Windows does not update last-access times on this PC. Unused files are estimated from the last-modified date instead."
                            .to_string(),
                    )
                }
            }
            Err(_) => (
                false,
                "Access information unavailable: Windows last-access tracking could not be verified. Unused files are estimated from the last-modified date instead."
                    .to_string(),
            ),
        }
    }
    #[cfg(not(windows))]
    {
        (
            false,
            "Access information unavailable: last-access tracking is not verified on this platform."
                .to_string(),
        )
    }
}

/// Open Explorer with the given file selected. Used only through Tauri commands.
pub fn reveal_in_explorer(raw_path: &str) -> Result<(), String> {
    let path = crate::util::validate_absolute_path(raw_path)?;
    if !path.exists() {
        return Err("The path does not exist.".into());
    }
    let canonical = std::fs::canonicalize(&path).map_err(|e| format!("Invalid path: {}", e))?;
    #[cfg(windows)]
    {
        let target = canonical.to_string_lossy();
        // Strip the \\?\ prefix that canonicalize adds on Windows.
        let target = target.strip_prefix(r"\\?\").unwrap_or(&target);
        std::process::Command::new("explorer.exe")
            .arg(format!("/select,{}", target))
            .spawn()
            .map_err(|e| format!("Could not open File Explorer: {}", e))?;
        Ok(())
    }
    #[cfg(not(windows))]
    {
        let _ = canonical;
        Err("File Explorer is only available on Windows.".into())
    }
}

pub fn platform_name() -> &'static str {
    if cfg!(windows) {
        "Windows"
    } else if cfg!(target_os = "macos") {
        "macOS"
    } else {
        "Linux"
    }
}

/// Open a folder in Explorer (for the "Open scan folder" action).
pub fn open_folder(raw_path: &str) -> Result<(), String> {
    let path = crate::util::validate_absolute_path(raw_path)?;
    if !path.is_dir() {
        return Err("The folder does not exist.".into());
    }
    #[cfg(windows)]
    {
        std::process::Command::new("explorer.exe")
            .arg(path.as_os_str())
            .spawn()
            .map_err(|e| format!("Could not open File Explorer: {}", e))?;
        Ok(())
    }
    #[cfg(not(windows))]
    {
        Err("File Explorer is only available on Windows.".into())
    }
}

pub fn system_root() -> PathBuf {
    PathBuf::from(std::env::var("SystemRoot").unwrap_or_else(|_| "C:\\Windows".to_string()))
}
