//! Texturas propias: un paquete de recursos que se escribe solo dentro de la instancia.

use crate::respack::{from_jar, Pack};
use crate::{gamedata, gamefiles, launcher_root_path, paths, resolve_under_launcher_root, AppState};
use base64::{engine::general_purpose::STANDARD, Engine as _};
use serde::Serialize;
use std::collections::BTreeMap;
use std::io::Read;
use std::path::{Path, PathBuf};
use tauri::State;

type Result<T> = std::result::Result<T, String>;
type App<'a> = State<'a, AppState>;

const PACK: Pack = Pack { folder: "metta-texturas", what: "Texturas propias, hechas con Metta Launcher" };
const INSIDE: &str = "assets/minecraft/textures/";
const MAX_PNG: usize = 4 * 1024 * 1024;
const MAX_SIDE: u32 = 4096;

#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct TextureList {
  /// `block/stone`
  pub all: Vec<String>,
  pub changed: Vec<String>,
  /// El juego está usando el paquete.
  pub active: bool,
}

#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Texture {
  /// PNG en base64.
  pub original: String,
  pub current: Option<String>,
  /// Fotogramas uno debajo de otro.
  pub animated: bool,
}

fn valid(name: &str) -> Result<&str> {
  let ok = !name.is_empty()
    && name.len() < 200
    && name.chars().all(|c| c.is_ascii_lowercase() || c.is_ascii_digit() || "_-./".contains(c))
    && name.split('/').all(|p| !p.is_empty() && !p.starts_with('.'));
  ok.then_some(name).ok_or_else(|| "Esa textura no existe.".into())
}

fn file(instance: &Path, name: &str) -> PathBuf {
  PACK.dir(instance).join(INSIDE).join(format!("{name}.png"))
}

/// Ancho y alto de un PNG, según su cabecera.
fn size_of(png: &[u8]) -> Option<(u32, u32)> {
  let n = |at: usize| Some(u32::from_be_bytes(png.get(at..at + 4)?.try_into().ok()?));
  (png.starts_with(b"\x89PNG\r\n\x1a\n") && png.get(12..16)? == b"IHDR").then_some((n(16)?, n(20)?))
}

fn changed(instance: &Path) -> Vec<String> {
  fn walk(dir: &Path, rel: &str, out: &mut Vec<String>) {
    for e in std::fs::read_dir(dir).into_iter().flatten().flatten() {
      let name = e.file_name().to_string_lossy().to_string();
      if e.path().is_dir() {
        walk(&e.path(), &format!("{rel}{name}/"), out);
      } else if let Some(n) = name.strip_suffix(".png") {
        out.push(format!("{rel}{n}"));
      }
    }
  }
  let mut out = Vec::new();
  walk(&PACK.dir(instance).join(INSIDE), "", &mut out);
  out.sort();
  out
}

fn list(instance: &Path, jar: &Path) -> Result<TextureList> {
  let zip = gamefiles::open_jar(jar).ok_or("El juego está dañado.")?;
  let mut all: Vec<String> = zip.file_names().filter_map(|n| Some(n.strip_prefix(INSIDE)?.strip_suffix(".png")?.to_string())).filter(|n| valid(n).is_ok()).collect();
  all.sort();
  Ok(TextureList { all, changed: changed(instance), active: PACK.active(instance) })
}

/// Guarda la textura. Devuelve si el paquete ha quedado activado.
fn save(instance: &Path, jar: &Path, name: &str, png: &[u8]) -> Result<bool> {
  let original = from_jar(jar, &format!("{INSIDE}{}.png", valid(name)?)).ok_or("Esa textura no existe en esta versión.")?;
  let (w, h) = size_of(png).ok_or("La imagen no es un PNG válido.")?;
  if png.len() > MAX_PNG || w == 0 || h == 0 || w > MAX_SIDE || h > MAX_SIDE {
    return Err("La imagen es demasiado grande.".into());
  }
  // Con otras proporciones el juego la pinta rota o no la carga.
  let (ow, oh) = size_of(&original).ok_or("La textura del juego está dañada.")?;
  if u64::from(w) * u64::from(oh) != u64::from(h) * u64::from(ow) {
    return Err(format!("La imagen tiene que guardar la proporción de la original ({ow} × {oh})."));
  }
  let meta = PACK.meta_for(jar)?;
  let dest = file(instance, name);
  // La animación tiene que ir en el mismo paquete que la imagen.
  if let Some(animation) = from_jar(jar, &format!("{INSIDE}{name}.png.mcmeta")) {
    paths::write_atomic(&dest.with_extension("png.mcmeta"), &animation)?;
  }
  paths::write_atomic(&dest, png)?;
  PACK.activate(instance, &meta)?;
  Ok(true)
}

