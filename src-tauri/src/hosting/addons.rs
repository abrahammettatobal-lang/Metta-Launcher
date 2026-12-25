//! Plugins (Paper) y mods (Fabric, Forge y NeoForge) de un servidor propio.

use super::{dir_of, must_be_off, read_config, root, source, App, Result};
use crate::modrinth;
use serde::Serialize;
use std::io::Read;
use std::path::{Path, PathBuf};
use tauri::AppHandle;

#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Addon {
  pub file_name: String,
  pub enabled: bool,
  pub title: String,
  pub version: Option<String>,
  pub description: Option<String>,
  pub icon_url: Option<String>,
  pub project_id: Option<String>,
  pub size_bytes: u64,
}

/// Tipo de complemento y nombre que le da Modrinth al servidor.
fn flavour(kind: source::Kind) -> Result<(&'static str, &'static str)> {
  match kind {
    source::Kind::Paper => Ok(("plugin", "paper")),
    source::Kind::Fabric => Ok(("mod", "fabric")),
    source::Kind::Forge => Ok(("mod", "forge")),
    source::Kind::NeoForge => Ok(("mod", "neoforge")),
    source::Kind::Vanilla => Err("El servidor normal no admite plugins ni mods. Crea uno de Paper, Fabric, Forge o NeoForge.".into()),
  }
}

#[derive(Default, PartialEq, Debug)]
struct Label {
  name: Option<String>,
  version: Option<String>,
  description: Option<String>,
}

/// Lo justo de YAML: claves del primer nivel con su valor en la misma línea.
fn plugin_yml(text: &str) -> Label {
  let field = |key: &str| {
    text
      .lines()
      .find_map(|l| l.strip_prefix(key)?.trim_start().strip_prefix(':'))
      .map(|v| v.trim().trim_matches(['"', '\'']).trim().to_string())
      .filter(|v| !v.is_empty() && !v.starts_with(['|', '>', '$']))
  };
  Label { name: field("name"), version: field("version"), description: field("description") }
}

fn fabric_json(text: &str) -> Label {
  let json: serde_json::Value = serde_json::from_str(text).unwrap_or_default();
  let field = |k: &str| json[k].as_str().map(str::trim).filter(|s| !s.is_empty() && !s.starts_with('$')).map(String::from);
  Label { name: field("name"), version: field("version"), description: field("description") }
}

fn label(jar: &Path) -> Label {
  let Some(mut zip) = std::fs::File::open(jar).ok().and_then(|f| zip::ZipArchive::new(std::io::BufReader::new(f)).ok()) else {
    return Label::default();
  };
  for (file, read) in [("paper-plugin.yml", plugin_yml as fn(&str) -> Label), ("plugin.yml", plugin_yml), ("fabric.mod.json", fabric_json)] {
    let mut raw = Vec::new();
    if zip.by_name(file).is_ok_and(|f| f.take(256 * 1024).read_to_end(&mut raw).is_ok()) {
      return read(&String::from_utf8_lossy(&raw));
    }
  }
  let meta = crate::modmeta::parse_zip(&mut zip, false, 1);
  Label { name: meta.name, version: meta.version, description: meta.description }
}

fn list(server: &Path, kind: &str) -> Result<Vec<Addon>> {
  let folder = crate::packs::folder_for(kind)?;
  let records = modrinth::read_records(server);
  let mut out: Vec<Addon> = std::fs::read_dir(server.join(folder))
    .into_iter()
    .flatten()
    .flatten()
    .filter_map(|e| {
      let name = e.file_name().to_string_lossy().to_string();
      let file_name = name.strip_suffix(".disabled").unwrap_or(&name).to_string();
      if !file_name.to_lowercase().ends_with(".jar") || !e.path().is_file() {
        return None;
      }
      let record = records.get(&format!("{folder}/{file_name}"));
      let inside = label(&e.path());
      Some(Addon {
        enabled: file_name == name,
        title: record.map(|r| r.title.clone()).or(inside.name).unwrap_or_else(|| file_name.trim_end_matches(".jar").to_string()),
        version: record.map(|r| r.version_number.clone()).or(inside.version),
        description: inside.description,
        icon_url: record.and_then(|r| r.icon_url.clone()),
        project_id: record.map(|r| r.project_id.clone()),
        size_bytes: e.metadata().map(|m| m.len()).unwrap_or(0),
        file_name,
      })
    })
    .collect();
  out.sort_by_key(|a| a.title.to_lowercase());
  Ok(out)
}

fn find(server: &Path, kind: &str, file_name: &str) -> Result<PathBuf> {
  let dir = server.join(crate::packs::folder_for(kind)?);
  let name = crate::worlds::safe_folder(file_name)?;
  [name.to_string(), format!("{name}.disabled")]
    .iter()
    .map(|n| dir.join(n))
    .find(|p| p.is_file())
    .ok_or_else(|| format!("«{file_name}» ya no existe."))
}

