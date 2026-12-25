//! Copias de seguridad de un servidor, también con gente jugando.

use super::{process, properties};
use crate::{paths, trash};
use serde::Serialize;
use std::path::{Path, PathBuf};
use std::time::{Duration, Instant};

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct HostBackup {
  pub file_name: String,
  pub created_at: String,
  pub size_bytes: u64,
  pub automatic: bool,
}

pub fn dir(root: &Path, id: &str) -> PathBuf {
  root.join("backups/servers").join(id)
}

/// Carpeta del mundo según los ajustes.
pub fn level(server: &Path) -> String {
  properties::read(server)
    .get("level-name")
    .map(|n| n.trim().to_string())
    .filter(|n| paths::safe_relative(server, n).is_ok())
    .unwrap_or_else(|| "world".into())
}

/// Lo que se guarda: los mundos (Paper los separa en tres carpetas) y los permisos.
fn parts(server: &Path) -> Vec<String> {
  let level = level(server);
  [level.clone(), format!("{level}_nether"), format!("{level}_the_end")]
    .into_iter()
    .chain(
      ["server.properties", "ops.json", "whitelist.json", "banned-players.json", "banned-ips.json", "server-icon.png"]
        .map(String::from),
    )
    .filter(|p| server.join(p).exists())
    .collect()
}

/// Mientras vive, el servidor no escribe en el mundo. Al soltarlo vuelve a guardar solo,
/// aunque la copia haya fallado a mitad.
struct Paused<'a>(&'a str);

impl<'a> Paused<'a> {
  fn new(id: &'a str) -> Result<Self, String> {
    let before = process::saves(id);
    process::send(id, "save-off")?;
    let guard = Paused(id);
    process::send(id, "save-all flush")?;
    let started = Instant::now();
    while process::saves(id) == before {
      if !process::is_on(id) {
        return Err("El servidor se apagó durante la copia.".into());
      }
      if started.elapsed() > Duration::from_secs(60) {
        return Err("El servidor no terminó de guardar el mundo; no se hizo la copia.".into());
      }
      std::thread::sleep(Duration::from_millis(100));
    }
    Ok(guard)
  }
}

impl Drop for Paused<'_> {
  fn drop(&mut self) {
    let _ = process::send(self.0, "save-on");
  }
}

pub fn create(root: &Path, id: &str, server: &Path, automatic: bool) -> Result<HostBackup, String> {
  let world = level(server);
  if !server.join(&world).is_dir() {
    return Err("Todavía no hay mundo que copiar: enciende el servidor una vez.".into());
  }
  let folder = dir(root, id);
  std::fs::create_dir_all(&folder).map_err(|e| e.to_string())?;
  let phase = process::state(id).phase;
  if matches!(phase, process::Phase::Starting | process::Phase::Stopping) {
    return Err("Espera a que el servidor termine de encenderse o apagarse.".into());
  }
  let _paused = if phase == process::Phase::Running { Some(Paused::new(id)?) } else { None };
  let stamp = chrono::Local::now().format("%Y-%m-%d_%H-%M-%S");
  let dest = paths_free(&folder, &format!("{stamp}{}", if automatic { "_auto" } else { "" }));
  let tmp = dest.with_extension("part");
  let result = (|| {
    let file = std::fs::File::create(&tmp).map_err(|e| e.to_string())?;
    let mut zip = zip::ZipWriter::new(std::io::BufWriter::new(file));
    for part in parts(server) {
      let path = server.join(&part);
      if path.is_dir() {
        paths::zip_dir(&mut zip, &path, &format!("{part}/"), &["session.lock"])?;
      } else {
        paths::zip_file(&mut zip, &path, &part)?;
      }
    }
    let mut inner = zip.finish().map_err(|e| e.to_string())?;
    std::io::Write::flush(&mut inner).map_err(|e| e.to_string())?;
    drop(inner);
    std::fs::rename(&tmp, &dest).map_err(|e| e.to_string())
  })();
  if let Err(e) = result {
    let _ = std::fs::remove_file(&tmp);
    return Err(format!("No se pudo hacer la copia: {e}"));
  }
  read(&dest).ok_or_else(|| "La copia desapareció al terminar.".into())
}

fn paths_free(folder: &Path, stem: &str) -> PathBuf {
  (0..)
    .map(|n| folder.join(if n == 0 { format!("{stem}.zip") } else { format!("{stem}-{n}.zip") }))
    .find(|p| !p.exists())
    .expect("siempre hay un nombre libre")
}

fn read(path: &Path) -> Option<HostBackup> {
  let meta = path.metadata().ok()?;
  let file_name = path.file_name()?.to_string_lossy().to_string();
  if !meta.is_file() || !file_name.ends_with(".zip") {
    return None;
  }
  let created: chrono::DateTime<chrono::Utc> = meta.modified().ok()?.into();
  Some(HostBackup {
    automatic: file_name.contains("_auto"),
    file_name,
    created_at: created.to_rfc3339(),
    size_bytes: meta.len(),
  })
}

pub fn list(root: &Path, id: &str) -> Vec<HostBackup> {
  let mut out: Vec<HostBackup> =
    std::fs::read_dir(dir(root, id)).into_iter().flatten().flatten().filter_map(|e| read(&e.path())).collect();
  // El nombre lleva la fecha: ordena igual aunque se hayan movido los archivos.
  out.sort_by(|a, b| b.file_name.cmp(&a.file_name));
  out
}

