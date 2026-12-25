//! Segunda copia de los mundos en otra carpeta: un USB, otro disco o una que se suba a la nube.
//!
//! Se guarda en `<carpeta>/Copias de Metta/<instancia> (<id>)/`. Cada vez se ponen al
//! día las que falten, así que da igual si el disco no estaba conectado la última vez.

use crate::{db, launcher_root_path, resolve_under_launcher_root, worlds, AppState};
use serde::Serialize;
use std::collections::BTreeMap;
use std::path::{Path, PathBuf};
use tauri::State;

type Result<T> = std::result::Result<T, String>;

const FOLDER: &str = "Copias de Metta";
const SETTING: &str = "backupMirrorDir";

#[derive(Debug, Default, PartialEq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Mirrored {
  /// Hay una carpeta elegida.
  pub enabled: bool,
  pub copied: usize,
}

/// La carpeta de esta instancia, aunque desde entonces haya cambiado de nombre.
fn folder(base: &Path, name: &str, id: &str) -> PathBuf {
  let short: String = id.chars().take(8).collect();
  let end = format!("({short})");
  let old = std::fs::read_dir(base).into_iter().flatten().flatten().find(|e| e.file_name().to_string_lossy().ends_with(&end));
  let clean: String = name.chars().map(|c| if c.is_control() || "<>:\"/\\|?*".contains(c) { ' ' } else { c }).collect();
  old.map_or_else(|| base.join(format!("{} {end}", clean.trim())), |e| e.path())
}

/// Copia lo que falte y deja solo las `keep` últimas automáticas de cada mundo.
fn sync(dest: &Path, backups: &[worlds::WorldBackup], keep: Option<usize>) -> Result<usize> {
  let mut wanted: BTreeMap<&str, Vec<&worlds::WorldBackup>> = BTreeMap::new();
  // Vienen de la más nueva a la más vieja.
  for b in backups {
    let list = wanted.entry(&b.world).or_default();
    if !b.auto || keep.is_none_or(|k| list.iter().filter(|l| l.auto).count() < k.max(1)) {
      list.push(b);
    }
  }
  std::fs::create_dir_all(dest).map_err(|e| format!("No se pudo escribir en la carpeta de copias: {e}"))?;
  let mut copied = 0;
  for b in wanted.values().flatten() {
    let to = dest.join(&b.file_name);
    if to.metadata().is_ok_and(|m| m.len() == b.size_bytes) {
      continue;
    }
    // Con otro nombre hasta que esté entera: el disco se puede desconectar a medias.
    let part = dest.join(format!("{}.part", b.file_name));
    let done = std::fs::copy(&b.path, &part).and_then(|_| std::fs::File::open(&part)?.sync_all()).and_then(|_| std::fs::rename(&part, &to));
    done.map_err(|e| {
      let _ = std::fs::remove_file(&part);
      format!("No se pudo copiar {}: {e}", b.file_name)
    })?;
    copied += 1;
  }
  if let Some(keep) = keep {
    for world in wanted.keys() {
      let mut own: Vec<_> = worlds::backups_in(dest).into_iter().filter(|b| b.auto && b.world == *world).collect();
      // El nombre lleva la fecha; la del archivo puede cambiar al copiarlo.
      own.sort_by(|a, b| b.file_name.cmp(&a.file_name));
      for old in own.into_iter().skip(keep.max(1)) {
        let _ = std::fs::remove_file(old.path);
      }
    }
  }
  Ok(copied)
}

fn check(root: &Path, dir: &Path) -> Result<()> {
  if !dir.is_dir() {
    return Err(format!("No se encuentra «{}». ¿Está conectado el disco?", dir.display()));
  }
  let real = |p: &Path| dunce::canonicalize(p).unwrap_or_else(|_| p.to_path_buf());
  if real(dir).starts_with(real(root)) {
    return Err("Elige una carpeta fuera de la de Metta: si se estropea, se perderían las dos copias.".into());
  }
  if !crate::checkup::writable(dir) {
    return Err("No se puede escribir en esa carpeta.".into());
  }
  Ok(())
}