fn set_enabled(server: &Path, kind: &str, file_name: &str, enabled: bool) -> Result<()> {
  let from = find(server, kind, file_name)?;
  let to = from.with_file_name(if enabled { file_name.to_string() } else { format!("{file_name}.disabled") });
  if from == to { Ok(()) } else { std::fs::rename(from, to).map_err(|e| e.to_string()) }
}

/// Servidor, tipo de complemento, nombre del servidor en Modrinth y versión del juego.
fn open(state: &App<'_>, id: &str) -> Result<(PathBuf, &'static str, &'static str, String)> {
  let dir = dir_of(&root(state), id)?;
  let config = read_config(&dir)?;
  let (kind, loader) = flavour(config.kind)?;
  Ok((dir, kind, loader, config.version))
}

#[tauri::command(async)]
pub fn host_addons(state: App<'_>, id: String) -> Result<Vec<Addon>> {
  let (dir, kind, ..) = open(&state, &id)?;
  list(&dir, kind)
}

/// Instala la mejor versión para este servidor, o la que se indique.
#[tauri::command]
pub async fn host_addon_install(
  app: AppHandle,
  state: App<'_>,
  id: String,
  project_id: String,
  version_id: Option<String>,
) -> Result<modrinth::InstallReport> {
  must_be_off(&id)?;
  let (dir, kind, loader, version) = open(&state, &id)?;
  let wanted = match version_id {
    Some(v) => v,
    None => modrinth::latest(&state.http, &project_id, loader, &version).await?.ok_or_else(|| format!("No hay ninguna versión para Minecraft {version}."))?,
  };
  let root = root(&state);
  let target = modrinth::Target {
    app: &app,
    http: &state.http,
    root: &root,
    instance: &dir,
    kind,
    loader: Some(loader),
    game_version: Some(&version),
  };
  modrinth::install(&target, &wanted, true).await
}

#[tauri::command]
pub async fn host_addon_updates(state: App<'_>, id: String) -> Result<Vec<modrinth::UpdateInfo>> {
  let (dir, kind, loader, version) = open(&state, &id)?;
  modrinth::check_updates(&state.http, &dir, kind, loader, &version).await
}

#[tauri::command(async)]
pub fn host_addon_add(state: App<'_>, id: String, source: String) -> Result<String> {
  let (dir, kind, loader, _) = open(&state, &id)?;
  let source = Path::new(&source);
  let mut names = Vec::new();
  if let Ok(zip) = std::fs::File::open(source).map_err(|e| e.to_string()).and_then(|f| zip::ZipArchive::new(f).map_err(|e| e.to_string())) {
    names.extend(zip.file_names().map(String::from));
  }
  check_type(loader, &names)?;
  crate::packs::add(&dir, kind, source)
}

/// Un mod de Forge en Paper no arranca, y el mensaje del servidor no lo explica.
fn check_type(server: &str, names: &[String]) -> Result<()> {
  let has = |f: &str| names.iter().any(|n| n == f);
  let (fabric, plugin) = (has("fabric.mod.json"), has("plugin.yml") || has("paper-plugin.yml"));
  let neo = has("META-INF/neoforge.mods.toml");
  let forge = has("META-INF/mods.toml") || has("mcmod.info");
  // Los mods muy antiguos no traen ficha, y hay librerías que solo llevan su manifiesto.
  let plain = !fabric && !plugin && !neo && names.iter().any(|n| n.ends_with(".class") || n.starts_with("META-INF/"));
  let good = match server {
    "paper" => plugin,
    "fabric" => fabric,
    "forge" => forge || plain,
    // NeoForge nació de Forge: en la 1.20.1 y la 1.20.2 aún usaba `mods.toml`.
    _ => neo || forge || plain,
  };
  if good {
    return Ok(());
  }
  let name = match server {
    "paper" => "Paper",
    "fabric" => "Fabric",
    "forge" => "Forge",
    _ => "NeoForge",
  };
  let what = if fabric {
    "un mod de Fabric"
  } else if neo {
    "un mod de NeoForge"
  } else if forge {
    "un mod de Forge"
  } else if plugin {
    "un plugin"
  } else {
    return Err("Ese archivo no es un complemento para este servidor.".into());
  };
  Err(format!("Eso es {what}, y este servidor es de {name}: solo admite {}.", if server == "paper" { "plugins" } else { "sus mods" }))
}

#[tauri::command(async)]
pub fn host_addon_enable(state: App<'_>, id: String, file_name: String, enabled: bool) -> Result<()> {
  must_be_off(&id)?;
  let (dir, kind, ..) = open(&state, &id)?;
  set_enabled(&dir, kind, &file_name, enabled)
}

