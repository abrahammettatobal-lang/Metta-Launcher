//! Mundos y paquetes de Minecraft Bedrock.
//!
//! El juego guardaba todo en la carpeta de la aplicación de la Store. Desde la 1.21.120
//! usa `%APPDATA%\Minecraft Bedrock\Users\<cuenta>` y deja la antigua sin tocar.

use crate::nbt::{Compound, Tag};
use crate::{launcher_root_path, paths, worlds, AppState};
use serde::Serialize;
use std::io::{Read, Seek};
use std::path::{Path, PathBuf};
use tauri::State;

type Result<T> = std::result::Result<T, String>;
type App<'a> = State<'a, AppState>;

/// Un paquete dentro de otro nunca debería pasar de aquí.
const MAX_INNER: u64 = 1024 * 1024 * 1024;

/// Dónde guarda sus cosas cada edición instalada en este equipo.
#[derive(Debug, Clone, Default)]
pub struct Places {
  /// Carpetas `com.mojang` con mundos: primero las de la versión nueva.
  pub homes: Vec<PathBuf>,
  /// Carpeta `com.mojang` donde van los paquetes.
  pub shared: Option<PathBuf>,
}

impl Places {
  pub fn find(roaming: Option<&Path>, local: Option<&Path>) -> Self {
    let mut out = Places::default();
    if let Some(users) = roaming.map(|r| r.join("Minecraft Bedrock/Users")).filter(|u| u.is_dir()) {
      let mut accounts: Vec<PathBuf> = std::fs::read_dir(&users)
        .into_iter()
        .flatten()
        .flatten()
        .filter(|e| e.file_name() != "Shared")
        .map(|e| e.path().join("games/com.mojang"))
        .filter(|p| p.is_dir())
        .collect();
      // La cuenta usada más recientemente va delante.
      accounts.sort_by_key(|p| std::cmp::Reverse(p.join("minecraftWorlds").metadata().and_then(|m| m.modified()).ok()));
      out.homes.extend(accounts);
      out.shared = Some(users.join("Shared/games/com.mojang"));
    }
    let old = local.map(|l| l.join("Packages").join(crate::bedrock::PACKAGE_FAMILY).join("LocalState/games/com.mojang"));
    if let Some(old) = old.filter(|p| p.is_dir()) {
      out.shared.get_or_insert_with(|| old.clone());
      out.homes.push(old);
    }
    out
  }

  pub fn here() -> Self {
    let var = |k: &str| std::env::var_os(k).map(PathBuf::from);
    if cfg!(windows) { Self::find(var("APPDATA").as_deref(), var("LOCALAPPDATA").as_deref()) } else { Self::default() }
  }

  pub fn folder(&self, kind: &str) -> Result<PathBuf> {
    let missing = || "Abre Minecraft Bedrock una vez para que cree sus carpetas.".to_string();
    let home = self.homes.first();
    let shared = self.shared.as_ref();
    match kind {
      "root" => home.cloned(),
      "worlds" => home.map(|h| h.join("minecraftWorlds")),
      "resourcePacks" => shared.map(|s| s.join("resource_packs")),
      "behaviorPacks" => shared.map(|s| s.join("behavior_packs")),
      "skinPacks" => shared.map(|s| s.join("skin_packs")),
      "screenshots" => home.map(|h| {
        let new = h.join("Screenshots");
        if new.is_dir() { new } else { h.join("screenshots") }
      }),
      other => return Err(format!("Carpeta desconocida: {other}")),
    }
    .ok_or_else(missing)
  }

  /// La ruta viene de la interfaz: tiene que ser uno de los mundos conocidos.
  fn world(&self, path: &str) -> Result<PathBuf> {
    let path = PathBuf::from(path);
    let known = path.is_dir() && self.homes.iter().any(|h| path.parent() == Some(h.join("minecraftWorlds").as_path()));
    if known && path.file_name().is_some() { Ok(path) } else { Err("Ese mundo ya no existe.".into()) }
  }
}

// ─── level.dat: NBT con los bytes al revés que en Java ───────────────────────

struct Little<'a> {
  raw: &'a [u8],
}

