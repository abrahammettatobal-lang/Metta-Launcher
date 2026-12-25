//! Cambiar de versión un modpack instalado sin perder lo que la persona ha tocado.
//!
//! Se comparan tres cosas: lo que puso el modpack, lo que trae la versión nueva
//! y lo que hay ahora en la carpeta.

use crate::modrinth::{self, PackSummary, Version};
use crate::{bisect, commands::ensure_closed, download, launcher_root_path, paths, resolve_under_launcher_root, trash, AppState};
use serde::{Deserialize, Serialize};
use std::collections::{BTreeMap, BTreeSet};
use std::path::{Path, PathBuf};
use tauri::{AppHandle, State};

type Result<T> = std::result::Result<T, String>;
type App<'a> = State<'a, AppState>;

const RECORD: &str = ".metta-pack.json";
const STAGING: &str = ".metta/pack-nuevo";

/// Lo que puso el modpack en la instancia.
#[derive(Debug, Clone, Default, Serialize, Deserialize, PartialEq)]
#[serde(rename_all = "camelCase", default)]
pub struct Installed {
  pub name: String,
  pub version: String,
  /// Huella del `.mrpack`: con ella Modrinth dice qué proyecto es.
  pub sha1: String,
  pub project_id: Option<String>,
  pub version_id: Option<String>,
  /// Ruta dentro de la instancia → huella del contenido.
  pub files: BTreeMap<String, String>,
  /// Ruta → proyecto de Modrinth. Así se sabe qué mod era uno que ya no está.
  pub projects: BTreeMap<String, String>,
}

/// Un archivo que trae un modpack.
#[derive(Debug, Clone, PartialEq)]
struct Item {
  sha1: String,
  /// Proyecto de Modrinth, si se descarga de allí.
  project: Option<String>,
}

#[derive(Debug, Clone, Copy, PartialEq, Serialize)]
#[serde(rename_all = "camelCase")]
pub enum Action {
  Add,
  Replace,
  Remove,
  /// La persona lo ha cambiado: se queda el suyo.
  Keep,
  /// La persona lo quitó: no vuelve.
  Skip,
}

#[derive(Debug, Clone, PartialEq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Step {
  pub path: String,
  pub action: Action,
  /// Estaba desactivado y lo seguirá estando.
  pub disabled: bool,
}

#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Plan {
  pub pack: PackSummary,
  pub steps: Vec<Step>,
  pub download_bytes: u64,
}

#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct PackState {
  pub installed: Installed,
  pub versions: Vec<Version>,
}

/// `https://cdn.modrinth.com/data/<proyecto>/versions/…`
fn project_of(url: &str) -> Option<String> {
  url.strip_prefix("https://cdn.modrinth.com/data/")?.split('/').next().filter(|p| !p.is_empty()).map(String::from)
}

fn is_content(path: &str) -> bool {
  ["mods/", "resourcepacks/", "shaderpacks/"].iter().any(|d| path.starts_with(d))
}

struct Disk {
  sha1: String,
  disabled: bool,
}