fn reset(instance: &Path, name: &str) -> Result<()> {
  let path = file(instance, valid(name)?);
  std::fs::remove_file(&path).map_err(|_| "Esa textura ya es la original.")?;
  let _ = std::fs::remove_file(path.with_extension("png.mcmeta"));
  if changed(instance).is_empty() {
    PACK.clear(instance)?;
  }
  Ok(())
}

fn place(state: &AppState, instance: &str, version: &str) -> Result<(PathBuf, PathBuf)> {
  let dir = resolve_under_launcher_root(&state.db, instance)?;
  if !dir.is_dir() {
    return Err("Esa instancia ya no existe.".into());
  }
  let jar = gamedata::versions(&launcher_root_path(&state.db)).into_iter().find(|v| v.1 == version).map(|v| v.2);
  Ok((dir, jar.ok_or_else(|| format!("Abre una vez Minecraft {version} para poder ver sus texturas."))?))
}

#[tauri::command(async)]
pub fn texture_list(state: App<'_>, instance_path: String, version: String) -> Result<TextureList> {
  let (dir, jar) = place(&state, &instance_path, &version)?;
  list(&dir, &jar)
}

#[tauri::command(async)]
pub fn texture_open(state: App<'_>, instance_path: String, version: String, name: String) -> Result<Texture> {
  let (dir, jar) = place(&state, &instance_path, &version)?;
  let inside = format!("{INSIDE}{}.png", valid(&name)?);
  let original = from_jar(&jar, &inside).ok_or("Esa textura no existe en esta versión.")?;
  Ok(Texture {
    original: STANDARD.encode(original),
    current: std::fs::read(file(&dir, &name)).ok().map(|raw| STANDARD.encode(raw)),
    animated: from_jar(&jar, &format!("{inside}.mcmeta")).is_some_and(|m| String::from_utf8_lossy(&m).contains("\"animation\"")),
  })
}

/// Miniaturas, ya con los cambios propios.
#[tauri::command(async)]
pub fn texture_thumbs(state: App<'_>, instance_path: String, version: String, names: Vec<String>) -> Result<BTreeMap<String, String>> {
  let (dir, jar) = place(&state, &instance_path, &version)?;
  let mut zip = gamefiles::open_jar(&jar).ok_or("El juego está dañado.")?;
  let mut out = BTreeMap::new();
  for name in names.into_iter().take(300).filter(|n| valid(n).is_ok()) {
    let raw = std::fs::read(file(&dir, &name)).ok().or_else(|| {
      let mut raw = Vec::new();
      zip.by_name(&format!("{INSIDE}{name}.png")).ok()?.take(MAX_PNG as u64).read_to_end(&mut raw).ok()?;
      Some(raw)
    });
    if let Some(raw) = raw {
      out.insert(name, format!("data:image/png;base64,{}", STANDARD.encode(raw)));
    }
  }
  Ok(out)
}

#[tauri::command(async)]
pub fn texture_save(state: App<'_>, instance_path: String, version: String, name: String, png: String) -> Result<bool> {
  let (dir, jar) = place(&state, &instance_path, &version)?;
  let png = STANDARD.decode(png).map_err(|_| "La imagen no es un PNG válido.")?;
  save(&dir, &jar, &name, &png)
}

#[tauri::command(async)]
pub fn texture_reset(state: App<'_>, instance_path: String, name: String) -> Result<()> {
  reset(&resolve_under_launcher_root(&state.db, &instance_path)?, &name)
}