/// Lleva a la otra carpeta las copias de mundos de una instancia.
#[tauri::command(async)]
pub fn backups_mirror(state: State<'_, AppState>, instance_path: String) -> Result<Mirrored> {
  let setting = |k: &str| state.db.setting_get(k).ok().flatten().filter(|v| !v.trim().is_empty());
  let Some(dir) = setting(SETTING).map(PathBuf::from) else { return Ok(Mirrored::default()) };
  let root = launcher_root_path(&state.db);
  check(&root, &dir)?;
  let row = db::instances_list(&state.db)?.into_iter().find(|r| r.instance_path == instance_path).ok_or("Esa instancia ya no existe.")?;
  let backups = worlds::list_backups(&root, &resolve_under_launcher_root(&state.db, &instance_path)?);
  if backups.is_empty() {
    return Ok(Mirrored { enabled: true, copied: 0 });
  }
  let keep = (setting("autoBackupWorlds").as_deref() == Some("true")).then(|| setting("autoBackupKeep").and_then(|v| v.parse().ok()).unwrap_or(5));
  let copied = sync(&folder(&dir.join(FOLDER), &row.name, &row.id), &backups, keep)?;
  Ok(Mirrored { enabled: true, copied })
}

/// Comprueba una carpeta antes de elegirla.
#[tauri::command(async)]
pub fn backups_mirror_check(state: State<'_, AppState>, dir: String) -> Result<()> {
  check(&launcher_root_path(&state.db), Path::new(&dir))
}

#[cfg(test)]
mod tests {
  use super::*;

  fn temp() -> PathBuf {
    let dir = std::env::temp_dir().join(format!("metta-espejo-{}", uuid::Uuid::new_v4()));
    std::fs::create_dir_all(dir.join("copias")).unwrap();
    dir
  }

  #[test]
  fn copies_what_is_missing_and_keeps_the_newest() {
    let root = temp();
    let (src, dest) = (root.join("copias"), root.join("usb/Mi mundo"));
    for (n, day) in ["20260101", "20260102", "20260103"].iter().enumerate() {
      std::fs::write(src.join(format!("Casa_{day}-100000a.zip")), vec![0u8; n + 1]).unwrap();
    }
    std::fs::write(src.join("Otro_20250101-100000.zip"), "x").unwrap();
    let list = || {
      let mut l = worlds::backups_in(&src);
      l.sort_by(|a, b| b.file_name.cmp(&a.file_name));
      l
    };
    let names = || {
      let mut n: Vec<_> = std::fs::read_dir(&dest).unwrap().flatten().map(|e| e.file_name().to_string_lossy().to_string()).collect();
      n.sort();
      n
    };
    assert_eq!(sync(&dest, &list(), Some(2)).unwrap(), 3);
    assert_eq!(names(), ["Casa_20260102-100000a.zip", "Casa_20260103-100000a.zip", "Otro_20250101-100000.zip"]);
    assert_eq!(sync(&dest, &list(), Some(2)).unwrap(), 0);
    // Una copia a medias se repite.
    std::fs::write(dest.join("Casa_20260103-100000a.zip"), "").unwrap();
    assert_eq!(sync(&dest, &list(), Some(2)).unwrap(), 1);
    std::fs::write(src.join("Casa_20260104-100000a.zip"), "nueva").unwrap();
    std::fs::write(dest.join("Casa_fotos.zip"), "del usuario").unwrap();
    assert_eq!(sync(&dest, &list(), Some(2)).unwrap(), 1);
    assert_eq!(names(), ["Casa_20260103-100000a.zip", "Casa_20260104-100000a.zip", "Casa_fotos.zip", "Otro_20250101-100000.zip"]);
    // Las hechas a mano ni cuentan ni se borran.
    std::fs::write(src.join("Casa_20250601-100000.zip"), "a mano").unwrap();
    assert_eq!(sync(&dest, &list(), Some(2)).unwrap(), 1);
    assert_eq!(names().iter().filter(|n| n.starts_with("Casa_2")).count(), 3);
    // Sin límite no se borra nada.
    assert_eq!(sync(&dest, &list(), None).unwrap(), 2);
    std::fs::remove_dir_all(root).unwrap();
  }

  #[test]
  fn the_folder_survives_a_new_name() {
    let root = temp();
    let first = folder(&root, "Con: amigos", "abcdef123456");
    assert_eq!(first, root.join("Con  amigos (abcdef12)"));
    std::fs::create_dir(&first).unwrap();
    assert_eq!(folder(&root, "Otro nombre", "abcdef123456"), first);
    assert!(check(&root, &root.join("copias")).unwrap_err().contains("fuera"));
    assert!(check(&root.join("copias"), &root.join("no")).unwrap_err().contains("conectado"));
    assert!(check(&root.join("copias"), &root).is_ok());
    std::fs::remove_dir_all(root).unwrap();
  }
}
