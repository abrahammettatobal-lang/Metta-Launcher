//! Modpacks que se importan desde una carpeta o un ZIP: de CurseForge (`manifest.json`)
//! o ya montados (una carpeta con `mods/` dentro).

use crate::modmeta::{self, ModMetadata};
use crate::{modver, resolve_under_launcher_root, AppState};
use serde::Serialize;
use std::collections::BTreeMap;
use std::path::{Path, PathBuf};
use tauri::State;

type Result<T> = std::result::Result<T, String>;

#[derive(Debug, Serialize, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct Detected {
  pub pack_root: String,
  pub manifest_path: Option<String>,
  /// `curseforge` o `bundled`.
  pub kind: String,
  pub minecraft_version: Option<String>,
  pub loader_type: Option<String>,
  pub loader_version: Option<String>,
  pub mod_count: u32,
  pub suggested_name: Option<String>,
}

fn is_version(name: &str) -> bool {
  let parts: Vec<&str> = name.split('.').collect();
  (2..=3).contains(&parts.len()) && parts.iter().all(|p| !p.is_empty() && p.len() <= 3 && p.chars().all(|c| c.is_ascii_digit()))
}

/// Los ZIP hechos en un Mac llevan copias ocultas de cada archivo.
fn junk(name: &str) -> bool {
  name.starts_with("._") || name == "__MACOSX" || name == ".DS_Store"
}

/// Los `.jar` de `mods`, también en subcarpetas como `mods/1.7.10`.
fn jars(dir: &Path, depth: u8, out: &mut Vec<PathBuf>) {
  for e in std::fs::read_dir(dir).into_iter().flatten().flatten() {
    let path = e.path();
    if junk(&e.file_name().to_string_lossy()) {
      continue;
    }
    if path.is_dir() && depth > 0 {
      jars(&path, depth - 1, out);
    } else if path.is_file() && path.extension().is_some_and(|x| x.eq_ignore_ascii_case("jar")) {
      out.push(path);
    }
  }
}

fn count_jars(mods: &Path) -> u32 {
  let mut out = Vec::new();
  jars(mods, 3, &mut out);
  out.len() as u32
}

/// El valor más repetido; a igualdad, el mayor.
fn most_common(list: impl Iterator<Item = String>) -> Option<String> {
  let mut votes: BTreeMap<String, u32> = BTreeMap::new();
  list.for_each(|v| *votes.entry(v).or_default() += 1);
  votes.into_iter().max_by(|a, b| a.1.cmp(&b.1).then_with(|| modver::compare(&a.0, &b.0))).map(|(v, _)| v)
}

/// Números de versión de Minecraft dentro de un texto: `sodium-mc1.21.1-0.6.jar` → `1.21.1`.
fn versions_in(text: &str) -> Vec<String> {
  text
    .split(|c: char| !(c.is_ascii_digit() || c == '.'))
    .map(|v| v.trim_matches('.'))
    .filter(|v| is_version(v) && (v.starts_with("1.") || v.split('.').next().and_then(|n| n.parse::<u32>().ok()).is_some_and(|n| (26..40).contains(&n))))
    .map(String::from)
    .collect()
}

/// Versión de Minecraft que encaja con más mods, según lo que pide cada uno.
fn minecraft_of(mods: &[(String, ModMetadata)]) -> Option<String> {
  let ranges: Vec<&str> = mods
    .iter()
    .flat_map(|(_, m)| &m.dependencies)
    .filter(|d| d.mod_id == "minecraft" && d.kind == "required")
    .filter_map(|d| d.range.as_deref())
    .collect();
  let named: Vec<String> = mods.iter().flat_map(|(file, _)| versions_in(file)).collect();
  let mut candidates: Vec<String> = ranges.iter().flat_map(|r| versions_in(r)).chain(named.iter().cloned()).collect();
  candidates.sort();
  candidates.dedup();
  let score = |v: &String| {
    // El nombre desempata: «>=1.20» acepta muchas, pero «mc1.20.1» solo una.
    (ranges.iter().filter(|r| modver::matches(r, v)).count(), named.iter().filter(|n| *n == v).count())
  };
  candidates.into_iter().max_by(|a, b| score(a).cmp(&score(b)).then_with(|| modver::compare(a, b)))
}