impl Little<'_> {
  fn take(&mut self, n: usize) -> Result<&[u8]> {
    if n > self.raw.len() {
      return Err("level.dat está cortado.".into());
    }
    let (a, b) = self.raw.split_at(n);
    self.raw = b;
    Ok(a)
  }

  fn bytes<const N: usize>(&mut self) -> Result<[u8; N]> {
    Ok(self.take(N)?.try_into().unwrap_or([0; N]))
  }

  fn count(&mut self, size: usize) -> Result<usize> {
    let n = i32::from_le_bytes(self.bytes()?).max(0) as usize;
    // Antes de reservar memoria: no puede haber más elementos que bytes.
    if n.saturating_mul(size) > self.raw.len() { Err("level.dat está dañado.".into()) } else { Ok(n) }
  }

  fn text(&mut self) -> Result<String> {
    let n = u16::from_le_bytes(self.bytes()?) as usize;
    Ok(String::from_utf8_lossy(self.take(n)?).into_owned())
  }

  fn tag(&mut self, kind: u8, depth: u8) -> Result<Tag> {
    if depth > 64 {
      return Err("level.dat está dañado.".into());
    }
    Ok(match kind {
      1 => Tag::Byte(self.bytes::<1>()?[0] as i8),
      2 => Tag::Short(i16::from_le_bytes(self.bytes()?)),
      3 => Tag::Int(i32::from_le_bytes(self.bytes()?)),
      4 => Tag::Long(i64::from_le_bytes(self.bytes()?)),
      5 => Tag::Float(f32::from_le_bytes(self.bytes()?)),
      6 => Tag::Double(f64::from_le_bytes(self.bytes()?)),
      7 => {
        let n = self.count(1)?;
        Tag::ByteArray(self.take(n)?.iter().map(|b| *b as i8).collect())
      }
      8 => Tag::String(self.text()?),
      9 => {
        let inner = self.bytes::<1>()?[0];
        let n = self.count(usize::from(inner != 0))?;
        if inner == 0 { Tag::List(Vec::new()) } else { Tag::List((0..n).map(|_| self.tag(inner, depth + 1)).collect::<Result<_>>()?) }
      }
      10 => {
        let mut out = Compound::new();
        loop {
          let kind = self.bytes::<1>()?[0];
          if kind == 0 {
            break Tag::Compound(out);
          }
          let name = self.text()?;
          out.set(&name, self.tag(kind, depth + 1)?);
        }
      }
      11 => {
        let n = self.count(4)?;
        Tag::IntArray((0..n).map(|_| self.bytes().map(i32::from_le_bytes)).collect::<Result<_>>()?)
      }
      12 => {
        let n = self.count(8)?;
        Tag::LongArray((0..n).map(|_| self.bytes().map(i64::from_le_bytes)).collect::<Result<_>>()?)
      }
      _ => return Err("level.dat está dañado.".into()),
    })
  }
}

fn read_level(raw: &[u8]) -> Result<Compound> {
  // Cabecera: versión del formato y longitud, cuatro bytes cada una.
  let mut r = Little { raw: raw.get(8..).ok_or("level.dat está vacío.")? };
  if r.bytes::<1>()?[0] != 10 {
    return Err("level.dat no tiene el formato esperado.".into());
  }
  r.text()?;
  match r.tag(10, 0)? {
    Tag::Compound(c) => Ok(c),
    _ => Err("level.dat no tiene el formato esperado.".into()),
  }
}

// ─── Mundos ──────────────────────────────────────────────────────────────────

#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct BedrockWorld {
  pub path: String,
  pub name: String,
  /// Imagen incrustada: está fuera de la carpeta del launcher.
  pub icon: Option<String>,
  pub size_bytes: u64,
  /// Milisegundos.
  pub last_played: Option<i64>,
  pub game_mode: Option<String>,
  pub difficulty: Option<String>,
  pub version: Option<String>,
  pub seed: Option<String>,
  pub cheats: bool,
  pub damaged: bool,
  pub packs: usize,
}

