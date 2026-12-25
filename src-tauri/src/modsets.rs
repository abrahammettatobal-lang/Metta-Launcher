//! Conjuntos de mods: qué mods están encendidos, guardado con un nombre para
//! pasar de «Con shaders» a «Ligero» con un clic.

use crate::{bisect, commands::ensure_closed, modmeta, paths, resolve_under_launcher_root, AppState};
use serde::{Deserialize, Serialize};
use std::collections::{BTreeSet, HashMap};
use std::path::{Path, PathBuf};
use tauri::State;

type Result<T> = std::result::Result<T, String>;

const FILE: &str = "metta-conjuntos.json";
const MAX_SETS: usize = 30;

/// Los mods se recuerdan por su identificador: al actualizarlos cambia el nombre del archivo.
#[derive(Debug, Clone, Serialize, Deserialize, PartialEq)]
#[serde(rename_all = "camelCase")]
struct Set {
  name: String,
  on: BTreeSet<String>,
  off: BTreeSet<String>,
}

#[derive(Debug, Serialize, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct SetInfo {
  pub name: String,
  pub on: usize,
  /// Es justo lo que hay puesto ahora.
  pub active: bool,
  /// Mods que se encenderían y se apagarían al usarlo.
  pub turn_on: Vec<String>,
  pub turn_off: Vec<String>,
  /// Mods del conjunto que ya no están en la carpeta.
  pub missing: Vec<String>,
}

struct Mod {
  key: String,
  /// Sin `.disabled`.
  file: String,
  name: String,
  enabled: bool,
}

fn mods_of(dir: &Path) -> Vec<Mod> {
  let mut files: Vec<PathBuf> = std::fs::read_dir(dir)
    .into_iter()
    .flatten()
    .flatten()
    .map(|e| e.path())
    .filter(|p| p.is_file())
    .filter(|p| {
      let n = p.file_name().unwrap_or_default().to_string_lossy().to_lowercase();
      n.ends_with(".jar") || n.ends_with(".jar.disabled")
    })
    .collect();
  files.sort();
  let read = modmeta::read_all(&files);
  let mut times: HashMap<String, u32> = HashMap::new();
  for id in read.iter().filter_map(|(_, m)| m.as_ref()?.mod_id.clone()) {
    *times.entry(id).or_default() += 1;
  }
  read
    .into_iter()
    .map(|(path, meta)| {
      let full = path.file_name().unwrap_or_default().to_string_lossy().into_owned();
      let file = full.strip_suffix(".disabled").unwrap_or(&full).to_string();
      let meta = meta.unwrap_or_default();
      // Dos archivos del mismo mod se distinguen por el nombre: encender los dos no dejaría arrancar.
      let key = meta.mod_id.filter(|id| times[id] == 1).unwrap_or_else(|| file.clone());
      Mod { key, name: meta.name.unwrap_or_else(|| file.clone()), enabled: full == file, file }
    })
    .collect()
}

fn capture(name: String, mods: &[Mod]) -> Set {
  let pick = |on: bool| mods.iter().filter(|m| m.enabled == on).map(|m| m.key.clone()).collect();
  Set { name, on: pick(true), off: pick(false) }
}

/// Cómo queda cada mod. Los que se añadieron después de guardar el conjunto no se tocan.
fn wanted(set: &Set, m: &Mod) -> bool {
  set.on.contains(&m.key) || (m.enabled && !set.off.contains(&m.key))
}

fn info(set: &Set, mods: &[Mod]) -> SetInfo {
  let changes = |to: bool| mods.iter().filter(|m| m.enabled != to && wanted(set, m) == to).map(|m| m.name.clone()).collect::<Vec<_>>();
  let (turn_on, turn_off) = (changes(true), changes(false));
  let missing: Vec<String> = set.on.iter().filter(|k| !mods.iter().any(|m| m.key == **k)).cloned().collect();
  SetInfo { name: set.name.clone(), on: set.on.len(), active: turn_on.is_empty() && turn_off.is_empty(), turn_on, turn_off, missing }
}

fn load(instance: &Path) -> Result<Vec<Set>> {
  match std::fs::read(instance.join(FILE)) {
    Ok(raw) => serde_json::from_slice(&raw).map_err(|_| "El archivo de los conjuntos está dañado.".into()),
    Err(e) if e.kind() == std::io::ErrorKind::NotFound => Ok(Vec::new()),
    Err(e) => Err(e.to_string()),
  }
}

fn store(instance: &Path, sets: &[Set]) -> Result<()> {
  paths::write_atomic(&instance.join(FILE), &serde_json::to_vec_pretty(sets).map_err(|e| e.to_string())?)
}

/// Guarda lo que hay encendido ahora; si ya existe uno con ese nombre, lo pone al día.
fn save(instance: &Path, name: &str) -> Result<()> {
  bisect::ensure_not_searching(instance)?;
  let name = name.trim();
  if name.is_empty() || name.chars().count() > 60 {
    return Err("Ponle un nombre de hasta 60 letras.".into());
  }
  let mut sets = load(instance)?;
  let new = capture(name.to_string(), &mods_of(&instance.join("mods")));
  match sets.iter().position(|s| s.name == name) {
    Some(i) => sets[i] = new,
    None if sets.len() >= MAX_SETS => return Err(format!("Como mucho puede haber {MAX_SETS} conjuntos.")),
    None => sets.push(new),
  }
  store(instance, &sets)
}

