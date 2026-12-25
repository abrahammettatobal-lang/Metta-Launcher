//! Mundos de cada instancia: información, copias, papelera, datapacks y traslados.

use crate::nbt::{Document, Tag};
use crate::paths;
use serde::Serialize;
use std::path::{Path, PathBuf};

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct WorldInfo {
  pub folder: String,
  pub name: String,
  pub path: String,
  pub icon_path: Option<String>,
  pub size_bytes: u64,
  pub last_played: Option<i64>,
  pub game_mode: Option<String>,
  pub difficulty: Option<String>,
  pub hardcore: bool,
  pub cheats: bool,
  pub version: Option<String>,
  /// Como texto: JavaScript pierde precisión con enteros de 64 bits.
  pub seed: Option<String>,
  pub days_played: Option<i64>,
  pub datapack_count: u32,
  /// `level.dat` ausente o dañado; se ofrece recuperar `level.dat_old`.
  pub damaged: bool,
  pub recoverable: bool,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct DatapackInfo {
  pub file_name: String,
  pub description: Option<String>,
  pub pack_format: Option<i64>,
  pub enabled: bool,
  pub size_bytes: u64,
  pub is_folder: bool,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct WorldBackup {
  pub path: String,
  pub file_name: String,
  pub world: String,
  pub size_bytes: u64,
  pub created_at: String,
  /// La hizo Metta sola antes de jugar.
  pub auto: bool,
}

fn game_mode(id: i64) -> &'static str {
  match id {
    0 => "Supervivencia",
    1 => "Creativo",
    2 => "Aventura",
    3 => "Espectador",
    _ => "Desconocido",
  }
}

fn difficulty(id: i64) -> &'static str {
  match id {
    0 => "Pacífico",
    1 => "Fácil",
    2 => "Normal",
    3 => "Difícil",
    _ => "Desconocida",
  }
}

/// Nombre de carpeta de un solo nivel, sin rutas ni caracteres reservados.
pub fn safe_folder(name: &str) -> Result<&str, String> {
  let bad = name.is_empty()
    || name == "."
    || name == ".."
    || name.contains(['/', '\\', ':', '\0'])
    || name.ends_with([' ', '.']);
  if bad {
    return Err(format!("Nombre de carpeta no válido: «{name}»"));
  }
  Ok(name)
}

/// Convierte un nombre visible en uno válido como carpeta en cualquier sistema.
pub fn folder_from_name(name: &str) -> String {
  let clean: String = name
    .trim()
    .chars()
    .map(|c| if c.is_control() || "<>:\"/\\|?*".contains(c) { '_' } else { c })
    .take(60)
    .collect();
  let clean = clean.trim_end_matches([' ', '.']).to_string();
  if clean.is_empty() {
    "Mundo".into()
  } else {
    clean
  }
}

/// Primera ruta libre: `Mundo`, `Mundo (2)`, `Mundo (3)`…
pub fn free_path(parent: &Path, name: &str) -> PathBuf {
  let first = parent.join(name);
  if !first.exists() {
    return first;
  }
  (2..)
    .map(|n| parent.join(format!("{name} ({n})")))
    .find(|p| !p.exists())
    .expect("siempre hay un número libre")
}

pub fn world_dir(instance: &Path, folder: &str) -> Result<PathBuf, String> {
  let dir = instance.join("saves").join(safe_folder(folder)?);
  if !dir.is_dir() {
    return Err(format!("El mundo «{folder}» no existe."));
  }
  Ok(dir)
}

