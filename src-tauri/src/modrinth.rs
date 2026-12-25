//! Modrinth: búsqueda, instalación con dependencias, actualizaciones y modpacks `.mrpack`.

use crate::download::{download_to_path, sha1_file_hex};
use crate::packs::folder_for;
use crate::paths;
use futures_util::{stream, StreamExt};
use reqwest::Client;
use serde::{Deserialize, Serialize};
use std::collections::{BTreeMap, HashMap, HashSet};
use std::path::{Path, PathBuf};
use tauri::{AppHandle, Emitter};

const API: &str = "https://api.modrinth.com/v2";
const PARALLEL: usize = 6;
/// Qué instaló el launcher en cada instancia, para mostrar nombre, icono y versión.
const RECORD: &str = ".metta-content.json";

#[derive(Debug, Clone, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct SearchRequest {
  #[serde(default)]
  pub query: String,
  pub project_type: String,
  pub game_version: Option<String>,
  pub loader: Option<String>,
  #[serde(default)]
  pub categories: Vec<String>,
  /// `relevance`, `downloads`, `follows`, `newest` o `updated`.
  pub sort: Option<String>,
  #[serde(default)]
  pub offset: u32,
  pub limit: Option<u32>,
  /// Solo lo que sirve instalado en un servidor.
  #[serde(default)]
  pub for_server: bool,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all(serialize = "camelCase"))]
pub struct SearchHit {
  pub project_id: String,
  pub slug: Option<String>,
  pub title: String,
  pub description: String,
  pub author: String,
  pub icon_url: Option<String>,
  pub downloads: u64,
  pub follows: u64,
  #[serde(default)]
  pub display_categories: Vec<String>,
  pub date_modified: String,
  #[serde(default)]
  pub client_side: String,
  #[serde(default)]
  pub server_side: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all(serialize = "camelCase"))]
pub struct SearchPage {
  pub hits: Vec<SearchHit>,
  pub offset: u32,
  pub limit: u32,
  pub total_hits: u32,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all(serialize = "camelCase"))]
pub struct GalleryImage {
  pub url: String,
  pub title: Option<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all(serialize = "camelCase"))]
pub struct Project {
  pub id: String,
  pub slug: Option<String>,
  pub project_type: String,
  pub title: String,
  pub description: String,
  #[serde(default)]
  pub body: String,
  pub icon_url: Option<String>,
  pub downloads: u64,
  pub followers: u64,
  #[serde(default)]
  pub categories: Vec<String>,
  #[serde(default)]
  pub game_versions: Vec<String>,
  #[serde(default)]
  pub loaders: Vec<String>,
  #[serde(default)]
  pub gallery: Vec<GalleryImage>,
  pub source_url: Option<String>,
  pub issues_url: Option<String>,
  pub wiki_url: Option<String>,
  pub discord_url: Option<String>,
  pub updated: String,
  /// `required`, `optional`, `unsupported` o `unknown`.
  #[serde(default)]
  pub server_side: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all(serialize = "camelCase"))]
pub struct VersionFile {
  pub url: String,
  pub filename: String,
  pub primary: bool,
  pub size: u64,
  pub hashes: HashMap<String, String>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all(serialize = "camelCase"))]
pub struct Dependency {
  pub version_id: Option<String>,
  pub project_id: Option<String>,
  /// `required`, `optional`, `incompatible` o `embedded`.
  pub dependency_type: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all(serialize = "camelCase"))]
pub struct Version {
  pub id: String,
  pub project_id: String,
  pub name: String,
  pub version_number: String,
  /// `release`, `beta` o `alpha`.
  pub version_type: String,
  pub date_published: String,
  pub downloads: u64,
  pub changelog: Option<String>,
  #[serde(default)]
  pub game_versions: Vec<String>,
  #[serde(default)]
  pub loaders: Vec<String>,
  #[serde(default)]
  pub dependencies: Vec<Dependency>,
  pub files: Vec<VersionFile>,
}

impl Version {
  fn main_file(&self) -> Result<&VersionFile, String> {
    self
      .files
      .iter()
      .find(|f| f.primary)
      .or_else(|| self.files.first())
      .ok_or_else(|| format!("«{}» no tiene archivos para descargar.", self.name))
  }
}