#[tauri::command(async)]
pub fn host_addon_remove(state: App<'_>, id: String, file_name: String) -> Result<()> {
  must_be_off(&id)?;
  let (dir, kind, ..) = open(&state, &id)?;
  crate::trash::move_to_trash(&root(&state), &find(&dir, kind, &file_name)?, "mod")
}

#[cfg(test)]
mod tests {
  use super::*;
  use std::io::Write;

  fn jar(path: &Path, files: &[(&str, &str)]) {
    std::fs::create_dir_all(path.parent().unwrap()).unwrap();
    let mut z = zip::ZipWriter::new(std::fs::File::create(path).unwrap());
    for (name, body) in files {
      z.start_file(*name, zip::write::SimpleFileOptions::default()).unwrap();
      z.write_all(body.as_bytes()).unwrap();
    }
    z.finish().unwrap();
  }

  #[test]
  fn reads_names_from_inside_the_jar() {
    let l = plugin_yml("main: a.B\nname: \"Mi Plugin\"\nversion: '1.2'\ncommands:\n  name: otro\ndescription: |\n  largo");
    assert_eq!(l, Label { name: Some("Mi Plugin".into()), version: Some("1.2".into()), description: None });
    assert_eq!(fabric_json(r#"{"name":"Lithium","version":"${version}"}"#).version, None);
    assert_eq!(fabric_json("roto"), Label::default());
  }

  #[test]
  fn lists_and_switches_plugins() {
    let dir = std::env::temp_dir().join(format!("metta-addons-{}", uuid::Uuid::new_v4()));
    jar(&dir.join("plugins/Mapa-1.jar"), &[("plugin.yml", "name: Mapa\nversion: 1")]);
    jar(&dir.join("plugins/zeta.jar.disabled"), &[]);
    std::fs::create_dir_all(dir.join("plugins/Mapa")).unwrap();
    let all = list(&dir, "plugin").unwrap();
    assert_eq!(all.iter().map(|a| (a.title.as_str(), a.enabled)).collect::<Vec<_>>(), [("Mapa", true), ("zeta", false)]);
    set_enabled(&dir, "plugin", "Mapa-1.jar", false).unwrap();
    set_enabled(&dir, "plugin", "zeta.jar", true).unwrap();
    assert!(dir.join("plugins/Mapa-1.jar.disabled").exists() && dir.join("plugins/zeta.jar").exists());
    assert!(set_enabled(&dir, "plugin", "../x.jar", true).is_err() && set_enabled(&dir, "plugin", "no.jar", true).is_err());
    std::fs::remove_dir_all(dir).unwrap();
  }

  #[test]
  fn wrong_kinds_are_explained() {
    let names = |f: &str| vec![f.to_string()];
    for (server, file) in [("paper", "plugin.yml"), ("fabric", "fabric.mod.json"), ("forge", "META-INF/mods.toml"), ("forge", "mcmod.info"), ("neoforge", "META-INF/neoforge.mods.toml"), ("forge", "a/B.class")] {
      assert!(check_type(server, &names(file)).is_ok(), "{server} {file}");
    }
    assert!(check_type("paper", &names("fabric.mod.json")).unwrap_err().contains("mod de Fabric"));
    assert!(check_type("fabric", &names("META-INF/mods.toml")).unwrap_err().contains("mod de Forge"));
    assert!(check_type("forge", &names("META-INF/neoforge.mods.toml")).unwrap_err().contains("NeoForge"));
    assert!(check_type("neoforge", &names("fabric.mod.json")).is_err() && check_type("forge", &names("plugin.yml")).is_err());
    // Algunos mods sirven para varios a la vez.
    let both = ["fabric.mod.json", "META-INF/mods.toml"].map(String::from);
    assert!(check_type("fabric", &both).is_ok() && check_type("forge", &both).is_ok());
    assert!(check_type("fabric", &[]).is_err() && check_type("forge", &[]).is_err());
    assert!(flavour(source::Kind::Vanilla).is_err());
  }

  /// Consulta real a Modrinth, sin descargar archivos.
  #[tokio::test]
  #[ignore]
  async fn live_addons() {
    let http = reqwest::Client::builder().user_agent("metta-launcher").build().unwrap();
    for (kind, loader, version) in [("plugin", "paper", "1.21.8"), ("mod", "fabric", "1.21.8")] {
      let request: modrinth::SearchRequest = serde_json::from_value(serde_json::json!({
        "query": "", "projectType": kind, "gameVersion": version, "loader": loader, "sort": "downloads", "limit": 5, "forServer": true
      }))
      .unwrap();
      let page = modrinth::search(&http, &request).await.unwrap();
      assert!(page.total_hits > 100);
      for h in &page.hits {
        let v = modrinth::latest(&http, &h.project_id, loader, version).await.unwrap();
        println!("{kind}: {} → {v:?}", h.title);
      }
    }
  }
}