/// Qué hacer con cada archivo. `disk` mira la carpeta y `twins` dice qué archivos
/// de la persona son del mismo proyecto que uno del modpack.
fn compare(old: &BTreeMap<String, String>, new: &BTreeMap<String, Item>, disk: &dyn Fn(&str) -> Option<Disk>, twins: &dyn Fn(&str) -> Vec<String>) -> Vec<Step> {
  let mut out: Vec<Step> = Vec::new();
  let all: BTreeSet<&String> = old.keys().chain(new.keys()).collect();
  for path in all {
    let now = disk(path);
    let disabled = now.as_ref().is_some_and(|d| d.disabled);
    let mut add = |action| out.push(Step { path: path.clone(), action, disabled });
    match (old.get(path), new.get(path), now) {
      // Igual en las dos versiones: lo que haya hecho la persona se respeta.
      (Some(a), Some(b), _) if *a == b.sha1 => {}
      (_, Some(b), Some(d)) if d.sha1 == b.sha1 => {}
      (Some(a), Some(_), Some(d)) => add(if d.sha1 == *a || is_content(path) { Action::Replace } else { Action::Keep }),
      (Some(_), Some(_), None) => add(Action::Skip),
      (None, Some(_), Some(_)) => add(if is_content(path) { Action::Replace } else { Action::Keep }),
      (None, Some(_), None) => add(Action::Add),
      (Some(a), None, Some(d)) => add(if d.sha1 == *a || is_content(path) { Action::Remove } else { Action::Keep }),
      (Some(_), None, None) | (None, None, _) => {}
    }
  }
  // Los mods llevan la versión en el nombre: uno quitado y otro añadido del mismo
  // proyecto son una actualización, y hay que mirar qué hizo la persona con el suyo.
  let mut extra: Vec<Step> = Vec::new();
  for step in out.iter_mut().filter(|s| s.action == Action::Add) {
    let Some(project) = new.get(&step.path).and_then(|i| i.project.as_deref()) else { continue };
    for twin in twins(project) {
      if twin == step.path || new.contains_key(&twin) {
        continue;
      }
      let there = disk(&twin);
      step.disabled |= there.as_ref().is_some_and(|d| d.disabled);
      match (old.contains_key(&twin), there) {
        // Lo borró: tampoco quiere el nuevo.
        (true, None) if !twins(project).iter().any(|t| disk(t).is_some()) => step.action = Action::Skip,
        // Lo actualizó por su cuenta.
        (false, Some(_)) => extra.push(Step { path: twin, action: Action::Remove, disabled: false }),
        _ => {}
      }
    }
  }
  out.extend(extra);
  out.sort_by(|a, b| a.path.cmp(&b.path));
  out.dedup_by(|a, b| a.path == b.path);
  out
}

fn on_disk(instance: &Path, rel: &str) -> Option<Disk> {
  [(rel.to_string(), false), (format!("{rel}.disabled"), true)].into_iter().find_map(|(name, disabled)| {
    let path = paths::safe_relative(instance, &name).ok()?;
    path.is_file().then(|| download::sha1_file_hex(&path).ok()).flatten().map(|sha1| Disk { sha1, disabled })
  })
}

pub fn read(instance: &Path) -> Option<Installed> {
  serde_json::from_slice(&std::fs::read(instance.join(RECORD)).ok()?).ok()
}

fn save(instance: &Path, record: &Installed) -> Result<()> {
  paths::write_atomic(&instance.join(RECORD), &serde_json::to_vec_pretty(record).map_err(|e| e.to_string())?)
}

/// Quita la carpeta de trabajo, y la que la contiene si no guarda nada más.
fn clean(instance: &Path) {
  let staging = instance.join(STAGING);
  let _ = std::fs::remove_dir_all(&staging);
  if let Some(parent) = staging.parent() {
    let _ = std::fs::remove_dir(parent);
  }
}

fn unpack(pack: &Path, dest: &Path) -> Result<()> {
  let file = std::fs::File::open(pack).map_err(|e| e.to_string())?;
  let mut zip = zip::ZipArchive::new(std::io::BufReader::new(file)).map_err(|e| e.to_string())?;
  paths::unzip_prefix(&mut zip, "overrides/", dest)?;
  paths::unzip_prefix(&mut zip, "client-overrides/", dest)?;
  Ok(())
}

fn walk(dir: &Path, rel: &str, out: &mut Vec<String>) {
  for e in std::fs::read_dir(dir).into_iter().flatten().flatten() {
    let name = format!("{rel}{}", e.file_name().to_string_lossy());
    match e.file_type() {
      Ok(t) if t.is_dir() => walk(&e.path(), &format!("{name}/"), out),
      Ok(t) if t.is_file() => out.push(name),
      _ => {}
    }
  }
}