#[tauri::command(async)]
pub fn texture_export(state: App<'_>, instance_path: String, dest: String) -> Result<()> {
  PACK.export(&resolve_under_launcher_root(&state.db, &instance_path)?, Path::new(&dest))
}

#[cfg(test)]
mod tests {
  use super::*;
  use serde_json::{json, Value};
  use std::io::Write;

  /// Cabecera de PNG con ese tamaño: aquí solo se mira eso.
  fn png(w: u32, h: u32) -> Vec<u8> {
    let mut out = b"\x89PNG\r\n\x1a\n\0\0\0\rIHDR".to_vec();
    out.extend(w.to_be_bytes());
    out.extend(h.to_be_bytes());
    out
  }

  fn setup() -> (PathBuf, PathBuf) {
    let dir = std::env::temp_dir().join(format!("metta-texturas-{}", uuid::Uuid::new_v4()));
    std::fs::create_dir_all(&dir).unwrap();
    let jar = dir.join("juego.jar");
    let mut zip = zip::ZipWriter::new(std::fs::File::create(&jar).unwrap());
    let o = zip::write::SimpleFileOptions::default();
    for (name, body) in [
      ("version.json", br#"{"pack_version":{"resource_major":75,"data_major":94}}"#.to_vec()),
      ("assets/minecraft/textures/block/stone.png", png(16, 16)),
      ("assets/minecraft/textures/block/lava.png", png(16, 320)),
      ("assets/minecraft/textures/block/lava.png.mcmeta", br#"{"animation":{}}"#.to_vec()),
      ("assets/minecraft/sounds.json", b"{}".to_vec()),
    ] {
      zip.start_file(name, o).unwrap();
      zip.write_all(&body).unwrap();
    }
    zip.finish().unwrap();
    (dir, jar)
  }

  #[test]
  fn saves_into_an_active_pack_and_goes_back() {
    let (dir, jar) = setup();
    assert_eq!(list(&dir, &jar).unwrap().all, ["block/lava", "block/stone"]);
    assert!(save(&dir, &jar, "block/stone", &png(32, 32)).unwrap());
    save(&dir, &jar, "block/lava", &png(16, 320)).unwrap();
    let l = list(&dir, &jar).unwrap();
    assert_eq!((l.changed.len(), l.active), (2, true));
    let pack = PACK.dir(&dir);
    assert!(pack.join("assets/minecraft/textures/block/lava.png.mcmeta").is_file());
    let meta: Value = serde_json::from_slice(&std::fs::read(pack.join("pack.mcmeta")).unwrap()).unwrap();
    assert_eq!(meta["pack"]["min_format"], 75);
    reset(&dir, "block/lava").unwrap();
    assert!(!pack.join("assets/minecraft/textures/block/lava.png.mcmeta").exists());
    assert!(list(&dir, &jar).unwrap().active);
    // Sin cambios no queda ni el paquete ni la opción.
    reset(&dir, "block/stone").unwrap();
    assert!(!pack.exists() && !list(&dir, &jar).unwrap().active);
    assert!(reset(&dir, "block/stone").is_err());
    std::fs::remove_dir_all(dir).unwrap();
  }

  #[test]
  fn refuses_what_the_game_would_not_load() {
    let (dir, jar) = setup();
    assert!(save(&dir, &jar, "block/stone", &png(16, 32)).unwrap_err().contains("proporción"));
    assert!(save(&dir, &jar, "block/stone", b"GIF89a").is_err());
    assert!(save(&dir, &jar, "block/stone", &png(8192, 8192)).is_err());
    assert!(save(&dir, &jar, "block/nada", &png(16, 16)).is_err());
    for bad in ["../x", "block/../../x", "/etc/x", "Block/x", "", "block//x", "block/.x"] {
      assert!(valid(bad).is_err(), "{bad}");
    }
    assert!(!PACK.dir(&dir).exists());
    assert_eq!(PACK.meta(&json!({"pack_version": 6})).unwrap()["pack"]["pack_format"], 6);
    assert_eq!(PACK.meta(&json!({"pack_version": {"resource": 34, "data": 48}})).unwrap()["pack"]["pack_format"], 34);
    std::fs::remove_dir_all(dir).unwrap();
  }
}