fn describe(dir: &Path) -> WorldInfo {
  let folder = dir.file_name().unwrap_or_default().to_string_lossy().to_string();
  let icon = dir.join("icon.png");
  let doc = Document::read_file(&dir.join("level.dat"));
  let old_ok = dir.join("level.dat_old").is_file();
  let mut info = WorldInfo {
    name: folder.clone(),
    folder,
    path: dir.to_string_lossy().to_string(),
    icon_path: icon.is_file().then(|| icon.to_string_lossy().to_string()),
    size_bytes: paths::dir_size(dir),
    last_played: None,
    game_mode: None,
    difficulty: None,
    hardcore: false,
    cheats: false,
    version: None,
    seed: None,
    days_played: None,
    datapack_count: datapacks_in(dir).len() as u32,
    damaged: doc.is_err(),
    recoverable: doc.is_err() && old_ok,
  };
  let Ok(doc) = doc else { return info };
  let Some(data) = doc.root.get("Data").and_then(Tag::as_compound) else {
    info.damaged = true;
    info.recoverable = old_ok;
    return info;
  };
  if let Some(name) = data.get("LevelName").and_then(Tag::as_str).filter(|s| !s.is_empty()) {
    info.name = name.to_string();
  }
  info.last_played = data.get("LastPlayed").and_then(Tag::as_i64).filter(|v| *v > 0);
  info.game_mode = data.get("GameType").and_then(Tag::as_i64).map(|v| game_mode(v).into());
  // Las versiones recientes agrupan dificultad y hardcore en `difficulty_settings`.
  let grouped = data.get("difficulty_settings").and_then(Tag::as_compound);
  info.difficulty = data
    .get("Difficulty")
    .and_then(Tag::as_i64)
    .map(|v| difficulty(v).to_string())
    .or_else(|| {
      let id = grouped?.get("difficulty")?.as_str()?;
      Some(
        match id {
          "peaceful" => "Pacífico",
          "easy" => "Fácil",
          "normal" => "Normal",
          "hard" => "Difícil",
          other => other,
        }
        .to_string(),
      )
    });
  info.hardcore = data
    .get("hardcore")
    .or_else(|| grouped.and_then(|g| g.get("hardcore")))
    .and_then(Tag::as_bool)
    .unwrap_or(false);
  info.cheats = data.get("allowCommands").and_then(Tag::as_bool).unwrap_or(false);
  info.version = data
    .get("Version")
    .and_then(Tag::as_compound)
    .and_then(|v| v.get("Name"))
    .and_then(Tag::as_str)
    .map(String::from);
  info.seed = seed(dir, data).map(|v| v.to_string());
  info.days_played = data.get("Time").and_then(Tag::as_i64).map(|t| t / 24_000);
  info
}

pub fn seed(dir: &Path, data: &crate::nbt::Compound) -> Option<i64> {
  data
    .get("WorldGenSettings")
    .and_then(Tag::as_compound)
    .and_then(|w| w.get("seed"))
    .or_else(|| data.get("RandomSeed"))
    .and_then(Tag::as_i64)
    // Desde la 26.x la generación del mundo tiene su propio archivo.
    .or_else(|| {
      let file = Document::read_file(&dir.join("data/minecraft/world_gen_settings.dat")).ok()?;
      file.root.path(&["data", "seed"]).and_then(Tag::as_i64)
    })
}

pub fn list(instance: &Path) -> Result<Vec<WorldInfo>, String> {
  let saves = instance.join("saves");
  if !saves.is_dir() {
    return Ok(Vec::new());
  }
  let mut out: Vec<WorldInfo> = std::fs::read_dir(&saves)
    .map_err(|e| e.to_string())?
    .flatten()
    .map(|e| e.path())
    .filter(|p| p.is_dir() && (p.join("level.dat").exists() || p.join("level.dat_old").exists()))
    .map(|p| describe(&p))
    .collect();
  out.sort_by(|a, b| b.last_played.cmp(&a.last_played).then(a.name.cmp(&b.name)));
  Ok(out)
}

pub fn rename(instance: &Path, folder: &str, name: &str) -> Result<(), String> {
  let name = name.trim();
  if name.is_empty() {
    return Err("El mundo necesita un nombre.".into());
  }
  let level = world_dir(instance, folder)?.join("level.dat");
  let mut doc = Document::read_file(&level)?;
  let data = doc
    .root
    .get_mut("Data")
    .and_then(Tag::as_compound_mut)
    .ok_or("level.dat no tiene la sección Data.")?;
  data.set("LevelName", Tag::String(name.to_string()));
  doc.write_file(&level, true)
}

fn level_name(dir: &Path) -> Option<String> {
  Some(Document::read_file(&dir.join("level.dat")).ok()?.root.path(&["Data", "LevelName"])?.as_str()?.to_string())
}

/// Dos mundos con el mismo nombre no se distinguen en el juego: al recién
/// llegado se le añade un número. Si no se puede, se queda como estaba.
fn distinguish(dest: &Path) {
  let (Some(name), Some(saves)) = (level_name(dest), dest.parent()) else { return };
  let others: Vec<String> = std::fs::read_dir(saves).into_iter().flatten().flatten().map(|e| e.path()).filter(|p| p != dest).filter_map(|p| level_name(&p)).collect();
  if !others.contains(&name) {
    return;
  }
  let free = (2..).map(|n| format!("{name} ({n})")).find(|n| !others.contains(n)).expect("siempre hay un número libre");
  if let (Some(instance), Some(folder)) = (saves.parent(), dest.file_name()) {
    if let Err(e) = rename(instance, &folder.to_string_lossy(), &free) {
      eprintln!("No se pudo cambiar el nombre de la copia: {e}");
    }
  }
}