fn describe(dir: &Path) -> BedrockWorld {
  let level = std::fs::read(dir.join("level.dat"))
    .map_err(|e| e.to_string())
    .and_then(|raw| read_level(&raw))
    .or_else(|_| std::fs::read(dir.join("level.dat_old")).map_err(|e| e.to_string()).and_then(|raw| read_level(&raw)));
  let number = |key: &str| level.as_ref().ok().and_then(|l| l.get(key)).and_then(Tag::as_i64);
  let pick = |key: &str, names: [&str; 4]| number(key).and_then(|v| names.get(v as usize).map(|s| s.to_string()));
  let name = std::fs::read_to_string(dir.join("levelname.txt"))
    .ok()
    .map(|s| s.trim().trim_start_matches('\u{feff}').to_string())
    .filter(|s| !s.is_empty())
    .or_else(|| level.as_ref().ok()?.get("LevelName")?.as_str().map(String::from))
    .unwrap_or_else(|| dir.file_name().unwrap_or_default().to_string_lossy().to_string());
  let version = level.as_ref().ok().and_then(|l| l.get("lastOpenedWithVersion")).and_then(Tag::as_list).map(|v| {
    let mut parts: Vec<String> = v.iter().filter_map(Tag::as_i64).take(4).map(|n| n.to_string()).collect();
    if parts.len() == 4 && parts[3] == "0" {
      parts.pop();
    }
    parts.join(".")
  });
  let icon = [("world_icon.jpeg", "jpeg"), ("world_icon.png", "png")].into_iter().find_map(|(file, kind)| {
    use base64::Engine;
    let raw = std::fs::read(dir.join(file)).ok().filter(|r| r.len() < 4_000_000)?;
    Some(format!("data:image/{kind};base64,{}", base64::engine::general_purpose::STANDARD.encode(raw)))
  });
  let packs = ["world_resource_packs.json", "world_behavior_packs.json"]
    .iter()
    .filter_map(|f| serde_json::from_slice::<Vec<serde_json::Value>>(&std::fs::read(dir.join(f)).ok()?).ok())
    .map(|v| v.len())
    .sum();
  BedrockWorld {
    path: dir.to_string_lossy().to_string(),
    name,
    icon,
    size_bytes: paths::dir_size(dir),
    last_played: number("LastPlayed").filter(|v| *v > 0).map(|s| s * 1000),
    game_mode: pick("GameType", ["Supervivencia", "Creativo", "Aventura", "Espectador"]),
    difficulty: pick("Difficulty", ["Pacífico", "Fácil", "Normal", "Difícil"]),
    version,
    seed: number("RandomSeed").map(|s| s.to_string()),
    cheats: number("commandsEnabled").is_some_and(|v| v != 0),
    damaged: level.is_err(),
    packs,
  }
}

fn list(places: &Places) -> Vec<BedrockWorld> {
  let mut out: Vec<BedrockWorld> = places
    .homes
    .iter()
    .flat_map(|h| std::fs::read_dir(h.join("minecraftWorlds")).into_iter().flatten().flatten())
    .map(|e| e.path())
    .filter(|p| p.join("level.dat").is_file() || p.join("levelname.txt").is_file())
    .map(|p| describe(&p))
    .collect();
  out.sort_by_key(|w| std::cmp::Reverse(w.last_played));
  out
}

/// `.mcworld` es un ZIP con el contenido del mundo en la raíz.
fn export(world: &Path, dest: &Path) -> Result<()> {
  paths::zip_tree(world, dest, "", &["LOCK"]).map_err(|e| {
    let _ = std::fs::remove_file(dest);
    format!("{e}. Si tienes el mundo abierto en Minecraft, ciérralo y vuelve a intentarlo.")
  })
}

#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct BedrockBackup {
  pub file_name: String,
  pub world: String,
  pub size_bytes: u64,
  pub created_at: String,
}

fn backups_dir(root: &Path) -> PathBuf {
  root.join("backups/bedrock")
}

fn backup(root: &Path, world: &Path) -> Result<PathBuf> {
  let name = worlds::folder_from_name(&describe(world).name);
  let stamp = chrono::Local::now().format("%Y%m%d-%H%M%S");
  let dir = backups_dir(root);
  std::fs::create_dir_all(&dir).map_err(|e| e.to_string())?;
  let dest = worlds::free_path(&dir, &format!("{name}_{stamp}.mcworld"));
  export(world, &dest)?;
  Ok(dest)
}

fn backups(root: &Path) -> Vec<BedrockBackup> {
  let mut out: Vec<BedrockBackup> = std::fs::read_dir(backups_dir(root))
    .into_iter()
    .flatten()
    .flatten()
    .filter_map(|e| {
      let file_name = e.file_name().to_string_lossy().to_string();
      let stem = file_name.split(".mcworld").next().filter(|s| s.len() < file_name.len())?;
      let meta = e.metadata().ok()?;
      let created: chrono::DateTime<chrono::Utc> = meta.modified().ok()?.into();
      Some(BedrockBackup {
        world: stem.rsplit_once('_').map_or(stem, |(w, _)| w).to_string(),
        size_bytes: meta.len(),
        created_at: created.to_rfc3339(),
        file_name,
      })
    })
    .collect();
  out.sort_by(|a, b| b.created_at.cmp(&a.created_at));
  out
}