fn switch_to(instance: &Path, name: &str) -> Result<()> {
  bisect::ensure_not_searching(instance)?;
  let set = load(instance)?.into_iter().find(|s| s.name == name).ok_or("Ese conjunto ya no existe.")?;
  let dir = instance.join("mods");
  let mods = mods_of(&dir);
  let on = mods.iter().filter(|m| wanted(&set, m)).map(|m| m.file.clone()).collect();
  bisect::apply(&dir, &mods.into_iter().map(|m| m.file).collect::<Vec<_>>(), &on)
}

type App<'a> = State<'a, AppState>;

fn list(instance: &Path) -> Result<Vec<SetInfo>> {
  let sets = load(instance)?;
  let mods = if sets.is_empty() { Vec::new() } else { mods_of(&instance.join("mods")) };
  Ok(sets.iter().map(|s| info(s, &mods)).collect())
}

#[tauri::command(async)]
pub fn modsets_list(state: App<'_>, instance_path: String) -> Result<Vec<SetInfo>> {
  list(&resolve_under_launcher_root(&state.db, &instance_path)?)
}

#[tauri::command(async)]
pub fn modset_save(state: App<'_>, instance_path: String, name: String) -> Result<Vec<SetInfo>> {
  let dir = resolve_under_launcher_root(&state.db, &instance_path)?;
  save(&dir, &name)?;
  list(&dir)
}

#[tauri::command(async)]
pub fn modset_use(state: App<'_>, instance_path: String, name: String) -> Result<Vec<SetInfo>> {
  ensure_closed(&state, &instance_path)?;
  let dir = resolve_under_launcher_root(&state.db, &instance_path)?;
  switch_to(&dir, &name)?;
  list(&dir)
}

#[tauri::command(async)]
pub fn modset_delete(state: App<'_>, instance_path: String, name: String) -> Result<Vec<SetInfo>> {
  let dir = resolve_under_launcher_root(&state.db, &instance_path)?;
  let mut sets = load(&dir)?;
  sets.retain(|s| s.name != name);
  store(&dir, &sets)?;
  list(&dir)
}

#[cfg(test)]
mod tests {
  use super::*;
  use std::io::Write;

  fn jar(path: PathBuf, id: &str) {
    let mut z = zip::ZipWriter::new(std::fs::File::create(path).unwrap());
    z.start_file("fabric.mod.json", zip::write::SimpleFileOptions::default()).unwrap();
    write!(z, r#"{{"schemaVersion":1,"id":"{id}","version":"1","name":"{id}"}}"#).unwrap();
    z.finish().unwrap();
  }

  #[test]
  fn sets_survive_updates_and_leave_new_mods_alone() {
    let dir = std::env::temp_dir().join(format!("metta-sets-{}", uuid::Uuid::new_v4()));
    let mods = dir.join("mods");
    std::fs::create_dir_all(&mods).unwrap();
    let on = || mods_of(&mods).into_iter().filter(|m| m.enabled).map(|m| m.file).collect::<Vec<_>>();
    jar(mods.join("iris-1.jar"), "iris");
    jar(mods.join("sodium-1.jar"), "sodium");
    save(&dir, "Con shaders").unwrap();
    std::fs::rename(mods.join("iris-1.jar"), mods.join("iris-1.jar.disabled")).unwrap();
    save(&dir, " Ligero ").unwrap();
    // Se actualiza Iris y llega un mod nuevo.
    std::fs::remove_file(mods.join("iris-1.jar.disabled")).unwrap();
    jar(mods.join("iris-2.jar.disabled"), "iris");
    jar(mods.join("nuevo.jar"), "nuevo");
    let l = list(&dir).unwrap();
    assert_eq!((l[0].active, l[0].turn_on.clone(), l[1].name.as_str(), l[1].active), (false, vec!["iris".to_string()], "Ligero", true));
    switch_to(&dir, "Con shaders").unwrap();
    assert_eq!(on(), ["iris-2.jar", "nuevo.jar", "sodium-1.jar"]);
    switch_to(&dir, "Ligero").unwrap();
    assert_eq!(on(), ["nuevo.jar", "sodium-1.jar"]);
    std::fs::remove_file(mods.join("sodium-1.jar")).unwrap();
    assert_eq!(list(&dir).unwrap()[0].missing, ["sodium"]);
    assert!(save(&dir, "  ").is_err() && switch_to(&dir, "otro").is_err());
    std::fs::remove_dir_all(dir).unwrap();
  }

  #[test]
  fn two_files_of_the_same_mod_are_told_apart() {
    let dir = std::env::temp_dir().join(format!("metta-sets-{}", uuid::Uuid::new_v4()));
    let mods = dir.join("mods");
    std::fs::create_dir_all(&mods).unwrap();
    jar(mods.join("a-1.jar.disabled"), "a");
    jar(mods.join("a-2.jar"), "a");
    save(&dir, "x").unwrap();
    std::fs::rename(mods.join("a-2.jar"), mods.join("a-2.jar.disabled")).unwrap();
    switch_to(&dir, "x").unwrap();
    assert!(mods.join("a-2.jar").exists() && mods.join("a-1.jar.disabled").exists());
    std::fs::remove_dir_all(dir).unwrap();
  }
}
