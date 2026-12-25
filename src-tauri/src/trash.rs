//! Papelera del launcher: lo que se borra desde la app se puede recuperar.

use crate::paths;
use serde::{Deserialize, Serialize};
use std::path::{Path, PathBuf};

const META: &str = "meta.json";

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct TrashItem {
  pub id: String,
  /// `world`, `mod`, `screenshot`, `backup`, `datapack`, `pack`, `instance`…
  pub kind: String,
  pub name: String,
  /// Relativa a la carpeta del launcher, para que siga valiendo si se mueve.
  pub original: String,
  pub deleted_at: String,
  #[serde(default)]
  pub size_bytes: u64,
}

fn dir(root: &Path) -> PathBuf {
  root.join("trash")
}

fn relative(root: &Path, path: &Path) -> Result<String, String> {
  let canon = |p: &Path| dunce::canonicalize(p).map_err(|e| e.to_string());
  let (root, path) = (canon(root)?, canon(path)?);
  path
    .strip_prefix(&root)
    .map(|p| p.to_string_lossy().replace('\\', "/"))
    .map_err(|_| "Solo se puede borrar contenido de la carpeta del launcher.".into())
}

pub fn move_to_trash(root: &Path, path: &Path, kind: &str) -> Result<(), String> {
  let original = relative(root, path)?;
  if original.is_empty() {
    return Err("No se puede borrar la carpeta del launcher.".into());
  }
  let id = uuid::Uuid::new_v4().to_string();
  let slot = dir(root).join(&id);
  std::fs::create_dir_all(&slot).map_err(|e| e.to_string())?;
  let name = path.file_name().unwrap_or_default().to_string_lossy().to_string();
  let item = TrashItem {
    size_bytes: paths::dir_size(path),
    id,
    kind: kind.into(),
    name: name.clone(),
    original,
    deleted_at: chrono::Utc::now().to_rfc3339(),
  };
  let result = serde_json::to_vec_pretty(&item)
    .map_err(|e| e.to_string())
    .and_then(|json| paths::write_atomic(&slot.join(META), &json))
    .and_then(|_| {
      std::fs::rename(path, slot.join("content")).map_err(|e| format!("No se pudo borrar «{name}»: {e}"))
    });
  if result.is_err() {
    let _ = std::fs::remove_dir_all(&slot);
  }
  result
}

fn read_item(slot: &Path) -> Option<TrashItem> {
  let raw = std::fs::read(slot.join(META)).ok()?;
  let mut item: TrashItem = serde_json::from_slice(&raw).ok()?;
  // El identificador manda: el JSON podría estar editado a mano.
  item.id = slot.file_name()?.to_string_lossy().to_string();
  slot.join("content").exists().then_some(item)
}

pub fn list(root: &Path) -> Vec<TrashItem> {
  let mut out: Vec<TrashItem> = std::fs::read_dir(dir(root))
    .into_iter()
    .flatten()
    .flatten()
    .filter_map(|e| read_item(&e.path()))
    .collect();
  out.sort_by(|a, b| b.deleted_at.cmp(&a.deleted_at));
  out
}

fn slot(root: &Path, id: &str) -> Result<PathBuf, String> {
  uuid::Uuid::parse_str(id).map_err(|_| "Elemento de papelera no válido.".to_string())?;
  let slot = dir(root).join(id);
  if slot.is_dir() {
    Ok(slot)
  } else {
    Err("Ese elemento ya no está en la papelera.".into())
  }
}

/// Devuelve el elemento a su sitio y la ruta relativa donde quedó.
pub fn restore(root: &Path, id: &str) -> Result<String, String> {
  let slot = slot(root, id)?;
  let item = read_item(&slot).ok_or("La papelera no tiene los datos de ese elemento.")?;
  let target = paths::normalize_join(root, &item.original)?;
  let parent = target.parent().ok_or("Ruta original no válida.")?;
  std::fs::create_dir_all(parent).map_err(|e| e.to_string())?;
  let name = target.file_name().unwrap_or_default().to_string_lossy().to_string();
  // La carpeta de una instancia es su identificador: si está ocupado, necesita otro.
  let dest = if item.kind == "instance" && target.exists() {
    parent.join(uuid::Uuid::new_v4().to_string())
  } else {
    crate::worlds::free_path(parent, &name)
  };
  std::fs::rename(slot.join("content"), &dest).map_err(|e| e.to_string())?;
  let _ = std::fs::remove_dir_all(&slot);
  relative(root, &dest)
}

pub fn purge(root: &Path, id: &str) -> Result<(), String> {
  std::fs::remove_dir_all(slot(root, id)?).map_err(|e| e.to_string())
}

/// Vacía lo borrado hace más de `days` días (0 = todo). Devuelve los bytes liberados.
pub fn purge_older_than(root: &Path, days: i64) -> u64 {
  let limit = chrono::Utc::now() - chrono::Duration::days(days.max(0));
  let mut freed = 0;
  for item in list(root) {
    let old = chrono::DateTime::parse_from_rfc3339(&item.deleted_at)
      .map(|t| t <= limit)
      .unwrap_or(false);
    if (days <= 0 || old) && purge(root, &item.id).is_ok() {
      freed += item.size_bytes;
    }
  }
  freed
}

#[cfg(test)]
mod tests {
  use super::*;

  fn tmp() -> PathBuf {
    let p = std::env::temp_dir().join(format!("metta-trash-{}", uuid::Uuid::new_v4()));
    std::fs::create_dir_all(p.join("instances/a/mods")).unwrap();
    p
  }

  #[test]
  fn restores_to_the_original_place() {
    let root = tmp();
    let file = root.join("instances/a/mods/sodium.jar");
    std::fs::write(&file, b"jar").unwrap();
    move_to_trash(&root, &file, "mod").unwrap();
    assert!(!file.exists());
    let items = list(&root);
    assert_eq!(items[0].name, "sodium.jar");
    assert_eq!(items[0].size_bytes, 3);
    // Si mientras tanto apareció otro con el mismo nombre, no lo pisa.
    std::fs::write(&file, b"nuevo").unwrap();
    let back = restore(&root, &items[0].id).unwrap();
    assert_ne!(back, "instances/a/mods/sodium.jar");
    assert_eq!(std::fs::read(&file).unwrap(), b"nuevo");
    assert!(list(&root).is_empty());
    std::fs::remove_dir_all(root).unwrap();
  }

  #[test]
  fn refuses_paths_outside_the_launcher() {
    let root = tmp();
    let other = tmp();
    assert!(move_to_trash(&root, &other, "x").is_err());
    assert!(move_to_trash(&root, &root, "x").is_err());
    assert!(other.exists());
    assert!(purge(&root, "../instances").is_err());
    std::fs::remove_dir_all(root).unwrap();
    std::fs::remove_dir_all(other).unwrap();
  }

  #[test]
  fn purge_respects_age() {
    let root = tmp();
    let file = root.join("instances/a/mods/a.jar");
    std::fs::write(&file, b"12345").unwrap();
    move_to_trash(&root, &file, "mod").unwrap();
    assert_eq!(purge_older_than(&root, 30), 0);
    assert_eq!(purge_older_than(&root, 0), 5);
    assert!(list(&root).is_empty());
    std::fs::remove_dir_all(root).unwrap();
  }
}