/// Está fuera de la papelera del launcher: antes de borrar se guarda una copia comprobada.
fn delete(root: &Path, world: &Path) -> Result<()> {
  let copy = backup(root, world)?;
  let entries = std::fs::File::open(&copy)
    .map_err(|e| e.to_string())
    .and_then(|f| zip::ZipArchive::new(f).map_err(|e| e.to_string()))
    .map(|z| z.file_names().any(|n| n == "level.dat" || n == "levelname.txt"))?;
  if !entries {
    return Err("La copia de seguridad no salió bien, así que el mundo no se ha borrado.".into());
  }
  std::fs::remove_dir_all(world).map_err(|e| format!("No se pudo borrar del todo: {e}. Tienes una copia guardada."))
}

// ─── Importar ────────────────────────────────────────────────────────────────

#[derive(Debug, Serialize, PartialEq)]
pub struct Imported {
  pub kind: &'static str,
  pub name: String,
}

/// Los `manifest.json` suelen traer comentarios, que JSON no permite.
fn without_comments(text: &str) -> String {
  let mut out = String::with_capacity(text.len());
  let mut chars = text.chars().peekable();
  let mut quoted = false;
  while let Some(c) = chars.next() {
    if quoted {
      out.push(c);
      if c == '\\' {
        out.extend(chars.next());
      } else if c == '"' {
        quoted = false;
      }
    } else if c == '/' && chars.peek() == Some(&'/') {
      while chars.next_if(|n| *n != '\n').is_some() {}
    } else if c == '/' && chars.peek() == Some(&'*') {
      chars.next();
      let mut last = ' ';
      for n in chars.by_ref() {
        if last == '*' && n == '/' {
          break;
        }
        last = n;
      }
    } else {
      quoted = c == '"';
      out.push(c);
    }
  }
  out
}

fn read_entry<R: Read + Seek>(zip: &mut zip::ZipArchive<R>, name: &str, limit: u64) -> Result<Vec<u8>> {
  let file = zip.by_name(name).map_err(|e| e.to_string())?;
  let mut out = Vec::new();
  file.take(limit + 1).read_to_end(&mut out).map_err(|e| e.to_string())?;
  if out.len() as u64 > limit { Err(format!("{name} es demasiado grande.")) } else { Ok(out) }
}

/// Carpeta de destino y nombre según lo que declara el paquete.
fn pack_target(manifest: &[u8]) -> Result<(&'static str, &'static str, String)> {
  let text = without_comments(String::from_utf8_lossy(manifest).trim_start_matches('\u{feff}'));
  let json: serde_json::Value = serde_json::from_str(&text).map_err(|e| format!("El paquete tiene un manifest.json no válido: {e}"))?;
  let kinds: Vec<&str> = json["modules"].as_array().into_iter().flatten().filter_map(|m| m["type"].as_str()).collect();
  let (folder, kind) = if kinds.contains(&"skin_pack") {
    ("skin_packs", "skins")
  } else if kinds.iter().any(|k| ["data", "script", "javascript"].contains(k)) {
    ("behavior_packs", "behavior")
  } else if kinds.contains(&"resources") {
    ("resource_packs", "resource")
  } else {
    return Err("No es un paquete de recursos, de comportamiento ni de aspectos.".into());
  };
  let name = json["header"]["name"].as_str().unwrap_or("");
  // «pack.name» es una clave de traducción, no un nombre.
  Ok((folder, kind, if name == "pack.name" { String::new() } else { name.to_string() }))
}