/// Recupera un mundo cuyo `level.dat` se dañó usando la copia que guarda Minecraft.
pub fn recover(instance: &Path, folder: &str) -> Result<(), String> {
  let dir = world_dir(instance, folder)?;
  let old = dir.join("level.dat_old");
  Document::read_file(&old).map_err(|e| format!("La copia level.dat_old tampoco es válida: {e}"))?;
  let level = dir.join("level.dat");
  if level.exists() {
    std::fs::rename(&level, dir.join("level.dat_damaged")).map_err(|e| e.to_string())?;
  }
  std::fs::copy(&old, &level).map(|_| ()).map_err(|e| e.to_string())
}

/// Copia un mundo dentro de la misma instancia o a otra.
pub fn copy(from: &Path, folder: &str, to: &Path) -> Result<String, String> {
  let src = world_dir(from, folder)?;
  let saves = to.join("saves");
  std::fs::create_dir_all(&saves).map_err(|e| e.to_string())?;
  let dest = free_path(&saves, folder);
  let staging = free_path(&saves, &format!(".copiando-{folder}"));
  let result = paths::copy_tree(&src, &staging)
    .and_then(|_| std::fs::rename(&staging, &dest).map_err(|e| e.to_string()));
  if let Err(e) = result {
    let _ = std::fs::remove_dir_all(&staging);
    return Err(e);
  }
  // Minecraft bloquea el mundo con este archivo; la copia necesita el suyo.
  let _ = std::fs::remove_file(dest.join("session.lock"));
  distinguish(&dest);
  Ok(dest.file_name().unwrap_or_default().to_string_lossy().to_string())
}

fn backups_dir(root: &Path, instance: &Path) -> PathBuf {
  let id = instance.file_name().unwrap_or_default();
  root.join("backups/worlds").join(id)
}

/// Copia hecha a mano: se queda hasta que la persona la borre.
pub fn backup(root: &Path, instance: &Path, folder: &str) -> Result<WorldBackup, String> {
  backup_as(root, instance, folder, "")
}

/// Copia hecha sola antes de jugar: solo se guardan las últimas.
pub fn auto_backup(root: &Path, instance: &Path, folder: &str) -> Result<WorldBackup, String> {
  backup_as(root, instance, folder, AUTO)
}

const AUTO: &str = "a";

fn backup_as(root: &Path, instance: &Path, folder: &str, mark: &str) -> Result<WorldBackup, String> {
  let src = world_dir(instance, folder)?;
  let dir = backups_dir(root, instance);
  std::fs::create_dir_all(&dir).map_err(|e| e.to_string())?;
  let stamp = chrono::Local::now().format("%Y%m%d-%H%M%S");
  let dest = dir.join(format!("{folder}_{stamp}{mark}.zip"));
  paths::zip_tree(&src, &dest, folder, &["session.lock"])?;
  backup_entry(&dest).ok_or_else(|| "No se pudo leer la copia creada.".into())
}

fn backup_entry(path: &Path) -> Option<WorldBackup> {
  let file_name = path.file_name()?.to_string_lossy().to_string();
  let stem = file_name.strip_suffix(".zip")?;
  let meta = path.metadata().ok()?;
  let modified: chrono::DateTime<chrono::Utc> = meta.modified().ok()?.into();
  Some(WorldBackup {
    path: path.to_string_lossy().to_string(),
    world: stem.rsplit_once('_').map(|(w, _)| w).unwrap_or(stem).to_string(),
    size_bytes: meta.len(),
    created_at: modified.to_rfc3339(),
    auto: stem.ends_with(AUTO) && stamped(&file_name),
    file_name,
  })
}

/// Las copias que hay en una carpeta: `mundo_20260101-120000.zip`. Lo demás no es de Metta.
pub fn backups_in(dir: &Path) -> Vec<WorldBackup> {
  std::fs::read_dir(dir).into_iter().flatten().flatten().filter_map(|e| backup_entry(&e.path())).filter(|b| stamped(&b.file_name)).collect()
}

fn stamped(file: &str) -> bool {
  let stamp = file.strip_suffix(".zip").and_then(|s| s.rsplit_once('_')).map_or("", |(_, s)| s);
  let stamp = stamp.strip_suffix(AUTO).unwrap_or(stamp);
  stamp.len() == 15 && stamp.char_indices().all(|(i, c)| if i == 8 { c == '-' } else { c.is_ascii_digit() })
}