/// Un modpack ya montado: loader y versión salen de sus archivos.
fn bundled(root: &Path) -> Detected {
  let mut minecraft = None;
  let mut loader = None;
  let mut loader_version = None;
  for e in std::fs::read_dir(root).into_iter().flatten().flatten() {
    let name = e.file_name().to_string_lossy().to_lowercase();
    let Some(name) = name.strip_suffix(".jar") else { continue };
    if let Some(v) = name.strip_prefix("minecraft_server.") {
      minecraft = Some(v.to_string());
    } else if let Some(v) = name.strip_prefix("fabric-loader-") {
      loader = Some("fabric".to_string());
      loader_version = Some(v.to_string());
    } else if let Some(v) = name.strip_prefix("neoforge-") {
      loader = Some("neoforge".to_string());
      loader_version = v.split("-installer").next().map(String::from);
    } else if let Some(v) = name.strip_prefix("forge-") {
      // `forge-1.20.1-47.2.0-installer`, `forge-1.7.10-10.13.4.1614-1.7.10-universal`
      let v = v.split("-installer").next().and_then(|v| v.split("-universal").next()).unwrap_or(v);
      if let Some(mc) = v.split('-').next().filter(|mc| is_version(mc) && v.contains('-')) {
        minecraft.get_or_insert_with(|| mc.to_string());
        loader = Some("forge".to_string());
        loader_version = Some(v.to_string());
      }
    }
  }
  let mods_dir = root.join("mods");
  let mut files = Vec::new();
  jars(&mods_dir, 3, &mut files);
  // `mods/1.7.10`: así guardaba Forge los de una sola versión.
  let by_folder = std::fs::read_dir(&mods_dir).into_iter().flatten().flatten().filter(|e| e.path().is_dir()).map(|e| e.file_name().to_string_lossy().into_owned()).find(|n| is_version(n));
  let mods: Vec<(String, ModMetadata)> = modmeta::read_all(&files).into_iter().map(|(p, m)| (p.file_name().unwrap_or_default().to_string_lossy().into_owned(), m.unwrap_or_default())).collect();
  let loader = loader
    .or_else(|| most_common(mods.iter().filter_map(|(_, m)| m.loader.clone())))
    .or_else(|| (root.join("config/forge.cfg").is_file() || !mods.is_empty()).then(|| "forge".to_string()));
  Detected {
    pack_root: root.to_string_lossy().into_owned(),
    manifest_path: None,
    kind: "bundled".into(),
    minecraft_version: minecraft.or(by_folder).or_else(|| minecraft_of(&mods)),
    // Los mods de Quilt no tienen instancia propia; los de Fabric funcionan igual.
    loader_type: loader.map(|l| if l == "quilt" { "fabric".into() } else { l }),
    loader_version,
    mod_count: files.len() as u32,
    suggested_name: root.file_name().map(|s| s.to_string_lossy().into_owned()),
  }
}

/// Sin la marca que añaden algunos editores de Windows: con ella no es JSON válido.
fn read_manifest(root: &Path) -> Result<String> {
  let text = std::fs::read_to_string(root.join("manifest.json")).map_err(|e| format!("No se pudo leer el manifest.json del modpack: {e}"))?;
  Ok(text.trim_start_matches('\u{feff}').to_string())
}

/// `manifest.json` también es un nombre corriente: solo vale si es de un modpack.
fn curseforge(root: &Path) -> Option<Detected> {
  let manifest = root.join("manifest.json");
  let json: serde_json::Value = modmeta::lenient_json(&read_manifest(root).ok()?)?;
  let text = |v: Option<&serde_json::Value>| v.and_then(|v| v.as_str()).map(String::from);
  let minecraft = json.get("minecraft")?;
  Some(Detected {
    pack_root: root.to_string_lossy().into_owned(),
    manifest_path: Some(manifest.to_string_lossy().into_owned()),
    kind: "curseforge".into(),
    minecraft_version: text(minecraft.get("version")),
    loader_type: None,
    loader_version: None,
    mod_count: json.get("files").and_then(|f| f.as_array()).map_or(0, |f| f.len() as u32),
    suggested_name: text(json.get("name")),
  })
}