fn import_archive<R: Read + Seek>(places: &Places, zip: &mut zip::ZipArchive<R>, fallback: &str, nested: bool, out: &mut Vec<Imported>) -> Result<()> {
  let names: Vec<String> = zip.file_names().map(String::from).collect();
  let shallow = |file: &str| {
    names.iter().filter(|n| n.rsplit('/').next() == Some(file)).min_by_key(|n| n.matches('/').count()).map(|n| n[..n.len() - file.len()].to_string())
  };
  if let Some(prefix) = shallow("level.dat").filter(|p| names.iter().any(|n| n.starts_with(&format!("{p}db/")))) {
    let parent = places.folder("worlds")?;
    std::fs::create_dir_all(&parent).map_err(|e| e.to_string())?;
    let name = read_entry(zip, &format!("{prefix}levelname.txt"), 4096).map(|r| String::from_utf8_lossy(&r).trim().to_string()).unwrap_or_default();
    // El juego usa nombres de carpeta al azar.
    let dest = parent.join(uuid::Uuid::new_v4().simple().to_string()[..12].to_string());
    paths::unzip_prefix(zip, &prefix, &dest).inspect_err(|_| {
      let _ = std::fs::remove_dir_all(&dest);
    })?;
    out.push(Imported { kind: "world", name: if name.is_empty() { fallback.into() } else { name } });
    return Ok(());
  }
  let inner: Vec<&String> = names.iter().filter(|n| [".mcpack", ".mcworld"].iter().any(|e| n.to_lowercase().ends_with(e))).collect();
  if !nested && !inner.is_empty() {
    for name in inner {
      let raw = read_entry(zip, name, MAX_INNER)?;
      let mut part = zip::ZipArchive::new(std::io::Cursor::new(raw)).map_err(|e| format!("{name}: {e}"))?;
      let stem = Path::new(name).file_stem().unwrap_or_default().to_string_lossy().to_string();
      import_archive(places, &mut part, &stem, true, out)?;
    }
    return Ok(());
  }
  // Un add-on trae varias carpetas, cada una con su manifest.
  let mut manifests: Vec<String> = names.iter().filter(|n| n.rsplit('/').next() == Some("manifest.json")).cloned().collect();
  manifests.sort_by_key(|n| n.matches('/').count());
  let mut done: Vec<String> = Vec::new();
  for manifest in manifests {
    let prefix = manifest.trim_end_matches("manifest.json").to_string();
    if done.iter().any(|d| prefix.starts_with(d.as_str())) {
      continue;
    }
    let (folder, kind, name) = pack_target(&read_entry(zip, &manifest, 1_000_000)?)?;
    let name = if name.is_empty() { prefix.trim_end_matches('/').rsplit('/').next().filter(|s| !s.is_empty()).unwrap_or(fallback).to_string() } else { name };
    let parent = places.shared.as_ref().ok_or("Abre Minecraft Bedrock una vez para que cree sus carpetas.")?.join(folder);
    std::fs::create_dir_all(&parent).map_err(|e| e.to_string())?;
    let dest = worlds::free_path(&parent, &worlds::folder_from_name(&name));
    paths::unzip_prefix(zip, &prefix, &dest).inspect_err(|_| {
      let _ = std::fs::remove_dir_all(&dest);
    })?;
    out.push(Imported { kind, name });
    done.push(prefix);
  }
  if done.is_empty() { Err("Ese archivo no contiene ningún mundo ni paquete de Bedrock.".into()) } else { Ok(()) }
}

fn import(places: &Places, file: &Path) -> Result<Vec<Imported>> {
  let reader = std::io::BufReader::new(std::fs::File::open(file).map_err(|e| e.to_string())?);
  let mut zip = zip::ZipArchive::new(reader).map_err(|_| "El archivo está dañado o no es de Bedrock.".to_string())?;
  let mut out = Vec::new();
  let fallback = file.file_stem().unwrap_or_default().to_string_lossy().to_string();
  import_archive(places, &mut zip, &fallback, false, &mut out)?;
  Ok(out)
}

// ─── Comandos ────────────────────────────────────────────────────────────────

#[tauri::command(async)]
pub fn bedrock_worlds() -> Vec<BedrockWorld> {
  list(&Places::here())
}

#[tauri::command(async)]
pub fn bedrock_world_export(path: String, dest: String) -> Result<()> {
  export(&Places::here().world(&path)?, Path::new(&dest))
}

#[tauri::command(async)]
pub fn bedrock_world_backup(state: App<'_>, path: String) -> Result<()> {
  backup(&launcher_root_path(&state.db), &Places::here().world(&path)?).map(drop)
}

#[tauri::command(async)]
pub fn bedrock_world_delete(state: App<'_>, path: String) -> Result<()> {
  delete(&launcher_root_path(&state.db), &Places::here().world(&path)?)
}