pub fn list_backups(root: &Path, instance: &Path) -> Vec<WorldBackup> {
  let mut out: Vec<WorldBackup> = std::fs::read_dir(backups_dir(root, instance))
    .into_iter()
    .flatten()
    .flatten()
    .filter_map(|e| backup_entry(&e.path()))
    .collect();
  out.sort_by(|a, b| b.created_at.cmp(&a.created_at));
  out
}

fn backup_file(root: &Path, instance: &Path, file_name: &str) -> Result<PathBuf, String> {
  let path = backups_dir(root, instance).join(safe_folder(file_name)?);
  if !path.is_file() {
    return Err("La copia de seguridad ya no existe.".into());
  }
  Ok(path)
}

/// Restaura junto al mundo actual, nunca encima: el jugador decide cuál conservar.
pub fn restore_backup(root: &Path, instance: &Path, file_name: &str) -> Result<String, String> {
  import_zip(instance, &backup_file(root, instance, file_name)?)
}

pub fn delete_backup(root: &Path, instance: &Path, file_name: &str) -> Result<(), String> {
  crate::trash::move_to_trash(root, &backup_file(root, instance, file_name)?, "backup")
}

/// Conserva solo las `keep` copias automáticas más recientes de un mundo.
pub fn prune_backups(root: &Path, instance: &Path, world: &str, keep: usize) -> Result<u32, String> {
  let mut removed = 0;
  for old in list_backups(root, instance)
    .into_iter()
    .filter(|b| b.auto && b.world == world)
    .skip(keep.max(1))
  {
    std::fs::remove_file(&old.path).map_err(|e| e.to_string())?;
    removed += 1;
  }
  Ok(removed)
}

/// Importa un mundo comprimido, esté `level.dat` en la raíz o dentro de una carpeta.
pub fn import_zip(instance: &Path, zip_path: &Path) -> Result<String, String> {
  let file = std::fs::File::open(zip_path).map_err(|e| e.to_string())?;
  let mut archive =
    zip::ZipArchive::new(std::io::BufReader::new(file)).map_err(|e| format!("ZIP no válido: {e}"))?;
  let level = archive
    .file_names()
    .filter(|n| n.rsplit('/').next() == Some("level.dat"))
    .min_by_key(|n| n.matches('/').count())
    .map(String::from)
    .ok_or("El ZIP no contiene ningún mundo (falta level.dat).")?;
  let prefix = level.trim_end_matches("level.dat").to_string();
  let name = prefix
    .trim_end_matches('/')
    .rsplit('/')
    .next()
    .filter(|s| !s.is_empty())
    .map(String::from)
    .unwrap_or_else(|| zip_path.file_stem().unwrap_or_default().to_string_lossy().to_string());
  let saves = instance.join("saves");
  std::fs::create_dir_all(&saves).map_err(|e| e.to_string())?;
  let dest = free_path(&saves, &folder_from_name(&name));
  if let Err(e) = paths::unzip_prefix(&mut archive, &prefix, &dest) {
    let _ = std::fs::remove_dir_all(&dest);
    return Err(e);
  }
  let _ = std::fs::remove_file(dest.join("session.lock"));
  distinguish(&dest);
  Ok(dest.file_name().unwrap_or_default().to_string_lossy().to_string())
}

pub fn export_zip(instance: &Path, folder: &str, dest: &Path) -> Result<(), String> {
  paths::zip_tree(&world_dir(instance, folder)?, dest, folder, &["session.lock"])
}

pub fn delete(root: &Path, instance: &Path, folder: &str) -> Result<(), String> {
  crate::trash::move_to_trash(root, &world_dir(instance, folder)?, "world")
}

fn datapacks_in(world: &Path) -> Vec<PathBuf> {
  std::fs::read_dir(world.join("datapacks"))
    .into_iter()
    .flatten()
    .flatten()
    .map(|e| e.path())
    .filter(|p| {
      let name = p.file_name().unwrap_or_default().to_string_lossy().to_lowercase();
      p.is_dir() || name.ends_with(".zip") || name.ends_with(".zip.disabled")
    })
    .collect()
}