/// Todo lo que trae un modpack, con los archivos sueltos ya sacados en `loose`.
fn contents(pack: &Path, loose: &Path) -> Result<BTreeMap<String, Item>> {
  let index = modrinth::read_index(pack)?;
  let mut out = BTreeMap::new();
  for f in modrinth::client_files(&index) {
    let sha1 = f.hashes.get("sha1").cloned().unwrap_or_default().to_lowercase();
    out.insert(f.path.replace('\\', "/"), Item { sha1, project: f.downloads.iter().find_map(|u| project_of(u)) });
  }
  let _ = std::fs::remove_dir_all(loose);
  unpack(pack, loose)?;
  let mut names = Vec::new();
  walk(loose, "", &mut names);
  for name in names {
    let sha1 = download::sha1_file_hex(&loose.join(&name))?;
    out.insert(name, Item { sha1, project: None });
  }
  Ok(out)
}

fn record_of(pack: &Path, summary: &PackSummary, items: &BTreeMap<String, Item>) -> Result<Installed> {
  Ok(Installed {
    name: summary.name.clone(),
    version: summary.version_id.clone(),
    sha1: download::sha1_file_hex(pack)?,
    files: items.iter().map(|(k, v)| (k.clone(), v.sha1.clone())).collect(),
    projects: items.iter().filter_map(|(k, v)| Some((k.clone(), v.project.clone()?))).collect(),
    ..Default::default()
  })
}

/// Apunta lo que acaba de instalar un modpack, para poder actualizarlo después.
pub fn remember(instance: &Path, pack: &Path) -> Result<()> {
  let staging = instance.join(STAGING);
  let result = contents(pack, &staging).and_then(|items| save(instance, &record_of(pack, &modrinth::inspect_pack(pack)?, &items)?));
  clean(instance);
  result
}

fn plan_for(instance: &Path, pack: &Path, loose: &Path) -> Result<(Plan, BTreeMap<String, Item>)> {
  let old = read(instance).ok_or("Esta instancia no viene de un modpack de Modrinth.")?;
  let items = contents(pack, loose)?;
  let records = modrinth::read_records(instance);
  let twins = |project: &str| -> Vec<String> {
    let mine = records.iter().filter(|(_, r)| r.project_id == project).map(|(p, _)| p);
    let packs = old.projects.iter().filter(|(_, p)| *p == project).map(|(p, _)| p);
    mine.chain(packs).cloned().collect::<BTreeSet<_>>().into_iter().collect()
  };
  let steps = compare(&old.files, &items, &|p| on_disk(instance, p), &twins);
  let index = modrinth::read_index(pack)?;
  let wanted: BTreeSet<&str> = steps.iter().filter(|s| matches!(s.action, Action::Add | Action::Replace)).map(|s| s.path.as_str()).collect();
  let download_bytes = modrinth::client_files(&index).filter(|f| wanted.contains(f.path.as_str())).map(|f| f.file_size).sum();
  Ok((Plan { pack: modrinth::inspect_pack(pack)?, steps, download_bytes }, items))
}

/// Con todo ya descargado en `ready`, cambia los archivos. Lo que se quita va a la papelera.
fn apply(root: &Path, instance: &Path, ready: &Path, steps: &[Step]) -> Result<()> {
  let current = |rel: &str| -> Result<Option<PathBuf>> {
    let path = paths::safe_relative(instance, rel)?;
    let off = paths::safe_relative(instance, &format!("{rel}.disabled"))?;
    Ok([path, off].into_iter().find(|p| p.is_file()))
  };
  let bring: Vec<&Step> = steps.iter().filter(|s| matches!(s.action, Action::Add | Action::Replace)).collect();
  // Antes de tocar nada: que no falte ninguno.
  if let Some(s) = bring.iter().find(|s| !ready.join(&s.path).is_file()) {
    return Err(format!("Falta «{}» en la descarga.", s.path));
  }
  for s in steps.iter().filter(|s| matches!(s.action, Action::Remove | Action::Replace)) {
    if let Some(path) = current(&s.path)? {
      trash::move_to_trash(root, &path, if s.path.starts_with("mods/") { "mod" } else { "file" })?;
    }
  }
  for s in bring {
    let name = if s.disabled { format!("{}.disabled", s.path) } else { s.path.clone() };
    let dest = paths::safe_relative(instance, &name)?;
    if let Some(dir) = dest.parent() {
      std::fs::create_dir_all(dir).map_err(|e| e.to_string())?;
    }
    std::fs::rename(ready.join(&s.path), &dest).map_err(|e| format!("{}: {e}", s.path))?;
  }
  Ok(())
}