#[tauri::command(async)]
pub fn bedrock_backups(state: App<'_>) -> Vec<BedrockBackup> {
  backups(&launcher_root_path(&state.db))
}

fn backup_file(root: &Path, file_name: &str) -> Result<PathBuf> {
  let path = backups_dir(root).join(worlds::safe_folder(file_name)?);
  if path.is_file() { Ok(path) } else { Err("Esa copia ya no existe.".into()) }
}

/// Vuelve como un mundo aparte: no pisa el actual.
#[tauri::command(async)]
pub fn bedrock_backup_restore(state: App<'_>, file_name: String) -> Result<Vec<Imported>> {
  import(&Places::here(), &backup_file(&launcher_root_path(&state.db), &file_name)?)
}

#[tauri::command(async)]
pub fn bedrock_backup_delete(state: App<'_>, file_name: String) -> Result<()> {
  let root = launcher_root_path(&state.db);
  crate::trash::move_to_trash(&root, &backup_file(&root, &file_name)?, "backup")
}

#[tauri::command(async)]
pub fn bedrock_import(file: String) -> Result<Vec<Imported>> {
  import(&Places::here(), Path::new(&file))
}

#[cfg(test)]
mod tests {
  use super::*;
  use std::io::Write;

  fn tmp() -> PathBuf {
    let dir = std::env::temp_dir().join(format!("metta-bedrock-{}", uuid::Uuid::new_v4()));
    std::fs::create_dir_all(&dir).unwrap();
    dir
  }

  fn put(path: PathBuf, body: &[u8]) {
    std::fs::create_dir_all(path.parent().unwrap()).unwrap();
    std::fs::write(path, body).unwrap();
  }

  fn level() -> Vec<u8> {
    let mut b = vec![10, 0, 0, 0, 0, 0, 0, 0, 10, 0, 0];
    let mut field = |kind: u8, name: &str, value: &[u8]| {
      b.push(kind);
      b.extend((name.len() as u16).to_le_bytes());
      b.extend(name.as_bytes());
      b.extend(value);
    };
    field(3, "GameType", &1i32.to_le_bytes());
    field(3, "Difficulty", &2i32.to_le_bytes());
    field(4, "LastPlayed", &1_700_000_000i64.to_le_bytes());
    field(4, "RandomSeed", &(-9_007_199_254_740_993i64).to_le_bytes());
    field(1, "commandsEnabled", &[1]);
    let mut version = vec![3];
    version.extend(5i32.to_le_bytes());
    for n in [1i32, 21, 120, 0, 0] {
      version.extend(n.to_le_bytes());
    }
    field(9, "lastOpenedWithVersion", &version);
    field(9, "empty", &[0, 0, 0, 0, 0]);
    b.push(0);
    b
  }

  fn install(base: &Path) -> Places {
    put(base.join("Roaming/Minecraft Bedrock/Users/123/games/com.mojang/minecraftWorlds/abc/level.dat"), &level());
    let w = base.join("Roaming/Minecraft Bedrock/Users/123/games/com.mojang/minecraftWorlds/abc");
    put(w.join("levelname.txt"), "Isla ñandú".as_bytes());
    put(w.join("db/000001.ldb"), b"datos");
    put(w.join("db/LOCK"), b"");
    std::fs::create_dir_all(base.join("Roaming/Minecraft Bedrock/Users/Shared/games/com.mojang")).unwrap();
    let old = base.join("Local/Packages").join(crate::bedrock::PACKAGE_FAMILY).join("LocalState/games/com.mojang/minecraftWorlds/old");
    put(old.join("levelname.txt"), b"Viejo");
    Places::find(Some(&base.join("Roaming")), Some(&base.join("Local")))
  }

  fn archive(path: &Path, files: &[(&str, &[u8])]) {
    std::fs::write(path, pack(files)).unwrap();
  }

  fn pack(files: &[(&str, &[u8])]) -> Vec<u8> {
    let mut z = zip::ZipWriter::new(std::io::Cursor::new(Vec::new()));
    for (name, body) in files {
      z.start_file(*name, zip::write::SimpleFileOptions::default()).unwrap();
      z.write_all(body).unwrap();
    }
    z.finish().unwrap().into_inner()
  }