/// Busca el modpack en la carpeta o hasta dos niveles más adentro.
pub fn detect(base: &Path) -> Result<Detected> {
  if !base.is_dir() {
    return Err("Eso no es una carpeta.".into());
  }
  let mut level = vec![base.to_path_buf()];
  for _ in 0..3 {
    for dir in &level {
      if let Some(found) = curseforge(dir) {
        return Ok(found);
      }
      if count_jars(&dir.join("mods")) > 0 {
        return Ok(bundled(dir));
      }
    }
    let mut next: Vec<PathBuf> = level
      .iter()
      .flat_map(|d| std::fs::read_dir(d).into_iter().flatten().flatten())
      .filter(|e| !junk(&e.file_name().to_string_lossy()) && e.path().is_dir())
      .map(|e| e.path())
      .take(200)
      .collect();
    next.sort();
    level = next;
  }
  Err("No se reconoce el modpack: falta el manifest.json de CurseForge o una carpeta «mods» con archivos .jar.".into())
}

fn copy_merge(from: &Path, to: &Path) -> Result<()> {
  std::fs::create_dir_all(to).map_err(|e| e.to_string())?;
  for e in std::fs::read_dir(from).map_err(|e| e.to_string())? {
    let e = e.map_err(|e| e.to_string())?;
    let (src, dest) = (e.path(), to.join(e.file_name()));
    if junk(&e.file_name().to_string_lossy()) {
      continue;
    }
    if src.is_dir() {
      copy_merge(&src, &dest)?;
    } else if src.is_file() {
      std::fs::copy(&src, &dest).map_err(|e| format!("No se pudo copiar «{}»: {e}", src.display()))?;
    }
  }
  Ok(())
}

/// Copia un modpack ya montado y deja cada cosa donde la busca el juego.
fn install(pack: &Path, instance: &Path, launcher: &Path) -> Result<()> {
  copy_merge(pack, instance)?;
  for folder in ["mods", "config", "saves", "resourcepacks", "shaderpacks"] {
    std::fs::create_dir_all(instance.join(folder)).map_err(|e| e.to_string())?;
  }
  let libraries = instance.join("libraries");
  if libraries.is_dir() {
    copy_merge(&libraries, &launcher.join("shared/libraries"))?;
  }
  // Los modpacks de servidor traen el mundo fuera de `saves`.
  let (world, target) = (instance.join("world"), instance.join("saves/World"));
  if world.join("level.dat").is_file() && !target.exists() {
    std::fs::rename(&world, &target).map_err(|e| e.to_string())?;
  }
  Ok(())
}

type App<'a> = State<'a, AppState>;

#[tauri::command(async)]
pub fn modpack_detect_root(path: String) -> Result<Detected> {
  detect(Path::new(&path))
}

#[tauri::command(async)]
pub fn modpack_read_manifest(pack_root: String) -> Result<String> {
  read_manifest(Path::new(&pack_root))
}

#[tauri::command(async)]
pub fn modpack_copy_overrides(state: App<'_>, pack_root: String, instance_path: String) -> Result<()> {
  let overrides = Path::new(&pack_root).join("overrides");
  let instance = resolve_under_launcher_root(&state.db, &instance_path)?;
  if overrides.is_dir() { copy_merge(&overrides, &instance) } else { Ok(()) }
}

#[tauri::command(async)]
pub fn modpack_copy_tree(state: App<'_>, pack_root: String, instance_path: String) -> Result<()> {
  let instance = resolve_under_launcher_root(&state.db, &instance_path)?;
  install(Path::new(&pack_root), &instance, &crate::launcher_root_path(&state.db))
}

#[tauri::command(async)]
pub fn modpack_count_mod_jars(state: App<'_>, instance_path: String) -> Result<u32> {
  Ok(count_jars(&resolve_under_launcher_root(&state.db, &instance_path)?.join("mods")))
}

#[cfg(test)]
mod tests {
  use super::*;
  use std::io::Write;

  struct Tmp(PathBuf);
  impl Tmp {
    fn new() -> Self {
      let dir = std::env::temp_dir().join(format!("metta-pack-{}", uuid::Uuid::new_v4()));
      std::fs::create_dir_all(&dir).unwrap();
      Tmp(dir)
    }
    fn file(&self, rel: &str, text: &str) {
      let p = self.0.join(rel);
      std::fs::create_dir_all(p.parent().unwrap()).unwrap();
      std::fs::write(p, text).unwrap();
    }
    fn fabric(&self, rel: &str, minecraft: &str) {
      self.file(rel, "");
      let mut z = zip::ZipWriter::new(std::fs::File::create(self.0.join(rel)).unwrap());
      z.start_file("fabric.mod.json", zip::write::SimpleFileOptions::default()).unwrap();
      write!(z, r#"{{"schemaVersion":1,"id":"{}","version":"1","depends":{{"minecraft":"{minecraft}"}}}}"#, uuid::Uuid::new_v4()).unwrap();
      z.finish().unwrap();
    }
  }
  impl Drop for Tmp {
    fn drop(&mut self) {
      let _ = std::fs::remove_dir_all(&self.0);
    }
  }