fn place(state: &AppState, instance: &str) -> Result<PathBuf> {
  let dir = resolve_under_launcher_root(&state.db, instance)?;
  dir.is_dir().then_some(dir).ok_or_else(|| "Esa instancia ya no existe.".into())
}

async fn blocking<T: Send + 'static>(work: impl FnOnce() -> Result<T> + Send + 'static) -> Result<T> {
  tokio::task::spawn_blocking(work).await.map_err(|e| e.to_string())?
}

/// Modpack instalado y sus versiones; `None` si la instancia no viene de uno.
#[tauri::command]
pub async fn pack_state(state: App<'_>, instance_path: String) -> Result<Option<PackState>> {
  let dir = place(&state, &instance_path)?;
  let Some(mut installed) = read(&dir) else { return Ok(None) };
  if installed.project_id.is_none() && !installed.sha1.is_empty() {
    if let Some(v) = modrinth::version_by_hash(&state.http, &installed.sha1).await? {
      installed.project_id = Some(v.project_id);
      installed.version_id = Some(v.id);
      save(&dir, &installed)?;
    }
  }
  let versions = match &installed.project_id {
    Some(id) => modrinth::versions(&state.http, id, None, None).await?,
    None => Vec::new(),
  };
  Ok(Some(PackState { installed: Installed { files: BTreeMap::new(), projects: BTreeMap::new(), ..installed }, versions }))
}

#[tauri::command(async)]
pub fn pack_installed(state: App<'_>, instance_path: String) -> Result<bool> {
  Ok(read(&place(&state, &instance_path)?).is_some())
}

/// Relaciona una instancia de antes con la versión del modpack de la que salió.
#[tauri::command]
pub async fn pack_link(state: App<'_>, instance_path: String, pack: String) -> Result<()> {
  let dir = place(&state, &instance_path)?;
  blocking(move || remember(&dir, Path::new(&pack))).await
}

#[tauri::command]
pub async fn pack_plan(state: App<'_>, instance_path: String, pack: String) -> Result<Plan> {
  let dir = place(&state, &instance_path)?;
  // Sin saber de qué proyecto es cada mod, los actualizados a mano quedarían repetidos.
  if let Err(e) = modrinth::identify(&state.http, &dir, "mod").await {
    eprintln!("[pack] identificar mods: {e}");
  }
  blocking(move || {
    let staging = dir.join(STAGING);
    let plan = plan_for(&dir, Path::new(&pack), &staging).map(|p| p.0);
    clean(&dir);
    plan
  })
  .await
}

#[tauri::command]
pub async fn pack_update(app: AppHandle, state: App<'_>, instance_path: String, pack: String) -> Result<PackSummary> {
  ensure_closed(&state, &instance_path)?;
  let dir = place(&state, &instance_path)?;
  bisect::ensure_not_searching(&dir)?;
  let root = launcher_root_path(&state.db);
  let staging = dir.join(STAGING);
  let work = async {
    let (d, p, s) = (dir.clone(), PathBuf::from(&pack), staging.clone());
    let (plan, items) = blocking(move || plan_for(&d, &p, &s)).await?;
    let wanted: BTreeSet<&str> = plan.steps.iter().filter(|s| matches!(s.action, Action::Add | Action::Replace)).map(|s| s.path.as_str()).collect();
    let index = modrinth::read_index(Path::new(&pack))?;
    let files = modrinth::client_files(&index).filter(|f| wanted.contains(f.path.as_str()) && !staging.join(&f.path).is_file()).cloned().collect();
    // Todo se descarga aparte: si algo falla, la instancia sigue como estaba.
    modrinth::fetch_pack_files(&app, &state.http, &staging, &instance_path, files).await?;
    ensure_closed(&state, &instance_path)?;
    let (d, r, s, p) = (dir.clone(), root, staging.clone(), PathBuf::from(&pack));
    blocking(move || {
      apply(&r, &d, &s, &plan.steps)?;
      save(&d, &record_of(&p, &plan.pack, &items)?)?;
      Ok(plan.pack)
    })
    .await
  };
  let result = work.await;
  clean(&dir);
  result
}