pub fn datapacks(instance: &Path, folder: &str) -> Result<Vec<DatapackInfo>, String> {
  let mut out: Vec<DatapackInfo> = datapacks_in(&world_dir(instance, folder)?)
    .into_iter()
    .map(|p| {
      let meta = crate::packs::read_pack_meta(&p);
      let file_name = p.file_name().unwrap_or_default().to_string_lossy().to_string();
      DatapackInfo {
        enabled: !file_name.ends_with(".disabled"),
        description: meta.description,
        pack_format: meta.pack_format,
        size_bytes: if p.is_dir() { paths::dir_size(&p) } else { p.metadata().map(|m| m.len()).unwrap_or(0) },
        is_folder: p.is_dir(),
        file_name,
      }
    })
    .collect();
  out.sort_by_key(|d| d.file_name.to_lowercase());
  Ok(out)
}

pub fn add_datapack(instance: &Path, folder: &str, source: &Path) -> Result<(), String> {
  if crate::packs::read_pack_meta(source).pack_format.is_none() {
    return Err("El archivo no es un datapack (falta pack.mcmeta).".into());
  }
  let dir = world_dir(instance, folder)?.join("datapacks");
  std::fs::create_dir_all(&dir).map_err(|e| e.to_string())?;
  let name = source.file_name().ok_or("Archivo no válido.")?;
  let dest = dir.join(name);
  if dest.exists() {
    return Err("Ese datapack ya está en el mundo.".into());
  }
  if source.is_dir() {
    paths::copy_tree(source, &dest)
  } else {
    std::fs::copy(source, &dest).map(|_| ()).map_err(|e| e.to_string())
  }
}

pub fn remove_datapack(root: &Path, instance: &Path, folder: &str, file_name: &str) -> Result<(), String> {
  let path = world_dir(instance, folder)?.join("datapacks").join(safe_folder(file_name)?);
  if !path.exists() {
    return Err("El datapack ya no existe.".into());
  }
  crate::trash::move_to_trash(root, &path, "datapack")
}

#[cfg(test)]
mod tests {
  use super::*;
  use crate::nbt::Compound;

  struct Tmp(PathBuf);
  impl Tmp {
    fn new() -> Self {
      let p = std::env::temp_dir().join(format!("metta-worlds-{}", uuid::Uuid::new_v4()));
      std::fs::create_dir_all(p.join("instances/a/saves")).unwrap();
      std::fs::create_dir_all(p.join("instances/b")).unwrap();
      Tmp(p)
    }
    fn inst(&self, id: &str) -> PathBuf {
      self.0.join("instances").join(id)
    }
    fn world(&self, folder: &str, name: &str) -> PathBuf {
      let dir = self.inst("a").join("saves").join(folder);
      std::fs::create_dir_all(dir.join("region")).unwrap();
      std::fs::write(dir.join("region/r.0.0.mca"), vec![7u8; 2048]).unwrap();
      std::fs::write(dir.join("session.lock"), b"x").unwrap();
      let mut version = Compound::new();
      version.set("Name", Tag::String("1.21.8".into()));
      let mut gen = Compound::new();
      gen.set("seed", Tag::Long(-9_007_199_254_740_993));
      let mut data = Compound::new();
      data.set("LevelName", Tag::String(name.into()));
      data.set("GameType", Tag::Int(0));
      data.set("Difficulty", Tag::Byte(3));
      data.set("hardcore", Tag::Byte(1));
      data.set("LastPlayed", Tag::Long(1_700_000_000_000));
      data.set("Time", Tag::Long(48_001));
      data.set("Version", Tag::Compound(version));
      data.set("WorldGenSettings", Tag::Compound(gen));
      let mut root = Compound::new();
      root.set("Data", Tag::Compound(data));
      Document { name: String::new(), root }.write_file(&dir.join("level.dat"), true).unwrap();
      dir
    }
  }
  impl Drop for Tmp {
    fn drop(&mut self) {
      let _ = std::fs::remove_dir_all(&self.0);
    }
  }

  #[test]
  fn reads_world_details() {
    let t = Tmp::new();
    t.world("w", "Mi casa");
    let w = &list(&t.inst("a")).unwrap()[0];
    assert_eq!((w.name.as_str(), w.folder.as_str()), ("Mi casa", "w"));
    assert_eq!(w.game_mode.as_deref(), Some("Supervivencia"));
    assert_eq!(w.difficulty.as_deref(), Some("Difícil"));
    assert_eq!(w.seed.as_deref(), Some("-9007199254740993"));
    assert_eq!(w.days_played, Some(2));
    assert!(w.hardcore && !w.damaged && w.size_bytes > 2048);
  }