#[derive(Debug, Clone, Serialize, Deserialize, Default)]
#[serde(rename_all = "camelCase")]
pub struct ContentRecord {
  pub project_id: String,
  pub version_id: String,
  pub title: String,
  pub version_number: String,
  pub icon_url: Option<String>,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct InstalledFile {
  pub file_name: String,
  pub title: String,
  pub version_number: String,
  pub dependency: bool,
  /// Archivo anterior del mismo proyecto que se sustituyó.
  pub replaced: Option<String>,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct InstallReport {
  pub installed: Vec<InstalledFile>,
  pub skipped: Vec<String>,
  pub warnings: Vec<String>,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct UpdateInfo {
  pub file_name: String,
  pub enabled: bool,
  pub project_id: String,
  pub title: String,
  pub icon_url: Option<String>,
  pub current_version: String,
  pub new_version: Version,
}

async fn get_json<T: serde::de::DeserializeOwned>(req: reqwest::RequestBuilder) -> Result<T, String> {
  let res = req.send().await.map_err(|e| format!("No se pudo conectar con Modrinth: {e}"))?;
  let status = res.status();
  if status.as_u16() == 404 {
    return Err("Modrinth no tiene ese contenido (puede haberse retirado).".into());
  }
  if status.as_u16() == 429 {
    return Err("Modrinth pide ir más despacio. Espera un minuto y repite.".into());
  }
  if !status.is_success() {
    return Err(format!("Modrinth respondió con un error ({status})."));
  }
  res.json().await.map_err(|e| format!("Respuesta de Modrinth no válida: {e}"))
}

/// Paper también carga los plugins hechos para sus antecesores.
const PLUGIN_LOADERS: [&str; 3] = ["paper", "spigot", "bukkit"];

fn facets(req: &SearchRequest) -> String {
  let mut out: Vec<Vec<String>> = vec![vec![format!("project_type:{}", req.project_type)]];
  if let Some(v) = req.game_version.as_deref().filter(|v| !v.is_empty()) {
    out.push(vec![format!("versions:{v}")]);
  }
  // Shaders y paquetes de recursos no dependen del loader de la instancia.
  if matches!(req.project_type.as_str(), "mod" | "modpack") {
    if let Some(l) = req.loader.as_deref().filter(|l| !l.is_empty() && *l != "vanilla" && *l != "custom") {
      out.push(vec![format!("categories:{l}")]);
    }
  }
  if req.project_type == "plugin" {
    out.push(PLUGIN_LOADERS.iter().map(|l| format!("categories:{l}")).collect());
  } else if req.for_server {
    out.push(vec!["server_side:required".into(), "server_side:optional".into()]);
  }
  out.extend(req.categories.iter().map(|c| vec![format!("categories:{c}")]));
  serde_json::to_string(&out).unwrap_or_default()
}

pub async fn search(http: &Client, req: &SearchRequest) -> Result<SearchPage, String> {
  let limit = req.limit.unwrap_or(20).clamp(1, 100).to_string();
  let offset = req.offset.to_string();
  let facets = facets(req);
  get_json(http.get(format!("{API}/search")).query(&[
    ("query", req.query.trim()),
    ("facets", &facets),
    ("index", req.sort.as_deref().unwrap_or("relevance")),
    ("offset", &offset),
    ("limit", &limit),
  ]))
  .await
}

fn check_id(id: &str) -> Result<&str, String> {
  let ok = !id.is_empty() && id.len() <= 64 && id.chars().all(|c| c.is_ascii_alphanumeric() || "-_.!@$()`+,\"'".contains(c));
  ok.then_some(id).ok_or_else(|| "Identificador de Modrinth no válido.".into())
}

pub async fn project(http: &Client, id: &str) -> Result<Project, String> {
  get_json(http.get(format!("{API}/project/{}", urlencoding::encode(check_id(id)?)))).await
}

async fn projects(http: &Client, ids: &[String]) -> Result<Vec<Project>, String> {
  let mut out = Vec::new();
  for chunk in ids.chunks(100) {
    let ids = serde_json::to_string(chunk).map_err(|e| e.to_string())?;
    let page: Vec<Project> = get_json(http.get(format!("{API}/projects")).query(&[("ids", ids)])).await?;
    out.extend(page);
  }
  Ok(out)
}

pub async fn versions(
  http: &Client,
  id: &str,
  loader: Option<&str>,
  game_version: Option<&str>,
) -> Result<Vec<Version>, String> {
  let mut query: Vec<(&str, String)> = Vec::new();
  if let Some(l) = loader.filter(|l| !l.is_empty()) {
    let loaders = if l == "paper" { PLUGIN_LOADERS.to_vec() } else { vec![l] };
    query.push(("loaders", serde_json::json!(loaders).to_string()));
  }
  if let Some(v) = game_version.filter(|v| !v.is_empty()) {
    query.push(("game_versions", serde_json::json!([v]).to_string()));
  }
  let url = format!("{API}/project/{}/version", urlencoding::encode(check_id(id)?));
  get_json(http.get(url).query(&query)).await
}

pub async fn version(http: &Client, id: &str) -> Result<Version, String> {
  get_json(http.get(format!("{API}/version/{}", urlencoding::encode(check_id(id)?)))).await
}

/// La versión a la que pertenece un archivo; `None` si Modrinth no lo conoce.
pub async fn version_by_hash(http: &Client, sha1: &str) -> Result<Option<Version>, String> {
  let body = serde_json::json!({ "hashes": [sha1], "algorithm": "sha1" });
  Ok(by_hash(http, &body).await?.remove(sha1))
}

async fn by_hash(http: &Client, body: &serde_json::Value) -> Result<HashMap<String, Version>, String> {
  get_json(http.post(format!("{API}/version_files")).json(body)).await
}

/// De esos archivos (SHA-1), los que según Modrinth no funcionan en un servidor.
pub async fn client_only(http: &Client, hashes: &[String]) -> Result<HashSet<String>, String> {
  if hashes.is_empty() {
    return Ok(HashSet::new());
  }
  let found = by_hash(http, &serde_json::json!({ "hashes": hashes, "algorithm": "sha1" })).await?;
  let ids: Vec<String> = found.values().map(|v| v.project_id.clone()).collect::<HashSet<_>>().into_iter().collect();
  let only: HashSet<String> = projects(http, &ids).await?.into_iter().filter(|p| p.server_side == "unsupported").map(|p| p.id).collect();
  Ok(found.into_iter().filter(|(_, v)| only.contains(&v.project_id)).map(|(hash, _)| hash).collect())
}

/// La publicación estable más reciente; si no hay, la beta más reciente.
fn best_version(list: &[Version]) -> Option<&Version> {
  list
    .iter()
    .filter(|v| v.version_type == "release")
    .max_by(|a, b| a.date_published.cmp(&b.date_published))
    .or_else(|| list.iter().max_by(|a, b| a.date_published.cmp(&b.date_published)))
}

/// Identificador de la versión recomendada para ese servidor o instancia.
pub async fn latest(http: &Client, project: &str, loader: &str, game_version: &str) -> Result<Option<String>, String> {
  let list = versions(http, project, Some(loader), Some(game_version)).await?;
  Ok(best_version(&list).map(|v| v.id.clone()))
}

// ─── Registro de contenido instalado ─────────────────────────────────────────

pub fn read_records(instance: &Path) -> BTreeMap<String, ContentRecord> {
  std::fs::read(instance.join(RECORD))
    .ok()
    .and_then(|raw| serde_json::from_slice(&raw).ok())
    .unwrap_or_default()
}

fn write_records(instance: &Path, records: &BTreeMap<String, ContentRecord>) -> Result<(), String> {
  let json = serde_json::to_vec_pretty(records).map_err(|e| e.to_string())?;
  paths::write_atomic(&instance.join(RECORD), &json)
}

/// Olvida los archivos que ya no existen (activos o desactivados).
fn prune_records(instance: &Path, records: &mut BTreeMap<String, ContentRecord>) {
  records.retain(|rel, _| {
    instance.join(rel).exists() || instance.join(format!("{rel}.disabled")).exists()
  });
}

fn remove_installed(root: &Path, instance: &Path, rel: &str) -> Result<bool, String> {
  for candidate in [rel.to_string(), format!("{rel}.disabled")] {
    let path = instance.join(&candidate);
    if path.exists() {
      crate::trash::move_to_trash(root, &path, "mod")?;
      return Ok(true);
    }
  }
  Ok(false)
}

// ─── Instalación ─────────────────────────────────────────────────────────────

pub struct Target<'a> {
  pub app: &'a AppHandle,
  pub http: &'a Client,
  pub root: &'a Path,
  pub instance: &'a Path,
  pub kind: &'a str,
  pub loader: Option<&'a str>,
  pub game_version: Option<&'a str>,
}

/// Solo se descarga de dominios que el formato `.mrpack` permite.
fn check_download_url(url: &str) -> Result<(), String> {
  const ALLOWED: [&str; 4] = [
    "https://cdn.modrinth.com/",
    "https://github.com/",
    "https://raw.githubusercontent.com/",
    "https://gitlab.com/",
  ];
  if ALLOWED.iter().any(|a| url.starts_with(a)) {
    Ok(())
  } else {
    Err(format!("Descarga bloqueada: {url} no es un origen permitido."))
  }
}

/// Instala una versión y, en los mods, las dependencias obligatorias que falten.
pub async fn install(t: &Target<'_>, version_id: &str, with_dependencies: bool) -> Result<InstallReport, String> {
  let folder = folder_for(t.kind)?;
  let mut report = InstallReport { installed: vec![], skipped: vec![], warnings: vec![] };
  // Lo copiado a mano también cuenta: si no, se instalaría dos veces la misma librería.
  let mut records = match identify(t.http, t.instance, t.kind).await {
    Ok(records) => records,
    Err(_) => read_records(t.instance),
  };
  prune_records(t.instance, &mut records);

  let mut queue = vec![(version(t.http, version_id).await?, false)];
  let mut plan: Vec<(Version, bool)> = Vec::new();
  let mut seen: HashSet<String> = HashSet::new();
  while let Some((ver, is_dep)) = queue.pop() {
    if !seen.insert(ver.project_id.clone()) {
      continue;
    }
    if is_dep && records.values().any(|r| r.project_id == ver.project_id) {
      continue;
    }
    if with_dependencies && matches!(t.kind, "mod" | "plugin") {
      for dep in ver.dependencies.iter().filter(|d| d.dependency_type == "required") {
        let known = dep.project_id.as_ref().is_some_and(|p| {
          seen.contains(p) || records.values().any(|r| &r.project_id == p)
        });
        if known {
          continue;
        }
        match resolve_dependency(t, dep).await {
          Ok(v) => queue.push((v, true)),
          Err(e) => report.warnings.push(e),
        }
      }
    }
    for bad in ver.dependencies.iter().filter(|d| d.dependency_type == "incompatible") {
      if let Some(r) = records.values().find(|r| Some(&r.project_id) == bad.project_id.as_ref()) {
        report.warnings.push(format!("«{}» es incompatible con «{}», que ya tienes instalado.", ver.name, r.title));
      }
    }
    plan.push((ver, is_dep));
  }

  let ids: Vec<String> = plan.iter().map(|(v, _)| v.project_id.clone()).collect();
  let titles: HashMap<String, Project> = projects(t.http, &ids)
    .await
    .unwrap_or_default()
    .into_iter()
    .map(|p| (p.id.clone(), p))
    .collect();

  for (ver, dependency) in plan {
    let file = ver.main_file()?;
    check_download_url(&file.url)?;
    crate::worlds::safe_folder(&file.filename)?;
    let rel = format!("{folder}/{}", file.filename);
    let dest = t.instance.join(&rel);
    let project = titles.get(&ver.project_id);
    let title = project.map(|p| p.title.clone()).unwrap_or_else(|| ver.name.clone());
    let previous: Vec<String> = records
      .iter()
      .filter(|(r, c)| c.project_id == ver.project_id && r.starts_with(folder) && **r != rel)
      .map(|(r, _)| r.clone())
      .collect();
    // Un mod desactivado se actualiza y sigue desactivado.
    let off = |r: &str| t.instance.join(format!("{r}.disabled"));
    let was_off = {
      let mine: Vec<&String> = previous.iter().chain([&rel]).collect();
      mine.iter().any(|r| off(r).exists()) && !mine.iter().any(|r| t.instance.join(r).exists())
    };
    let dest = if was_off { off(&rel) } else { dest };
    if was_off {
      report.warnings.push(format!("«{title}» estaba desactivado y sigue así."));
    }
    if dest.exists() && previous.is_empty() && same_hash(&dest, file) {
      report.skipped.push(title.clone());
    } else {
      let sha1 = file.hashes.get("sha1").map(String::as_str);
      download_to_path(t.app, t.http, &format!("modrinth-{}", ver.id), &file.url, &dest, sha1, None).await?;
      // La versión anterior se retira solo cuando la nueva ya está en disco.
      let mut replaced = None;
      for old in previous {
        if remove_installed(t.root, t.instance, &old)? {
          replaced = old.rsplit('/').next().map(String::from);
        }
        records.remove(&old);
      }
      report.installed.push(InstalledFile {
        file_name: file.filename.clone(),
        title: title.clone(),
        version_number: ver.version_number.clone(),
        dependency,
        replaced,
      });
    }
    records.insert(
      rel,
      ContentRecord {
        project_id: ver.project_id.clone(),
        version_id: ver.id.clone(),
        title,
        version_number: ver.version_number.clone(),
        icon_url: project.and_then(|p| p.icon_url.clone()),
      },
    );
    write_records(t.instance, &records)?;
  }
  Ok(report)
}

fn same_hash(path: &Path, file: &VersionFile) -> bool {
  match (file.hashes.get("sha1"), sha1_file_hex(path)) {
    (Some(want), Ok(have)) => want.eq_ignore_ascii_case(&have),
    _ => false,
  }
}

async fn resolve_dependency(t: &Target<'_>, dep: &Dependency) -> Result<Version, String> {
  if let Some(id) = &dep.version_id {
    let exact = version(t.http, id).await?;
    let fits = |want: Option<&str>, has: &[String]| want.is_none_or(|w| has.is_empty() || has.iter().any(|h| h == w));
    // A veces piden una hecha para otro Minecraft: entonces se busca la que toca.
    if dep.project_id.is_none() || (fits(t.game_version, &exact.game_versions) && (t.kind == "plugin" || fits(t.loader, &exact.loaders))) {
      return Ok(exact);
    }
  }
  let id = dep.project_id.as_deref().ok_or("Una dependencia no indica qué proyecto necesita.")?;
  let list = versions(t.http, id, t.loader, t.game_version).await?;
  if let Some(v) = best_version(&list) {
    return Ok(v.clone());
  }
  let name = project(t.http, id).await.map(|p| p.title).unwrap_or_else(|_| id.to_string());
  Err(format!(
    "Falta la dependencia «{name}»: no tiene versión para {} {}.",
    t.loader.unwrap_or("este loader"),
    t.game_version.unwrap_or("")
  ))
}

// ─── Identificar y actualizar ────────────────────────────────────────────────

/// Archivos de una carpeta con su SHA-1: `(nombre, sha1, activo)`, solo los que pida `wanted`.
fn hashed_files(instance: &Path, kind: &str, wanted: impl Fn(&str) -> bool) -> Result<Vec<(String, String, bool)>, String> {
  let dir = instance.join(folder_for(kind)?);
  let mut out = Vec::new();
  for entry in std::fs::read_dir(dir).into_iter().flatten().flatten() {
    let path = entry.path();
    let name = entry.file_name().to_string_lossy().to_string();
    let base = name.strip_suffix(".disabled").unwrap_or(&name).to_string();
    let lower = base.to_lowercase();
    if path.is_file() && (lower.ends_with(".jar") || lower.ends_with(".zip")) && wanted(&base) {
      out.push((base.clone(), sha1_file_hex(&path)?, base == name));
    }
  }
  Ok(out)
}

/// Reconoce en Modrinth los archivos que el usuario copió a mano.
pub async fn identify(http: &Client, instance: &Path, kind: &str) -> Result<BTreeMap<String, ContentRecord>, String> {
  let folder = folder_for(kind)?;
  let mut records = read_records(instance);
  prune_records(instance, &mut records);
  let (dir, k) = (instance.to_path_buf(), kind.to_string());
  let known: HashSet<String> = records.keys().filter_map(|r| r.strip_prefix(folder)?.strip_prefix('/').map(String::from)).collect();
  let unknown = tokio::task::spawn_blocking(move || hashed_files(&dir, &k, |name| !known.contains(name)))
    .await
    .map_err(|e| e.to_string())??;
  if !unknown.is_empty() {
    let hashes: Vec<&String> = unknown.iter().map(|(_, h, _)| h).collect();
    let body = serde_json::json!({ "hashes": hashes, "algorithm": "sha1" });
    let found = by_hash(http, &body).await?;
    let ids: Vec<String> = found.values().map(|v| v.project_id.clone()).collect::<HashSet<_>>().into_iter().collect();
    let info: HashMap<String, Project> = if ids.is_empty() {
      HashMap::new()
    } else {
      projects(http, &ids).await?.into_iter().map(|p| (p.id.clone(), p)).collect()
    };
    for (name, hash, _) in unknown {
      let Some(ver) = found.get(&hash) else { continue };
      let project = info.get(&ver.project_id);
      records.insert(
        format!("{folder}/{name}"),
        ContentRecord {
          project_id: ver.project_id.clone(),
          version_id: ver.id.clone(),
          title: project.map(|p| p.title.clone()).unwrap_or_else(|| ver.name.clone()),
          version_number: ver.version_number.clone(),
          icon_url: project.and_then(|p| p.icon_url.clone()),
        },
      );
    }
  }
  write_records(instance, &records)?;
  Ok(records)
}

/// Hay que cambiar si es más nueva, o si la que está no es para esta versión del juego.
fn worth_it(current: Option<&Version>, new: &Version, hash: &str, game_version: &str) -> bool {
  if new.files.iter().any(|f| f.hashes.get("sha1").is_some_and(|h| h == hash)) {
    return false;
  }
  current.is_none_or(|c| c.id != new.id && (new.date_published > c.date_published || !c.game_versions.iter().any(|v| v == game_version)))
}

pub async fn check_updates(
  http: &Client,
  instance: &Path,
  kind: &str,
  loader: &str,
  game_version: &str,
) -> Result<Vec<UpdateInfo>, String> {
  let folder = folder_for(kind)?;
  let records = identify(http, instance, kind).await?;
  let (dir, k) = (instance.to_path_buf(), kind.to_string());
  let files = tokio::task::spawn_blocking(move || hashed_files(&dir, &k, |_| true))
    .await
    .map_err(|e| e.to_string())??;
  if files.is_empty() {
    return Ok(Vec::new());
  }
  let mut body = serde_json::json!({
    "hashes": files.iter().map(|(_, h, _)| h).collect::<Vec<_>>(),
    "algorithm": "sha1",
    "game_versions": [game_version],
  });
  body["loaders"] = match kind {
    "mod" => serde_json::json!([loader]),
    "plugin" => serde_json::json!(PLUGIN_LOADERS),
    "resourcepack" => serde_json::json!(["minecraft"]),
    _ => serde_json::json!(["iris", "optifine", "canvas", "vanilla"]),
  };
  let newest = |body: serde_json::Value| get_json::<HashMap<String, Version>>(http.post(format!("{API}/version_files/update")).json(&body));
  let mine = by_hash(http, &body).await?;
  let mut latest = newest(body.clone()).await?;
  // Lo más nuevo puede ser una beta: a quien usa la estable se le busca la estable.
  let unstable: Vec<String> = latest
    .iter()
    .filter(|(hash, new)| new.version_type != "release" && mine.get(*hash).is_none_or(|m| m.version_type == "release"))
    .map(|(hash, _)| hash.clone())
    .collect();
  if !unstable.is_empty() {
    body["hashes"] = serde_json::json!(unstable);
    body["version_types"] = serde_json::json!(["release"]);
    let mut stable = newest(body).await?;
    for hash in unstable {
      match stable.remove(&hash).filter(|v| v.version_type == "release") {
        Some(v) => latest.insert(hash, v),
        None => latest.remove(&hash),
      };
    }
  }
  let mut out: Vec<UpdateInfo> = files
    .into_iter()
    .filter_map(|(name, hash, enabled)| {
      let new_version = latest.get(&hash)?.clone();
      let record = records.get(&format!("{folder}/{name}"))?;
      let current = mine.get(&hash);
      worth_it(current, &new_version, &hash, game_version).then(|| UpdateInfo {
        file_name: name,
        enabled,
        project_id: record.project_id.clone(),
        title: record.title.clone(),
        icon_url: record.icon_url.clone(),
        current_version: current.map_or_else(|| record.version_number.clone(), |c| c.version_number.clone()),
        new_version,
      })
    })
    .collect();
  out.sort_by_key(|u| u.title.to_lowercase());
  Ok(out)
}

// ─── Modpacks .mrpack ────────────────────────────────────────────────────────

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct PackIndex {
  pub format_version: u32,
  pub game: String,
  pub version_id: String,
  pub name: String,
  #[serde(skip_serializing_if = "Option::is_none")]
  pub summary: Option<String>,
  pub files: Vec<PackFile>,
  pub dependencies: BTreeMap<String, String>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct PackFile {
  pub path: String,
  pub hashes: BTreeMap<String, String>,
  #[serde(skip_serializing_if = "Option::is_none")]
  pub env: Option<BTreeMap<String, String>>,
  pub downloads: Vec<String>,
  pub file_size: u64,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct PackSummary {
  pub name: String,
  pub version_id: String,
  pub summary: Option<String>,
  pub minecraft_version: String,
  pub loader_type: String,
  pub loader_version: String,
  pub file_count: usize,
  pub download_bytes: u64,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
struct PackProgress<'a> {
  instance_path: &'a str,
  done: usize,
  total: usize,
  detail: String,
}

pub fn read_index(pack: &Path) -> Result<PackIndex, String> {
  let file = std::fs::File::open(pack).map_err(|e| e.to_string())?;
  let mut zip = zip::ZipArchive::new(std::io::BufReader::new(file)).map_err(|e| format!("El modpack no es un ZIP válido: {e}"))?;
  let entry = zip
    .by_name("modrinth.index.json")
    .map_err(|_| "No es un modpack de Modrinth (falta modrinth.index.json).".to_string())?;
  let index: PackIndex = serde_json::from_reader(entry).map_err(|e| format!("Índice del modpack dañado: {e}"))?;
  if index.format_version != 1 || index.game != "minecraft" {
    return Err("Este modpack usa un formato que el launcher aún no entiende.".into());
  }
  Ok(index)
}

fn summarize(index: &PackIndex) -> Result<PackSummary, String> {
  let dep = |k: &str| index.dependencies.get(k).cloned();
  let minecraft_version = dep("minecraft").ok_or("El modpack no indica la versión de Minecraft.")?;
  if dep("quilt-loader").is_some() {
    return Err("Este modpack necesita Quilt, que el launcher todavía no instala.".into());
  }
  let (loader_type, loader_version) = [("fabric-loader", "fabric"), ("neoforge", "neoforge"), ("forge", "forge")]
    .iter()
    .find_map(|(k, name)| dep(k).map(|v| (name.to_string(), v)))
    .unwrap_or_else(|| ("vanilla".into(), minecraft_version.clone()));
  // Forge se guarda como «1.20.1-47.4.0» en el resto del launcher.
  let loader_version = if loader_type == "forge" && !loader_version.starts_with(&minecraft_version) {
    format!("{minecraft_version}-{loader_version}")
  } else {
    loader_version
  };
  let files: Vec<&PackFile> = client_files(index).collect();
  Ok(PackSummary {
    name: index.name.clone(),
    version_id: index.version_id.clone(),
    summary: index.summary.clone(),
    minecraft_version,
    loader_type,
    loader_version,
    file_count: files.len(),
    download_bytes: files.iter().map(|f| f.file_size).sum(),
  })
}

pub fn client_files(index: &PackIndex) -> impl Iterator<Item = &PackFile> {
  index.files.iter().filter(|f| {
    f.env.as_ref().and_then(|e| e.get("client")).map(String::as_str) != Some("unsupported")
  })
}

pub fn inspect_pack(pack: &Path) -> Result<PackSummary, String> {
  summarize(&read_index(pack)?)
}

/// Descarga en `folder` los archivos de un modpack, comprobando su huella.
pub async fn fetch_pack_files(app: &AppHandle, http: &Client, folder: &Path, instance_rel: &str, files: Vec<PackFile>) -> Result<(), String> {
  let total = files.len();
  let mut jobs: Vec<(PackFile, PathBuf)> = Vec::with_capacity(total);
  for f in files {
    let dest = paths::safe_relative(folder, &f.path)?;
    let url = f.downloads.first().ok_or_else(|| format!("«{}» no tiene enlace de descarga.", f.path))?;
    if !f.downloads.iter().any(|u| check_download_url(u).is_ok()) {
      check_download_url(url)?;
    }
    jobs.push((f, dest));
  }
  let emit = |done: usize, detail: String| {
    let _ = app.emit("modpack://progress", PackProgress { instance_path: instance_rel, done, total, detail });
  };
  emit(0, "Descargando archivos del modpack…".into());
  let mut running = stream::iter(jobs.into_iter().map(|(f, dest)| async move {
    let sha1 = f.hashes.get("sha1").map(String::as_str);
    let mut last = String::new();
    for url in &f.downloads {
      if check_download_url(url).is_err() {
        continue;
      }
      match download_to_path(app, http, &format!("mrpack-{}", f.path), url, &dest, sha1, None).await {
        Ok(()) => return Ok(f.path),
        Err(e) => last = e,
      }
    }
    Err(format!("{}: {last}", f.path))
  }))
  .buffer_unordered(PARALLEL);
  let (mut done, mut failed) = (0, Vec::new());
  while let Some(result) = running.next().await {
    match result {
      Ok(path) => {
        done += 1;
        emit(done, path);
      }
      Err(e) => failed.push(e),
    }
  }
  drop(running);
  if !failed.is_empty() {
    return Err(format!("No se pudieron descargar {} archivos:\n{}", failed.len(), failed.join("\n")));
  }
  emit(total, "Copiando configuración…".into());
  Ok(())
}

/// Descarga los archivos del índice y vuelca `overrides/` en la instancia.
pub async fn install_pack(
  app: &AppHandle,
  http: &Client,
  instance: &Path,
  instance_rel: &str,
  pack: &Path,
) -> Result<PackSummary, String> {
  let index = read_index(pack)?;
  let summary = summarize(&index)?;
  let files: Vec<PackFile> = client_files(&index).cloned().collect();
  fetch_pack_files(app, http, instance, instance_rel, files).await?;
  let (pack, dest) = (pack.to_path_buf(), instance.to_path_buf());
  tokio::task::spawn_blocking(move || -> Result<(), String> {
    let file = std::fs::File::open(&pack).map_err(|e| e.to_string())?;
    let mut zip = zip::ZipArchive::new(std::io::BufReader::new(file)).map_err(|e| e.to_string())?;
    paths::unzip_prefix(&mut zip, "overrides/", &dest)?;
    paths::unzip_prefix(&mut zip, "client-overrides/", &dest)?;
    // Sin esto el modpack funciona igual, pero no se podría actualizar.
    if let Err(e) = crate::packupdate::remember(&dest, &pack) {
      eprintln!("[modpack] {e}");
    }
    Ok(())
  })
  .await
  .map_err(|e| e.to_string())??;
  Ok(summary)
}

#[derive(Debug, Clone, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ExportRequest {
  pub name: String,
  pub version: String,
  pub summary: Option<String>,
  pub minecraft_version: String,
  pub loader_type: String,
  pub loader_version: String,
  /// Carpetas y archivos de la instancia que van dentro del paquete.
  pub include: Vec<String>,
}

/// Exporta la instancia. Lo que está en Modrinth va como enlace; el resto, dentro del ZIP.
pub async fn export_pack(http: &Client, instance: &Path, req: ExportRequest, dest: PathBuf) -> Result<PackSummary, String> {
  if req.name.trim().is_empty() || req.version.trim().is_empty() {
    return Err("El modpack necesita nombre y versión.".into());
  }
  let mut files: Vec<(String, PathBuf)> = Vec::new();
  for item in &req.include {
    let path = paths::safe_relative(instance, item)?;
    collect_files(&path, item, &mut files);
  }
  let dir = files.clone();
  let hashes: HashMap<String, String> = tokio::task::spawn_blocking(move || {
    dir
      .iter()
      .filter(|(rel, _)| linkable(rel))
      .filter_map(|(rel, path)| Some((sha1_file_hex(path).ok()?, rel.clone())))
      .collect()
  })
  .await
  .map_err(|e| e.to_string())?;
  let found: HashMap<String, Version> = if hashes.is_empty() {
    HashMap::new()
  } else {
    let body = serde_json::json!({ "hashes": hashes.keys().collect::<Vec<_>>(), "algorithm": "sha1" });
    get_json(http.post(format!("{API}/version_files")).json(&body)).await?
  };
  let mut linked: BTreeMap<String, PackFile> = BTreeMap::new();
  for (hash, rel) in &hashes {
    let Some(file) = found
      .get(hash)
      .and_then(|v| v.files.iter().find(|f| f.hashes.get("sha1") == Some(hash)))
    else {
      continue;
    };
    linked.insert(
      rel.clone(),
      PackFile {
        path: rel.clone(),
        hashes: file.hashes.clone().into_iter().collect(),
        env: None,
        downloads: vec![file.url.clone()],
        file_size: file.size,
      },
    );
  }
  let mut dependencies = BTreeMap::from([("minecraft".to_string(), req.minecraft_version.clone())]);
  let loader_version = req.loader_version.trim_start_matches(&format!("{}-", req.minecraft_version)).to_string();
  match req.loader_type.as_str() {
    "fabric" => dependencies.insert("fabric-loader".into(), loader_version),
    "forge" => dependencies.insert("forge".into(), loader_version),
    "neoforge" => dependencies.insert("neoforge".into(), loader_version),
    _ => None,
  };
  let index = PackIndex {
    format_version: 1,
    game: "minecraft".into(),
    version_id: req.version.trim().into(),
    name: req.name.trim().into(),
    summary: req.summary.filter(|s| !s.trim().is_empty()),
    files: linked.values().cloned().collect(),
    dependencies,
  };
  let summary = summarize(&index)?;
  tokio::task::spawn_blocking(move || write_pack(&dest, &index, &files, &linked))
    .await
    .map_err(|e| e.to_string())??;
  Ok(summary)
}

fn linkable(rel: &str) -> bool {
  ["mods/", "resourcepacks/", "shaderpacks/"].iter().any(|p| rel.starts_with(p))
    && [".jar", ".zip"].iter().any(|e| rel.to_lowercase().ends_with(e))
}

fn collect_files(path: &Path, rel: &str, out: &mut Vec<(String, PathBuf)>) {
  if path.is_file() {
    out.push((rel.to_string(), path.to_path_buf()));
    return;
  }
  for entry in std::fs::read_dir(path).into_iter().flatten().flatten() {
    let name = entry.file_name().to_string_lossy().to_string();
    if entry.file_type().map(|t| !t.is_symlink()).unwrap_or(false) {
      collect_files(&entry.path(), &format!("{rel}/{name}"), out);
    }
  }
}

fn write_pack(
  dest: &Path,
  index: &PackIndex,
  files: &[(String, PathBuf)],
  linked: &BTreeMap<String, PackFile>,
) -> Result<(), String> {
  use std::io::Write;
  let tmp = dest.with_extension("mrpack.part");
  let result = (|| {
    let file = std::fs::File::create(&tmp).map_err(|e| e.to_string())?;
    let mut zip = zip::ZipWriter::new(std::io::BufWriter::new(file));
    zip
      .start_file("modrinth.index.json", zip::write::SimpleFileOptions::default())
      .map_err(|e| e.to_string())?;
    let json = serde_json::to_vec_pretty(index).map_err(|e| e.to_string())?;
    zip.write_all(&json).map_err(|e| e.to_string())?;
    for (rel, path) in files.iter().filter(|(rel, _)| !linked.contains_key(rel)) {
      paths::zip_file(&mut zip, path, &format!("overrides/{rel}"))?;
    }
    zip.finish().map_err(|e| e.to_string())?.flush().map_err(|e| e.to_string())?;
    std::fs::rename(&tmp, dest).map_err(|e| e.to_string())
  })();
  if result.is_err() {
    let _ = std::fs::remove_file(&tmp);
  }
  result
}

#[cfg(test)]
mod tests {
  use super::*;

  fn ver(id: &str, kind: &str, date: &str) -> Version {
    Version {
      id: id.into(),
      project_id: "p".into(),
      name: id.into(),
      version_number: "1".into(),
      version_type: kind.into(),
      date_published: date.into(),
      downloads: 0,
      changelog: None,
      game_versions: vec![],
      loaders: vec![],
      dependencies: vec![],
      files: vec![],
    }
  }

  fn index(deps: &[(&str, &str)]) -> PackIndex {
    PackIndex {
      format_version: 1,
      game: "minecraft".into(),
      version_id: "1".into(),
      name: "Pack".into(),
      summary: None,
      files: vec![],
      dependencies: deps.iter().map(|(a, b)| (a.to_string(), b.to_string())).collect(),
    }
  }

  #[test]
  fn prefers_stable_versions() {
    let list = [ver("beta", "beta", "2026-05"), ver("old", "release", "2025-01"), ver("new", "release", "2026-01")];
    assert_eq!(best_version(&list).unwrap().id, "new");
    assert_eq!(best_version(&list[..1]).unwrap().id, "beta");
    assert!(best_version(&[]).is_none());
  }

  #[test]
  fn updates_never_go_backwards() {
    let at = |id: &str, date: &str, game: &str| Version { game_versions: vec![game.into()], ..ver(id, "release", date) };
    let mine = at("b", "2026-02", "1.21.1");
    assert!(worth_it(Some(&mine), &at("c", "2026-03", "1.21.1"), "x", "1.21.1"));
    assert!(!worth_it(Some(&mine), &at("a", "2026-01", "1.21.1"), "x", "1.21.1"));
    assert!(!worth_it(Some(&mine), &mine, "x", "1.21.1"));
    // La instalada es para otro Minecraft: la suya vale aunque sea anterior.
    assert!(worth_it(Some(&at("n", "2026-05", "1.21.8")), &at("a", "2026-01", "1.21.1"), "x", "1.21.1"));
    let mut same = at("z", "2026-09", "1.21.1");
    same.files.push(VersionFile { url: String::new(), filename: "z.jar".into(), primary: true, size: 1, hashes: HashMap::from([("sha1".into(), "x".into())]) });
    assert!(!worth_it(None, &same, "x", "1.21.1"));
  }

  #[test]
  fn facets_skip_loader_for_shaders() {
    let mut req = SearchRequest {
      query: String::new(),
      project_type: "mod".into(),
      game_version: Some("1.21.8".into()),
      loader: Some("fabric".into()),
      categories: vec!["optimization".into()],
      sort: None,
      offset: 0,
      limit: None,
      for_server: false,
    };
    assert_eq!(
      facets(&req),
      r#"[["project_type:mod"],["versions:1.21.8"],["categories:fabric"],["categories:optimization"]]"#
    );
    req.for_server = true;
    assert!(facets(&req).contains(r#"["server_side:required","server_side:optional"]"#));
    req.project_type = "plugin".into();
    assert!(facets(&req).contains(r#"["categories:paper","categories:spigot","categories:bukkit"]"#));
    req.for_server = false;
    req.project_type = "shader".into();
    assert!(!facets(&req).contains("fabric"));
    req.project_type = "mod".into();
    req.loader = Some("vanilla".into());
    assert!(!facets(&req).contains("vanilla"));
  }

  #[test]
  fn pack_loaders() {
    let s = summarize(&index(&[("minecraft", "1.20.1"), ("forge", "47.4.0")])).unwrap();
    assert_eq!((s.loader_type.as_str(), s.loader_version.as_str()), ("forge", "1.20.1-47.4.0"));
    let s = summarize(&index(&[("minecraft", "1.21.8"), ("fabric-loader", "0.17.2")])).unwrap();
    assert_eq!((s.loader_type.as_str(), s.loader_version.as_str()), ("fabric", "0.17.2"));
    assert_eq!(summarize(&index(&[("minecraft", "1.21")])).unwrap().loader_type, "vanilla");
    assert!(summarize(&index(&[("minecraft", "1.21"), ("quilt-loader", "0.2")])).is_err());
    assert!(summarize(&index(&[])).is_err());
  }

  #[test]
  fn server_only_files_are_ignored() {
    let mut i = index(&[("minecraft", "1.21")]);
    let file = |path: &str, client: Option<&str>| PackFile {
      path: path.into(),
      hashes: BTreeMap::new(),
      env: client.map(|c| BTreeMap::from([("client".to_string(), c.to_string())])),
      downloads: vec![],
      file_size: 10,
    };
    i.files = vec![file("mods/a.jar", None), file("mods/b.jar", Some("unsupported")), file("mods/c.jar", Some("required"))];
    let s = summarize(&i).unwrap();
    assert_eq!((s.file_count, s.download_bytes), (2, 20));
  }

  #[test]
  fn only_trusted_download_hosts() {
    assert!(check_download_url("https://cdn.modrinth.com/data/x.jar").is_ok());
    assert!(check_download_url("http://cdn.modrinth.com/x").is_err());
    assert!(check_download_url("https://cdn.modrinth.com.evil.net/x").is_err());
    assert!(check_download_url("file:///etc/passwd").is_err());
  }

  #[test]
  fn written_pack_can_be_inspected() {
    let root = std::env::temp_dir().join(format!("metta-mr-{}", uuid::Uuid::new_v4()));
    std::fs::create_dir_all(root.join("inst/config")).unwrap();
    std::fs::write(root.join("inst/config/a.toml"), b"x=1").unwrap();
    let mut files = Vec::new();
    collect_files(&root.join("inst/config"), "config", &mut files);
    let dest = root.join("pack.mrpack");
    let i = index(&[("minecraft", "1.21.8"), ("neoforge", "21.8.1")]);
    write_pack(&dest, &i, &files, &BTreeMap::new()).unwrap();
    assert_eq!(inspect_pack(&dest).unwrap().loader_type, "neoforge");
    let mut z = zip::ZipArchive::new(std::fs::File::open(&dest).unwrap()).unwrap();
    assert!(z.by_name("overrides/config/a.toml").is_ok());
    std::fs::remove_dir_all(root).unwrap();
  }

  #[test]
  fn records_forget_missing_files_but_keep_disabled() {
    let root = std::env::temp_dir().join(format!("metta-rec-{}", uuid::Uuid::new_v4()));
    std::fs::create_dir_all(root.join("mods")).unwrap();
    std::fs::write(root.join("mods/a.jar.disabled"), b"").unwrap();
    let mut r = BTreeMap::from([
      ("mods/a.jar".to_string(), ContentRecord::default()),
      ("mods/b.jar".to_string(), ContentRecord::default()),
    ]);
    prune_records(&root, &mut r);
    assert_eq!(r.keys().collect::<Vec<_>>(), ["mods/a.jar"]);
    write_records(&root, &r).unwrap();
    assert_eq!(read_records(&root).len(), 1);
    std::fs::remove_dir_all(root).unwrap();
  }

  /// Contra la API real: `cargo test live_ -- --ignored`.
  #[tokio::test]
  #[ignore = "necesita internet"]
  async fn live_search_versions_and_updates() {
    let http = Client::builder().user_agent("MettaLauncher-tests").build().unwrap();
    let req: SearchRequest = serde_json::from_value(serde_json::json!({
      "query": "sodium", "projectType": "mod", "gameVersion": "1.21.1", "loader": "fabric", "limit": 5
    }))
    .unwrap();
    let page = search(&http, &req).await.unwrap();
    let hit = page.hits.iter().find(|h| h.slug.as_deref() == Some("sodium")).expect("sodium");
    let info = project(&http, &hit.project_id).await.unwrap();
    assert_eq!(info.title, "Sodium");
    let list = versions(&http, &hit.project_id, Some("fabric"), Some("1.21.1")).await.unwrap();
    let best = best_version(&list).unwrap();
    check_download_url(&best.main_file().unwrap().url).unwrap();

    // Un archivo real copiado a mano debe reconocerse y ofrecer actualización.
    let old = list.last().unwrap();
    let file = old.main_file().unwrap();
    let root = std::env::temp_dir().join(format!("metta-live-{}", uuid::Uuid::new_v4()));
    std::fs::create_dir_all(root.join("mods")).unwrap();
    let raw = http.get(&file.url).send().await.unwrap().bytes().await.unwrap();
    std::fs::write(root.join("mods/copiado.jar"), &raw).unwrap();
    let found = identify(&http, &root, "mod").await.unwrap();
    assert_eq!(found["mods/copiado.jar"].title, "Sodium");
    let updates = check_updates(&http, &root, "mod", "fabric", "1.21.1").await.unwrap();
    assert_eq!(updates.len(), (old.id != best.id) as usize);
    std::fs::remove_dir_all(root).unwrap();
  }
}