#[cfg(test)]
mod tests {
  use super::*;
  use std::io::Write;

  fn item(sha1: &str, project: Option<&str>) -> Item {
    Item { sha1: sha1.into(), project: project.map(String::from) }
  }

  fn run(old: &[(&str, &str)], new: &[(&str, &str, Option<&str>)], disk: &[(&str, &str, bool)], records: &[(&str, &str)]) -> Vec<(String, Action, bool)> {
    let old = old.iter().map(|(p, s)| (p.to_string(), s.to_string())).collect();
    let new = new.iter().map(|(p, s, r)| (p.to_string(), item(s, *r))).collect();
    let on = |p: &str| disk.iter().find(|d| d.0 == p).map(|d| Disk { sha1: d.1.into(), disabled: d.2 });
    let twins = |project: &str| records.iter().filter(|r| r.1 == project).map(|r| r.0.to_string()).collect();
    compare(&old, &new, &on, &twins).into_iter().map(|s| (s.path, s.action, s.disabled)).collect()
  }

  #[test]
  fn what_the_player_changed_is_kept() {
    use Action::*;
    let old = [("config/a", "1"), ("config/b", "1"), ("config/c", "1"), ("config/d", "1"), ("config/e", "1"), ("config/f", "1")];
    let new = [("config/a", "2", None), ("config/b", "2", None), ("config/c", "2", None), ("config/d", "1", None), ("config/g", "1", None), ("config/h", "1", None)];
    let disk = [("config/a", "1", false), ("config/b", "mio", false), ("config/d", "mio", false), ("config/e", "1", false), ("config/f", "mio", false), ("config/h", "mio", false)];
    let got = run(&old, &new, &disk, &[]);
    let want = [("config/a", Replace), ("config/b", Keep), ("config/c", Skip), ("config/e", Remove), ("config/f", Keep), ("config/g", Add), ("config/h", Keep)];
    assert_eq!(got, want.map(|(p, a)| (p.to_string(), a, false)));
  }

  #[test]
  fn mods_follow_their_project() {
    use Action::*;
    let (old, new) = ([("mods/s-1.jar", "1")], [("mods/s-2.jar", "2", Some("S"))]);
    let step = |p: &str, a, d| (p.to_string(), a, d);
    // Lo normal: fuera el viejo y dentro el nuevo.
    assert_eq!(run(&old, &new, &[("mods/s-1.jar", "1", false)], &[("mods/s-1.jar", "S")]), [step("mods/s-1.jar", Remove, false), step("mods/s-2.jar", Add, false)]);
    // Desactivado: el nuevo llega desactivado.
    assert_eq!(run(&old, &new, &[("mods/s-1.jar", "1", true)], &[("mods/s-1.jar", "S")]), [step("mods/s-1.jar", Remove, true), step("mods/s-2.jar", Add, true)]);
    // Borrado por la persona: no vuelve.
    assert_eq!(run(&old, &new, &[], &[("mods/s-1.jar", "S")]), [step("mods/s-2.jar", Skip, false)]);
    // Ya actualizado a mano: no quedan los dos.
    assert_eq!(run(&old, &new, &[("mods/s-1.5.jar", "x", false)], &[("mods/s-1.5.jar", "S")]), [step("mods/s-1.5.jar", Remove, false), step("mods/s-2.jar", Add, false)]);
    // Los que puso la persona y no son del modpack ni se miran.
    assert_eq!(run(&old, &new, &[("mods/s-1.jar", "1", false), ("mods/mio.jar", "9", false)], &[("mods/mio.jar", "M"), ("mods/s-1.jar", "S")]).len(), 2);
    assert_eq!(run(&old, &old.map(|(p, s)| (p, s, None)), &[], &[]), []);
  }