  #[test]
  fn renames_without_losing_data() {
    let t = Tmp::new();
    t.world("w", "Antes");
    rename(&t.inst("a"), "w", "Después").unwrap();
    let w = &list(&t.inst("a")).unwrap()[0];
    assert_eq!(w.name, "Después");
    assert_eq!(w.version.as_deref(), Some("1.21.8"));
    assert!(rename(&t.inst("a"), "w", "  ").is_err());
  }

  #[test]
  fn copies_get_a_name_of_their_own() {
    let t = Tmp::new();
    t.world("w", "Casa");
    let a = t.inst("a");
    copy(&a, "w", &a).unwrap();
    copy(&a, "w", &a).unwrap();
    let mut names: Vec<String> = list(&a).unwrap().into_iter().map(|w| w.name).collect();
    names.sort();
    assert_eq!(names, ["Casa", "Casa (2)", "Casa (3)"]);
    // En otra instancia no hay con quién confundirlo.
    copy(&a, "w", &t.inst("b")).unwrap();
    assert_eq!(list(&t.inst("b")).unwrap()[0].name, "Casa");
  }

  #[test]
  fn recovers_damaged_level() {
    let t = Tmp::new();
    let dir = t.world("w", "Roto");
    std::fs::copy(dir.join("level.dat"), dir.join("level.dat_old")).unwrap();
    std::fs::write(dir.join("level.dat"), b"basura").unwrap();
    let w = &list(&t.inst("a")).unwrap()[0];
    assert!(w.damaged && w.recoverable);
    recover(&t.inst("a"), "w").unwrap();
    let w = &list(&t.inst("a")).unwrap()[0];
    assert!(!w.damaged);
    assert_eq!(w.name, "Roto");
  }

  #[test]
  fn copies_to_another_instance() {
    let t = Tmp::new();
    t.world("w", "Viajero");
    assert_eq!(copy(&t.inst("a"), "w", &t.inst("b")).unwrap(), "w");
    assert_eq!(copy(&t.inst("a"), "w", &t.inst("a")).unwrap(), "w (2)");
    assert!(!t.inst("b").join("saves/w/session.lock").exists());
    assert_eq!(list(&t.inst("a")).unwrap().len(), 2);
  }

  #[test]
  fn only_automatic_backups_are_pruned() {
    let t = Tmp::new();
    t.world("w", "Uno");
    let mine = backup(&t.0, &t.inst("a"), "w").unwrap();
    let dir = backups_dir(&t.0, &t.inst("a"));
    for day in 1..=4 {
      std::fs::copy(&mine.path, dir.join(format!("w_2026010{day}-100000a.zip"))).unwrap();
    }
    assert_eq!(prune_backups(&t.0, &t.inst("a"), "w", 2).unwrap(), 2);
    let left = list_backups(&t.0, &t.inst("a"));
    assert_eq!((left.len(), left.iter().filter(|b| !b.auto).count()), (3, 1));
    assert!(left.iter().all(|b| b.world == "w"));
  }

  #[test]
  fn backup_restores_next_to_the_original() {
    let t = Tmp::new();
    t.world("w", "Copia");
    let b = backup(&t.0, &t.inst("a"), "w").unwrap();
    assert_eq!(b.world, "w");
    assert_eq!(list_backups(&t.0, &t.inst("a")).len(), 1);
    assert_eq!(restore_backup(&t.0, &t.inst("a"), &b.file_name).unwrap(), "w (2)");
    let restored = t.inst("a").join("saves/w (2)/region/r.0.0.mca");
    assert_eq!(std::fs::read(restored).unwrap(), vec![7u8; 2048]);
  }

  #[test]
  fn delete_is_reversible() {
    let t = Tmp::new();
    t.world("w", "Borrado");
    delete(&t.0, &t.inst("a"), "w").unwrap();
    assert!(list(&t.inst("a")).unwrap().is_empty());
    let trash = crate::trash::list(&t.0);
    assert_eq!(trash.len(), 1);
    crate::trash::restore(&t.0, &trash[0].id).unwrap();
    assert_eq!(list(&t.inst("a")).unwrap()[0].name, "Borrado");
  }

  #[test]
  fn rejects_paths_as_folder_names() {
    for bad in ["", ".", "..", "../x", "a/b", "a\\b", "C:", "x "] {
      assert!(safe_folder(bad).is_err(), "{bad}");
    }
    assert!(safe_folder("Mundo nuevo (2)").is_ok());
    assert_eq!(folder_from_name("  a/b:c?  "), "a_b_c_");
    assert_eq!(folder_from_name("..."), "Mundo");
  }
}