  #[test]
  fn a_wrapped_fabric_pack_made_on_a_mac() {
    let t = Tmp::new();
    t.file("__MACOSX/Mi pack/mods/._sodium.jar", "x");
    t.file("Mi pack/mods/._sodium.jar", "x");
    t.fabric("Mi pack/mods/sodium-0.6.jar", "1.21.x");
    t.fabric("Mi pack/mods/lithium-mc1.21.1.jar", ">=1.21");
    t.fabric("Mi pack/mods/otro.jar", "~1.21.1");
    t.file("Mi pack/config/raro/manifest.json", r#"{"format_version":2}"#);
    let d = detect(&t.0).unwrap();
    assert_eq!((d.kind.as_str(), d.loader_type.as_deref(), d.minecraft_version.as_deref(), d.mod_count), ("bundled", Some("fabric"), Some("1.21.1"), 3));
    assert_eq!(d.suggested_name.as_deref(), Some("Mi pack"));
    let to = t.0.join("launcher");
    install(Path::new(&d.pack_root), &to.join("instances/a"), &to).unwrap();
    assert_eq!(count_jars(&to.join("instances/a/mods")), 3);
    assert!(!to.join("instances/a/mods/._sodium.jar").exists() && to.join("instances/a/saves").is_dir());
  }

  #[test]
  fn server_packs_say_their_versions() {
    let t = Tmp::new();
    t.file("mods/a.jar", "x");
    t.file("forge-1.20.1-47.2.0-installer.jar", "x");
    t.file("world/level.dat", "x");
    let d = detect(&t.0).unwrap();
    assert_eq!((d.loader_type.as_deref(), d.loader_version.as_deref(), d.minecraft_version.as_deref()), (Some("forge"), Some("1.20.1-47.2.0"), Some("1.20.1")));
    let to = Tmp::new();
    install(&t.0, &to.0.join("i"), &to.0).unwrap();
    assert!(to.0.join("i/saves/World/level.dat").is_file() && !to.0.join("i/world").exists());
    let old = Tmp::new();
    old.file("mods/1.7.10/CodeChicken.jar", "x");
    assert_eq!(detect(&old.0).unwrap().minecraft_version.as_deref(), Some("1.7.10"));
  }

  #[test]
  fn curseforge_packs_and_things_that_are_not_packs() {
    let t = Tmp::new();
    assert!(detect(&t.0).is_err());
    t.file("algo/manifest.json", r#"{"name":"x"}"#);
    assert!(detect(&t.0).unwrap_err().contains("manifest.json"));
    t.file("Pack/manifest.json", "\u{feff}{\"name\":\"Bueno\",\"minecraft\":{\"version\":\"1.20.1\"},\"files\":[{},{}]}");
    let d = detect(&t.0).unwrap();
    assert_eq!((d.kind.as_str(), d.suggested_name.as_deref(), d.mod_count), ("curseforge", Some("Bueno"), 2));
  }

  #[test]
  fn picks_versions_out_of_names() {
    assert_eq!(versions_in("sodium-fabric-0.6.13+mc1.21.1.jar"), ["1.21.1"]);
    assert_eq!(versions_in("[1.20,1.21)"), ["1.20", "1.21"]);
    assert_eq!(versions_in("jei-15.2.0.27.jar"), [""; 0]);
    assert_eq!(versions_in("mod-26.1.jar"), ["26.1"]);
  }

  /// `METTA_ROOT=… cargo test real_instances_as_packs -- --ignored --nocapture`: solo lee.
  #[test]
  #[ignore]
  fn real_instances_as_packs() {
    for e in std::fs::read_dir(Path::new(&std::env::var("METTA_ROOT").unwrap()).join("instances")).unwrap().flatten() {
      if let Ok(d) = detect(&e.path()) {
        println!("→ {} {:?} {:?} {:?} {}", d.kind, d.loader_type, d.minecraft_version, d.loader_version, d.mod_count);
      }
    }
  }
}
