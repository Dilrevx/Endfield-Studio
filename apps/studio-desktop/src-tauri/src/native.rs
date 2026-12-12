//! Native desktop helper commands: file-manager reveal and async DDS decoding.

use std::path::PathBuf;
use std::process::Command;

use crate::dds::{decode_dds_to_cache_sync, DecodedTexInfo};

#[tauri::command]
pub fn open_path(path: String) -> Result<(), String> {
    let trimmed = path.trim();
    if trimmed.is_empty() {
        return Err("empty path".to_string());
    }
    let p = PathBuf::from(trimmed);
    let target = if p.exists() {
        p
    } else if let Some(parent) = p.parent() {
        if parent.exists() {
            parent.to_path_buf()
        } else {
            return Err(format!("path does not exist: {trimmed}"));
        }
    } else {
        return Err(format!("path does not exist: {trimmed}"));
    };

    #[cfg(target_os = "windows")]
    {
        if target.is_file() {
            Command::new("explorer.exe")
                .arg(format!("/select,{}", target.display()))
                .spawn()
                .map_err(|e| format!("failed to launch explorer: {e}"))?;
        } else {
            Command::new("explorer.exe")
                .arg(target)
                .spawn()
                .map_err(|e| format!("failed to launch explorer: {e}"))?;
        }
        Ok(())
    }

    #[cfg(target_os = "macos")]
    {
        if target.is_file() {
            Command::new("open")
                .args(["-R", &target.to_string_lossy()])
                .spawn()
                .map_err(|e| format!("failed to launch Finder: {e}"))?;
        } else {
            Command::new("open")
                .arg(&target)
                .spawn()
                .map_err(|e| format!("failed to launch Finder: {e}"))?;
        }
        Ok(())
    }

    #[cfg(all(unix, not(target_os = "macos")))]
    {
        // Directories open in the file manager; files are revealed through the
        // freedesktop FileManager1 interface, falling back to the parent dir.
        if target.is_file() {
            let uri = file_uri(&target);
            let shown = Command::new("dbus-send")
                .args([
                    "--session",
                    "--print-reply",
                    "--dest=org.freedesktop.FileManager1",
                    "/org/freedesktop/FileManager1",
                    "org.freedesktop.FileManager1.ShowItems",
                    &format!("array:string:{uri}"),
                    "string:",
                ])
                .stdout(std::process::Stdio::null())
                .stderr(std::process::Stdio::null())
                .status();
            if matches!(shown, Ok(status) if status.success()) {
                return Ok(());
            }
            let parent = target.parent().unwrap_or(&target).to_path_buf();
            Command::new("xdg-open")
                .arg(&parent)
                .spawn()
                .map_err(|e| format!("failed to launch the file manager: {e}"))?;
        } else {
            Command::new("xdg-open")
                .arg(&target)
                .spawn()
                .map_err(|e| format!("failed to launch the file manager: {e}"))?;
        }
        Ok(())
    }

    #[cfg(not(any(target_os = "windows", target_os = "macos", unix)))]
    {
        Err(format!(
            "unsupported platform for open_path: {}",
            target.display()
        ))
    }
}

/// Percent-encode a path into a `file://` URI for the FileManager1 D-Bus call.
#[cfg(all(unix, not(target_os = "macos")))]
fn file_uri(path: &std::path::Path) -> String {
    use std::os::unix::ffi::OsStrExt;
    let mut out = String::from("file://");
    for byte in path.as_os_str().as_bytes() {
        match *byte {
            b'A'..=b'Z' | b'a'..=b'z' | b'0'..=b'9' | b'-' | b'_' | b'.' | b'~' | b'/' => {
                out.push(*byte as char)
            }
            other => out.push_str(&format!("%{other:02X}")),
        }
    }
    out
}

#[tauri::command]
pub async fn decode_eff_dds(
    package_dir: String,
    dds_rel: String,
    cache_dir: String,
    max_size: Option<u32>,
    flip_y: Option<bool>,
) -> Result<DecodedTexInfo, String> {
    let pkg = PathBuf::from(package_dir);
    let cache = PathBuf::from(cache_dir);
    let limit = max_size.unwrap_or(2048);
    let flip = flip_y.unwrap_or(true);
    tauri::async_runtime::spawn_blocking(move || {
        decode_dds_to_cache_sync(&pkg, &dds_rel, &cache, limit, flip)
    })
    .await
    .map_err(|e| format!("decode task join error: {e}"))?
}

/// Read a locally selected GLB without copying it into the application database.
/// Guard both the file type and the binary container before returning any bytes.
fn read_stage_file(path: &std::path::Path) -> Result<Vec<u8>, String> {
    use std::io::Read;
    if !path.is_absolute()
        || !path
            .extension()
            .is_some_and(|ext| ext.eq_ignore_ascii_case("glb"))
    {
        return Err("Expected an absolute .glb path".into());
    }
    let meta = path.symlink_metadata().map_err(|e| e.to_string())?;
    if !meta.is_file() || !(20..=u32::MAX as u64).contains(&meta.len()) {
        return Err("Invalid GLB file".into());
    }
    let mut file = std::fs::File::open(path).map_err(|e| e.to_string())?;
    let mut header = [0u8; 12];
    file.read_exact(&mut header).map_err(|e| e.to_string())?;
    if &header[..8] != b"glTF\x02\0\0\0" || header[8..] != (meta.len() as u32).to_le_bytes() {
        return Err("Invalid GLB 2.0 header".into());
    }
    let mut bytes = header.to_vec();
    file.take(meta.len() - 12)
        .read_to_end(&mut bytes)
        .map_err(|e| e.to_string())?;
    if bytes.len() as u64 != meta.len() {
        return Err("Incomplete GLB file".into());
    }
    Ok(bytes)
}

#[tauri::command]
pub async fn stage_read_glb(path: String) -> Result<tauri::ipc::Response, String> {
    tauri::async_runtime::spawn_blocking(move || {
        read_stage_file(std::path::Path::new(&path)).map(tauri::ipc::Response::new)
    })
    .await
    .map_err(|e| e.to_string())?
}

#[cfg(test)]
mod stage_tests {
    use super::*;

    #[test]
    fn verifies_type_version_and_length_before_loading() {
        let folder = std::env::temp_dir().join(format!("studio-glb-{}", std::process::id()));
        std::fs::create_dir_all(&folder).unwrap();
        let path = folder.join("scene.GLB");
        let data = b"glTF\x02\0\0\0\x14\0\0\0\0\0\0\0JSON";
        std::fs::write(&path, data).unwrap();
        assert_eq!(read_stage_file(&path).unwrap(), data);
        std::fs::write(&path, [data.as_slice(), b"x"].concat()).unwrap();
        assert!(read_stage_file(&path).is_err());
        std::fs::write(&path, [0u8; 20]).unwrap();
        assert!(read_stage_file(&path).is_err());
        assert!(read_stage_file(std::path::Path::new("relative.glb")).is_err());
        std::fs::remove_file(path).unwrap();
        std::fs::remove_dir(folder).unwrap();
    }
}