fn file(root: &Path, id: &str, name: &str) -> Result<PathBuf, String> {
  let path = dir(root, id).join(crate::worlds::safe_folder(name)?);
  path.is_file().then_some(path).ok_or_else(|| "Esa copia ya no existe.".into())
}

pub fn delete(root: &Path, id: &str, name: &str) -> Result<(), String> {
  trash::move_to_trash(root, &file(root, id, name)?, "backup")
}

/// Borra las automáticas que pasan de `keep`; las hechas a mano no se tocan nunca.
pub fn prune(root: &Path, id: &str, keep: usize) {
  for old in list(root, id).into_iter().filter(|b| b.automatic).skip(keep.max(1)) {
    let _ = std::fs::remove_file(dir(root, id).join(old.file_name));
  }
}

/// Vuelve a la copia. El mundo actual va a la papelera: se puede deshacer.
pub fn restore(root: &Path, id: &str, server: &Path, name: &str) -> Result<(), String> {
  let source = file(root, id, name)?;
  if process::is_on(id) {
    return Err("Apaga el servidor antes de restaurar una copia.".into());
  }
  let staging = server.join(format!(".restaurando-{}", uuid::Uuid::new_v4().as_simple()));
  let result = (|| {
    let raw = std::fs::File::open(&source).map_err(|e| e.to_string())?;
    let mut zip = zip::ZipArchive::new(std::io::BufReader::new(raw)).map_err(|_| "La copia está dañada.".to_string())?;
    paths::unzip_prefix(&mut zip, "", &staging)?;
    let restored = level(&staging);
    if !staging.join(&restored).is_dir() {
      return Err("La copia no contiene ningún mundo.".to_string());
    }
    // Hasta aquí no se ha tocado nada del servidor.
    for part in parts(server) {
      let path = server.join(&part);
      if path.is_dir() {
        trash::move_to_trash(root, &path, "world")?;
      }
    }
    for entry in std::fs::read_dir(&staging).map_err(|e| e.to_string())?.flatten() {
      std::fs::rename(entry.path(), server.join(entry.file_name())).map_err(|e| e.to_string())?;
    }
    Ok(())
  })();
  let _ = std::fs::remove_dir_all(&staging);
  result
}

#[cfg(test)]
mod tests {
  use super::*;

  fn setup() -> (PathBuf, PathBuf) {
    let root = std::env::temp_dir().join(format!("metta-hostbak-{}", uuid::Uuid::new_v4()));
    let server = root.join("servers/s1");
    for (file, text) in [("world/level.dat", "uno"), ("world/region/r.0.0.mca", "x"), ("world_nether/a", "n")] {
      let p = server.join(file);
      std::fs::create_dir_all(p.parent().unwrap()).unwrap();
      std::fs::write(p, text).unwrap();
    }
    std::fs::write(server.join("server.properties"), "level-name=world\nmotd=antes\n").unwrap();
    std::fs::write(server.join("server.jar"), "grande").unwrap();
    (root, server)
  }

  #[test]
  fn round_trip_keeps_the_replaced_world_in_the_trash() {
    let (root, server) = setup();
    let b = create(&root, "s1", &server, false).unwrap();
    std::fs::write(server.join("world/level.dat"), "dos").unwrap();
    std::fs::write(server.join("server.properties"), "level-name=world\nmotd=después\n").unwrap();
    restore(&root, "s1", &server, &b.file_name).unwrap();
    assert_eq!(std::fs::read_to_string(server.join("world/level.dat")).unwrap(), "uno");
    assert_eq!(properties::read(&server)["motd"], "antes");
    assert!(server.join("server.jar").exists() && server.join("world_nether/a").exists());
    assert_eq!(trash::list(&root).len(), 2);
    assert!(!std::fs::read_dir(&server).unwrap().flatten().any(|e| e.file_name().to_string_lossy().starts_with(".rest")));
    std::fs::remove_dir_all(root).unwrap();
  }

  #[test]
  fn a_broken_backup_changes_nothing() {
    let (root, server) = setup();
    std::fs::create_dir_all(dir(&root, "s1")).unwrap();
    std::fs::write(dir(&root, "s1").join("mala.zip"), "no es un zip").unwrap();
    assert!(restore(&root, "s1", &server, "mala.zip").is_err());
    assert!(restore(&root, "s1", &server, "../../servers/s1/server.jar").is_err());
    assert_eq!(std::fs::read_to_string(server.join("world/level.dat")).unwrap(), "uno");
    std::fs::remove_dir_all(root).unwrap();
  }

  #[test]
  fn pruning_only_removes_old_automatic_copies() {
    let (root, server) = setup();
    create(&root, "s1", &server, false).unwrap();
    for _ in 0..4 {
      create(&root, "s1", &server, true).unwrap();
    }
    prune(&root, "s1", 2);
    let left = list(&root, "s1");
    assert_eq!((left.len(), left.iter().filter(|b| b.automatic).count()), (3, 2));
    std::fs::remove_dir_all(root).unwrap();
  }
}