  #[test]
  fn finds_both_editions_and_reads_worlds() {
    let base = tmp();
    let p = install(&base);
    assert_eq!(p.homes.len(), 2);
    assert!(p.folder("worlds").unwrap().starts_with(base.join("Roaming")));
    assert!(p.folder("resourcePacks").unwrap().to_string_lossy().contains("Shared"));
    let all = list(&p);
    let w = &all[0];
    assert_eq!((w.name.as_str(), w.version.as_deref()), ("Isla ñandú", Some("1.21.120")));
    assert_eq!((w.game_mode.as_deref(), w.difficulty.as_deref()), (Some("Creativo"), Some("Normal")));
    assert_eq!(w.seed.as_deref(), Some("-9007199254740993"));
    assert!(w.cheats && !w.damaged && all[1].damaged && all[1].name == "Viejo");
    assert!(Places::find(None, None).folder("worlds").is_err());
    let only_old = Places::find(None, Some(&base.join("Local")));
    assert!(only_old.folder("resourcePacks").unwrap().to_string_lossy().contains("LocalState"));
    std::fs::remove_dir_all(base).unwrap();
  }

  #[test]
  fn only_known_worlds_can_be_touched() {
    let base = tmp();
    let p = install(&base);
    assert!(p.world(&list(&p)[0].path).is_ok());
    for bad in [base.join("Roaming"), p.homes[0].join("minecraftWorlds"), p.homes[0].join("minecraftWorlds/abc/db"), p.homes[0].join("minecraftWorlds/..")] {
      assert!(p.world(&bad.to_string_lossy()).is_err(), "{bad:?}");
    }
    std::fs::remove_dir_all(base).unwrap();
  }

  #[test]
  fn deleting_leaves_a_copy_that_comes_back() {
    let base = tmp();
    let p = install(&base);
    let root = base.join("launcher");
    let world = PathBuf::from(&list(&p)[0].path);
    delete(&root, &world).unwrap();
    assert!(!world.exists());
    let b = backups(&root);
    assert_eq!((b.len(), b[0].world.as_str()), (1, "Isla ñandú"));
    let back = import(&p, &backup_file(&root, &b[0].file_name).unwrap()).unwrap();
    assert_eq!(back, vec![Imported { kind: "world", name: "Isla ñandú".into() }]);
    let restored = PathBuf::from(&list(&p)[0].path);
    assert_eq!(std::fs::read(restored.join("db/000001.ldb")).unwrap(), b"datos");
    assert!(backup_file(&root, "../x").is_err());
    std::fs::remove_dir_all(base).unwrap();
  }

  #[test]
  fn packs_go_to_their_folder() {
    let base = tmp();
    let p = install(&base);
    let manifest = |kind: &str, name: &str| format!("// hola\n{{\"header\":{{\"name\":\"{name}\"}}, /* x */ \"modules\":[{{\"type\":\"{kind}\"}}]}}").into_bytes();
    let (res, beh) = (manifest("resources", "Texturas // 4K"), manifest("data", "pack.name"));
    let file = base.join("Cosas.mcaddon");
    archive(&file, &[("RP/manifest.json", &res), ("RP/textures/a.png", b"a"), ("BP/manifest.json", &beh), ("BP/subpacks/x/manifest.json", b"no")]);
    let got = import(&p, &file).unwrap();
    assert_eq!(got.iter().map(|i| (i.kind, i.name.as_str())).collect::<Vec<_>>(), [("resource", "Texturas // 4K"), ("behavior", "BP")]);
    let shared = p.shared.clone().unwrap();
    assert!(shared.join("resource_packs/Texturas __ 4K/textures/a.png").is_file() && shared.join("behavior_packs/BP/manifest.json").is_file());

    let inner = pack(&[("manifest.json", &manifest("skin_pack", "Trajes"))]);
    archive(&file, &[("Trajes.mcpack", &inner)]);
    assert_eq!(import(&p, &file).unwrap()[0].kind, "skins");
    archive(&file, &[("leeme.txt", b"nada")]);
    assert!(import(&p, &file).is_err());
    std::fs::write(&file, b"no es un zip").unwrap();
    assert!(import(&p, &file).is_err());
    std::fs::remove_dir_all(base).unwrap();
  }

  #[test]
  fn damaged_levels_do_not_panic() {
    let good = level();
    for cut in 0..good.len() {
      let _ = read_level(&good[..cut]);
    }
    for i in 8..good.len() {
      let mut bad = good.clone();
      bad[i] = 0xff;
      let _ = read_level(&bad);
    }
  }
}
