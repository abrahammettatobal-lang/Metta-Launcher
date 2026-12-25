//! Capturas de pantalla de todas las instancias.

use crate::db::InstanceRow;
use serde::Serialize;
use std::path::{Path, PathBuf};

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Screenshot {
  pub instance_id: String,
  pub instance_name: String,
  pub instance_path: String,
  pub file_name: String,
  pub path: String,
  pub size_bytes: u64,
  pub taken_at: i64,
  pub width: Option<u32>,
  pub height: Option<u32>,
}

const EXTENSIONS: [&str; 3] = ["png", "jpg", "jpeg"];

fn is_image(path: &Path) -> bool {
  path
    .extension()
    .and_then(|e| e.to_str())
    .is_some_and(|e| EXTENSIONS.contains(&e.to_lowercase().as_str()))
}

/// Dimensiones leyendo solo la cabecera del PNG.
fn png_size(path: &Path) -> Option<(u32, u32)> {
  let mut head = [0u8; 24];
  std::io::Read::read_exact(&mut std::fs::File::open(path).ok()?, &mut head).ok()?;
  if &head[..8] != b"\x89PNG\r\n\x1a\n" || &head[12..16] != b"IHDR" {
    return None;
  }
  let n = |i: usize| u32::from_be_bytes(head[i..i + 4].try_into().unwrap());
  Some((n(16), n(20)))
}

/// Minecraft nombra las capturas `2026-12-24_20.15.03.png`; la fecha del archivo
/// cambia al copiarlas, así que el nombre manda.
fn taken_at(path: &Path) -> i64 {
  let stem = path.file_stem().unwrap_or_default().to_string_lossy().to_string();
  let from_name = stem
    .get(..19)
    .and_then(|s| chrono::NaiveDateTime::parse_from_str(s, "%Y-%m-%d_%H.%M.%S").ok())
    .and_then(|t| t.and_local_timezone(chrono::Local).earliest())
    .map(|t| t.timestamp_millis());
  from_name.unwrap_or_else(|| {
    path
      .metadata()
      .and_then(|m| m.modified())
      .ok()
      .and_then(|t| t.duration_since(std::time::UNIX_EPOCH).ok())
      .map(|d| d.as_millis() as i64)
      .unwrap_or(0)
  })
}

pub fn list(root: &Path, instances: &[InstanceRow]) -> Vec<Screenshot> {
  let mut out: Vec<Screenshot> = Vec::new();
  for inst in instances {
    let dir = root.join(&inst.instance_path).join("screenshots");
    for entry in std::fs::read_dir(dir).into_iter().flatten().flatten() {
      let path = entry.path();
      if !path.is_file() || !is_image(&path) {
        continue;
      }
      let size = png_size(&path);
      out.push(Screenshot {
        instance_id: inst.id.clone(),
        instance_name: inst.name.clone(),
        instance_path: inst.instance_path.clone(),
        file_name: entry.file_name().to_string_lossy().to_string(),
        size_bytes: entry.metadata().map(|m| m.len()).unwrap_or(0),
        taken_at: taken_at(&path),
        width: size.map(|s| s.0),
        height: size.map(|s| s.1),
        path: path.to_string_lossy().to_string(),
      });
    }
  }
  out.sort_by(|a, b| b.taken_at.cmp(&a.taken_at));
  out
}

fn resolve(instance: &Path, file_name: &str) -> Result<PathBuf, String> {
  let path = instance.join("screenshots").join(crate::worlds::safe_folder(file_name)?);
  if path.is_file() && is_image(&path) {
    Ok(path)
  } else {
    Err("Esa captura ya no existe.".into())
  }
}

pub fn delete(root: &Path, instance: &Path, file_name: &str) -> Result<(), String> {
  crate::trash::move_to_trash(root, &resolve(instance, file_name)?, "screenshot")
}

pub fn export(instance: &Path, file_name: &str, dest: &Path) -> Result<(), String> {
  std::fs::copy(resolve(instance, file_name)?, dest)
    .map(|_| ())
    .map_err(|e| format!("No se pudo guardar la captura: {e}"))
}

#[cfg(test)]
mod tests {
  use super::*;

  #[test]
  fn date_comes_from_the_name() {
    let a = taken_at(Path::new("/x/2026-12-24_20.15.03.png"));
    let b = taken_at(Path::new("/x/2026-12-24_20.15.04_1.png"));
    assert_eq!(b - a, 1000);
    assert_eq!(taken_at(Path::new("/x/foto.png")), 0);
    // Un nombre con acentos no debe partir un carácter por la mitad.
    assert_eq!(taken_at(Path::new("/x/ñandú-ñandú-ñandú-ñandú.png")), 0);
  }

  #[test]
  fn reads_png_header() {
    let path = std::env::temp_dir().join(format!("metta-shot-{}.png", uuid::Uuid::new_v4()));
    let mut raw = b"\x89PNG\r\n\x1a\n\0\0\0\rIHDR".to_vec();
    raw.extend_from_slice(&1920u32.to_be_bytes());
    raw.extend_from_slice(&1080u32.to_be_bytes());
    std::fs::write(&path, &raw).unwrap();
    assert_eq!(png_size(&path), Some((1920, 1080)));
    std::fs::write(&path, b"nada").unwrap();
    assert_eq!(png_size(&path), None);
    std::fs::remove_file(path).unwrap();
  }
}
