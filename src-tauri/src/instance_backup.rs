//! Copias de seguridad completas de una instancia.

use crate::paths;
use crate::system::BackupInfo;
use std::path::{Path, PathBuf};

/// Se regeneran solos o solo sirven para esta máquina.
const SKIP: [&str; 7] = ["session.lock", "logs", "crash-reports", "natives", ".launch-cache.json", ".metta-java-args.txt", ".cache"];

fn safe_name(name: &str) -> String {
  let clean: String = name
    .trim()
    .chars()
    .map(|c| if c.is_control() || r#"/\:*?"<>|"#.contains(c) { '_' } else { c })
    .take(80)
    .collect();
  let clean = clean.trim_matches(['.', ' ']).to_string();
  if clean.is_empty() { "copia".into() } else { clean }
}

pub fn create(root: &Path, instance: &Path, name: &str) -> Result<BackupInfo, String> {
  if !instance.is_dir() {
    return Err("La instancia no existe.".into());
  }
  let dir = root.join("backups");
  std::fs::create_dir_all(&dir).map_err(|e| e.to_string())?;
  let now = chrono::Local::now();
  let base = format!("{}-{}", safe_name(name), now.format("%Y%m%d-%H%M%S"));
  let mut dest = dir.join(format!("{base}.zip"));
  for n in 2.. {
    if !dest.exists() {
      break;
    }
    dest = dir.join(format!("{base}-{n}.zip"));
  }
  paths::zip_tree(instance, &dest, "", &SKIP)?;
  Ok(BackupInfo {
    size_bytes: dest.metadata().map(|m| m.len()).unwrap_or(0),
    path: dest.to_string_lossy().to_string(),
    created_at: now.with_timezone(&chrono::Utc).to_rfc3339(),
  })
}

/// Deja la instancia como estaba en la copia. Lo que había va a la papelera.
///
/// Se extrae primero en una carpeta aparte: si el ZIP está dañado, la instancia
/// actual ni se toca.
pub fn restore(root: &Path, instance: &Path, zip_path: &Path) -> Result<(), String> {
  let file = std::fs::File::open(zip_path).map_err(|_| "El archivo de la copia no existe.".to_string())?;
  let mut zip = zip::ZipArchive::new(std::io::BufReader::new(file))
    .map_err(|e| format!("La copia está dañada: {e}"))?;
  let parent = instance.parent().ok_or("Ruta de instancia no válida.")?;
  let staging: PathBuf = parent.join(format!(".restore-{}", uuid::Uuid::new_v4()));
  let result = (|| {
    if paths::unzip_prefix(&mut zip, "", &staging)? == 0 {
      return Err("La copia está vacía.".to_string());
    }
    // La ficha del launcher es la de la instancia de destino, no la de la copia.
    let card = instance.join(crate::instances::META_FILE);
    if card.is_file() {
      std::fs::copy(&card, staging.join(crate::instances::META_FILE)).map_err(|e| e.to_string())?;
    }
    if instance.exists() {
      crate::trash::move_to_trash(root, instance, "instance")?;
    }
    std::fs::rename(&staging, instance).map_err(|e| e.to_string())
  })();
  if result.is_err() {
    let _ = std::fs::remove_dir_all(&staging);
  }
  result
}

#[cfg(test)]
mod tests {
  use super::*;

  fn setup() -> (PathBuf, PathBuf) {
    let root = std::env::temp_dir().join(format!("metta-ib-{}", uuid::Uuid::new_v4()));
    let inst = root.join("instances/a");
    for d in ["mods", "logs", "saves/m"] {
      std::fs::create_dir_all(inst.join(d)).unwrap();
    }
    std::fs::write(inst.join("mods/a.jar"), b"1").unwrap();
    std::fs::write(inst.join("logs/latest.log"), b"x").unwrap();
    std::fs::write(inst.join("servers.dat"), b"s").unwrap();
    (root, inst)
  }

  #[test]
  fn restore_replaces_instead_of_merging() {
    let (root, inst) = setup();
    let info = create(&root, &inst, "Mi/copia").unwrap();
    assert!(info.path.contains("Mi_copia-"));
    std::fs::write(inst.join("mods/nuevo.jar"), b"2").unwrap();
    restore(&root, &inst, Path::new(&info.path)).unwrap();
    assert!(inst.join("mods/a.jar").exists());
    assert!(inst.join("servers.dat").exists());
    assert!(!inst.join("mods/nuevo.jar").exists());
    assert!(!inst.join("logs/latest.log").exists());
    let old = crate::trash::list(&root);
    assert_eq!(old.len(), 1);
    std::fs::remove_dir_all(root).unwrap();
  }

  #[cfg(unix)]
  #[test]
  fn linked_worlds_are_in_the_backup() {
    let (root, inst) = setup();
    let other = root.join("otro-disco/Casa");
    std::fs::create_dir_all(&other).unwrap();
    std::fs::write(other.join("level.dat"), b"casa").unwrap();
    std::fs::write(other.join("session.lock"), b"x").unwrap();
    std::os::unix::fs::symlink(&other, inst.join("saves/Casa")).unwrap();
    std::os::unix::fs::symlink(&inst, inst.join("saves/bucle")).unwrap();
    std::os::unix::fs::symlink(root.join("nada"), inst.join("roto")).unwrap();
    let info = create(&root, &inst, "x").unwrap();
    let zip = zip::ZipArchive::new(std::fs::File::open(&info.path).unwrap()).unwrap();
    let names: Vec<&str> = zip.file_names().collect();
    assert!(names.contains(&"saves/Casa/level.dat"), "{names:?}");
    assert!(!names.iter().any(|n| n.contains("bucle") || n.contains("roto") || n.contains("session.lock")), "{names:?}");
    std::fs::remove_dir_all(root).unwrap();
  }

  #[test]
  fn broken_zip_leaves_instance_alone() {
    let (root, inst) = setup();
    let bad = root.join("malo.zip");
    std::fs::write(&bad, b"no soy un zip").unwrap();
    assert!(restore(&root, &inst, &bad).is_err());
    assert!(inst.join("mods/a.jar").exists());
    assert_eq!(std::fs::read_dir(root.join("instances")).unwrap().count(), 1);
    std::fs::remove_dir_all(root).unwrap();
  }

  #[test]
  fn two_backups_in_the_same_second() {
    let (root, inst) = setup();
    let a = create(&root, &inst, "x").unwrap();
    let b = create(&root, &inst, "x").unwrap();
    assert_ne!(a.path, b.path);
    assert_eq!(safe_name(" ... "), "copia");
    std::fs::remove_dir_all(root).unwrap();
  }
}