  fn pack(dir: &Path, name: &str, version: &str, loose: &[(&str, &str)]) -> PathBuf {
    let path = dir.join(name);
    let mut zip = zip::ZipWriter::new(std::fs::File::create(&path).unwrap());
    let o = zip::write::SimpleFileOptions::default();
    zip.start_file("modrinth.index.json", o).unwrap();
    let index = serde_json::json!({"formatVersion": 1, "game": "minecraft", "versionId": version, "name": "Prueba", "files": [], "dependencies": {"minecraft": "1.21", "fabric-loader": "0.16"}});
    zip.write_all(index.to_string().as_bytes()).unwrap();
    for (p, body) in loose {
      zip.start_file(format!("overrides/{p}"), o).unwrap();
      zip.write_all(body.as_bytes()).unwrap();
    }
    zip.finish().unwrap();
    path
  }

  #[test]
  fn a_deleted_mod_is_remembered_by_its_project() {
    let summary = PackSummary { name: "P".into(), version_id: "1".into(), summary: None, minecraft_version: "1.21".into(), loader_type: "fabric".into(), loader_version: "0".into(), file_count: 1, download_bytes: 0 };
    let file = std::env::temp_dir().join(format!("metta-huella-{}", uuid::Uuid::new_v4()));
    std::fs::write(&file, "x").unwrap();
    let items = [("mods/s-1.jar".to_string(), item("1", Some("S"))), ("config/a".to_string(), item("2", None))].into();
    let r = record_of(&file, &summary, &items).unwrap();
    assert_eq!((r.files.len(), r.projects), (2, [("mods/s-1.jar".to_string(), "S".to_string())].into()));
    std::fs::remove_file(file).unwrap();
  }

  #[test]
  fn a_whole_update_on_disk() {
    let root = std::env::temp_dir().join(format!("metta-pack-{}", uuid::Uuid::new_v4()));
    let dir = root.join("instances/a");
    std::fs::create_dir_all(&dir).unwrap();
    let v1 = pack(&root, "1.mrpack", "1", &[("config/a.toml", "uno"), ("config/b.toml", "uno"), ("mods/viejo.jar", "viejo")]);
    let v2 = pack(&root, "2.mrpack", "2", &[("config/a.toml", "dos"), ("config/b.toml", "dos"), ("mods/nuevo.jar", "nuevo")]);
    unpack(&v1, &dir).unwrap();
    remember(&dir, &v1).unwrap();
    std::fs::write(dir.join("config/b.toml"), "mío").unwrap();
    std::fs::write(dir.join("mods/mio.jar"), "mío").unwrap();
    let staging = dir.join(STAGING);
    let (plan, items) = plan_for(&dir, &v2, &staging).unwrap();
    assert_eq!((plan.pack.version_id.as_str(), plan.steps.len()), ("2", 4));
    // Si falta algo de la descarga no se toca nada.
    let lost = [Step { path: "mods/no.jar".into(), action: Action::Add, disabled: false }, Step { path: "mods/viejo.jar".into(), action: Action::Remove, disabled: false }];
    assert!(apply(&root, &dir, &staging, &lost).is_err() && dir.join("mods/viejo.jar").exists());
    apply(&root, &dir, &staging, &plan.steps).unwrap();
    save(&dir, &record_of(&v2, &plan.pack, &items).unwrap()).unwrap();
    let text = |p: &str| std::fs::read_to_string(dir.join(p)).unwrap();
    assert_eq!((text("config/a.toml"), text("config/b.toml"), text("mods/nuevo.jar"), text("mods/mio.jar")), ("dos".into(), "mío".into(), "nuevo".into(), "mío".into()));
    assert!(!dir.join("mods/viejo.jar").exists());
    assert_eq!(trash::list(&root).len(), 2);
    // Volver a la misma versión no cambia nada más que lo que sigue siendo distinto.
    assert_eq!(plan_for(&dir, &v2, &staging).unwrap().0.steps, []);
    std::fs::remove_dir_all(root).unwrap();
  }

  #[test]
  fn projects_come_from_the_link() {
    assert_eq!(project_of("https://cdn.modrinth.com/data/AANobbMI/versions/x/sodium.jar").as_deref(), Some("AANobbMI"));
    assert_eq!(project_of("https://github.com/a/b"), None);
  }
}
