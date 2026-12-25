//! Instancias de otros launchers: se detectan leyendo sus fichas y se copian.
//! Nunca se modifica nada en la carpeta de origen.

use crate::db::{self, Db, InstanceRow};
use serde::{Deserialize, Serialize};
use serde_json::Value;
use std::path::{Path, PathBuf};

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct ForeignInstance {
  /// Launcher de origen, para agrupar.
  pub launcher: String,
  pub name: String,
  /// Carpeta del juego (la que contiene `saves`, `mods`…).
  pub game_dir: String,
  pub minecraft_version: String,
  pub loader_type: String,
  pub loader_version: String,
  /// Por qué no se puede importar tal cual; vacío si se puede.
  pub warning: Option<String>,
  pub worlds: u32,
  pub mods: u32,
}

/// Lo que cada launcher vuelve a generar, o es solo suyo.
const SKIP: &[&str] = &[
  "assets",
  "libraries",
  "versions",
  "natives",
  "bin",
  "runtime",
  "logs",
  "crash-reports",
  "webcache",
  "webcache2",
  "downloads",
  "patchouli_data",
  ".fabric",
  ".quilt",
  ".mixin.out",
  ".cache",
  ".metta-instance.json",
  ".launch-cache.json",
  ".metta-java-args.txt",
  "launcher_profiles.json",
  "launcher_accounts.json",
  "launcher_accounts_microsoft_store.json",
  "launcher_msa_credentials.bin",
  "launcher_msa_credentials_microsoft_store.bin",
  "usercache.json",
  "usernamecache.json",
  "minecraftinstance.json",
  "instance.json",
];

fn skipped(name: &str) -> bool {
  let lower = name.to_lowercase();
  SKIP.contains(&lower.as_str()) || lower.starts_with("launcher_") || lower.starts_with("hs_err_pid") || lower.ends_with(".log")
}

fn read_json(path: &Path) -> Option<Value> {
  let raw = std::fs::read(path).ok()?;
  let text = String::from_utf8_lossy(&raw);
  serde_json::from_str(text.trim_start_matches('\u{feff}')).ok()
}

fn count(dir: &Path, keep: impl Fn(&std::fs::DirEntry) -> bool) -> u32 {
  std::fs::read_dir(dir).into_iter().flatten().flatten().filter(keep).count() as u32
}

/// Loader y versiones a partir del nombre de una versión instalada
/// (`fabric-loader-0.15.11-1.20.1`, `1.20.1-forge-47.2.0`, `neoforge-21.1.65`…).
pub fn parse_version_id(id: &str) -> Option<(String, String, String)> {
  let own = |a: &str, b: &str, c: &str| Some((a.to_string(), b.to_string(), c.to_string()));
  if let Some(rest) = id.strip_prefix("fabric-loader-") {
    let (loader, mc) = rest.split_once('-')?;
    return own("fabric", loader, mc);
  }
  if let Some(rest) = id.strip_prefix("quilt-loader-") {
    let (loader, mc) = rest.split_once('-')?;
    return own("quilt", loader, mc);
  }
  if let Some(loader) = id.strip_prefix("neoforge-") {
    return own("neoforge", loader, &neoforge_minecraft(loader)?);
  }
  if let Some((mc, rest)) = id.split_once("-forge") {
    let loader = rest.trim_start_matches('-');
    // Antiguas: `1.8.9-forge1.8.9-11.15.1.2318-1.8.9`.
    let loader = loader.strip_prefix(&format!("{mc}-")).unwrap_or(loader);
    let loader = loader.strip_suffix(&format!("-{mc}")).unwrap_or(loader);
    return (!loader.is_empty()).then(|| ("forge".into(), loader.to_string(), mc.to_string()));
  }
  let plain = id.starts_with(|c: char| c.is_ascii_digit()) && id.chars().all(|c| c.is_ascii_alphanumeric() || ".-_".contains(c));
  let old = id.len() > 1 && (id.starts_with('b') || id.starts_with('a')) && id[1..].starts_with("1.");
  // Un perfil con nombre propio (`1.20.1-OptiFine_HD_U`) no es una versión de Mojang.
  let modified = id.to_lowercase().contains("optifine") || id.to_lowercase().contains("liteloader");
  ((plain || old) && !modified).then(|| ("vanilla".into(), id.to_string(), id.to_string()))
}

/// `21.1.65` → `1.21.1`; `21.0.10` → `1.21`; desde la 26 el número ya es el de Minecraft.
pub fn neoforge_minecraft(loader: &str) -> Option<String> {
  let mut parts = loader.split(['.', '-']);
  let major: u32 = parts.next()?.parse().ok()?;
  let minor: u32 = parts.next()?.parse().ok()?;
  if major >= 26 {
    let patch: u32 = parts.next().and_then(|p| p.parse().ok()).unwrap_or(0);
    return Some(if patch == 0 { format!("{major}.{minor}") } else { format!("{major}.{minor}.{patch}") });
  }
  Some(if minor == 0 { format!("1.{major}") } else { format!("1.{major}.{minor}") })
}

fn entry(launcher: &str, name: &str, dir: &Path, version: Option<(String, String, String)>) -> Option<ForeignInstance> {
  if !dir.is_dir() {
    return None;
  }
  let (loader_type, loader_version, minecraft_version) = version.clone().unwrap_or_default();
  let warning = if version.is_none() || minecraft_version.is_empty() {
    Some("No se reconoce su versión de Minecraft.".to_string())
  } else if !matches!(loader_type.as_str(), "vanilla" | "fabric" | "forge" | "neoforge") {
    Some(format!("Usa {loader_type}, que Metta todavía no puede abrir."))
  } else {
    None
  };
  Some(ForeignInstance {
    launcher: launcher.into(),
    name: if name.trim().is_empty() {
      dir.file_name().unwrap_or_default().to_string_lossy().to_string()
    } else {
      name.trim().to_string()
    },
    game_dir: dir.to_string_lossy().to_string(),
    loader_version: if loader_type == "vanilla" { minecraft_version.clone() } else { loader_version },
    minecraft_version,
    loader_type,
    warning,
    worlds: count(&dir.join("saves"), |e| e.path().join("level.dat").is_file()),
    mods: count(&dir.join("mods"), |e| {
      let name = e.file_name().to_string_lossy().to_lowercase();
      name.ends_with(".jar") || name.ends_with(".jar.disabled")
    }),
  })
}

// ─── Launcher oficial ────────────────────────────────────────────────────────

fn vanilla(root: &Path) -> Vec<ForeignInstance> {
  const NAME: &str = "Launcher oficial";
  let mut out: Vec<ForeignInstance> = Vec::new();
  let installed = |id: &str| -> Option<(String, String, String)> {
    parse_version_id(id).or_else(|| {
      // Perfiles con nombre propio: heredan de una versión conocida.
      let json = read_json(&root.join("versions").join(id).join(format!("{id}.json")))?;
      parse_version_id(json["inheritsFrom"].as_str()?)
    })
  };
  let profiles = read_json(&root.join("launcher_profiles.json"));
  for profile in profiles.iter().filter_map(|p| p["profiles"].as_object()).flat_map(|m| m.values()) {
    let id = profile["lastVersionId"].as_str().unwrap_or("");
    let version = match id {
      "latest-release" | "latest-snapshot" | "" => newest_installed(root).and_then(|v| installed(&v)),
      id => installed(id),
    };
    let dir = profile["gameDir"].as_str().map(PathBuf::from).unwrap_or_else(|| root.to_path_buf());
    let name = profile["name"].as_str().filter(|n| !n.is_empty()).unwrap_or(match id {
      "latest-snapshot" => "Última snapshot",
      "latest-release" => "Última versión",
      other => other,
    });
    if let Some(found) = entry(NAME, name, &dir, version) {
      // Muchos perfiles comparten la carpeta: interesan solo si cambian de versión.
      let same = |o: &ForeignInstance| {
        o.game_dir == found.game_dir && o.minecraft_version == found.minecraft_version && o.loader_type == found.loader_type
      };
      if !out.iter().any(same) {
        out.push(found);
      }
    }
  }
  out
}

fn newest_installed(root: &Path) -> Option<String> {
  let mut names: Vec<String> = std::fs::read_dir(root.join("versions"))
    .ok()?
    .flatten()
    .map(|e| e.file_name().to_string_lossy().to_string())
    .filter(|n| matches!(parse_version_id(n), Some((l, _, _)) if l == "vanilla"))
    .filter(|n| n.split('.').all(|p| p.parse::<u32>().is_ok()))
    .collect();
  names.sort_by_key(|n| n.split('.').filter_map(|p| p.parse::<u32>().ok()).collect::<Vec<_>>());
  names.pop()
}

// ─── Prism, PolyMC y MultiMC ─────────────────────────────────────────────────

fn multimc(launcher: &str, root: &Path) -> Vec<ForeignInstance> {
  std::fs::read_dir(root.join("instances"))
    .into_iter()
    .flatten()
    .flatten()
    .filter_map(|e| multimc_instance(launcher, &e.path()))
    .collect()
}

fn multimc_instance(launcher: &str, dir: &Path) -> Option<ForeignInstance> {
  let pack = read_json(&dir.join("mmc-pack.json"))?;
  let cfg = std::fs::read_to_string(dir.join("instance.cfg")).unwrap_or_default();
  let name = cfg.lines().find_map(|l| l.strip_prefix("name=")).unwrap_or("");
  let component = |uid: &str| {
    pack["components"].as_array()?.iter().find(|c| c["uid"] == uid).and_then(|c| {
      c["version"].as_str().or_else(|| c["cachedVersion"].as_str()).map(String::from)
    })
  };
  let game = [".minecraft", "minecraft"].iter().map(|n| dir.join(n)).find(|p| p.is_dir())?;
  let version = component("net.minecraft").map(|mc| {
    [
      ("net.fabricmc.fabric-loader", "fabric"),
      ("net.minecraftforge", "forge"),
      ("net.neoforged", "neoforge"),
      ("org.quiltmc.quilt-loader", "quilt"),
    ]
    .iter()
    .find_map(|(uid, loader)| component(uid).map(|v| (loader.to_string(), v, mc.clone())))
    .unwrap_or_else(|| ("vanilla".into(), mc.clone(), mc.clone()))
  });
  entry(launcher, name, &game, version)
}

// ─── CurseForge ──────────────────────────────────────────────────────────────

fn curseforge(instances: &Path) -> Vec<ForeignInstance> {
  std::fs::read_dir(instances)
    .into_iter()
    .flatten()
    .flatten()
    .filter_map(|e| curseforge_instance(&e.path()))
    .collect()
}

fn curseforge_instance(dir: &Path) -> Option<ForeignInstance> {
  let json = read_json(&dir.join("minecraftinstance.json"))?;
  let base = &json["baseModLoader"];
  let mc = json["gameVersion"].as_str().or_else(|| base["minecraftVersion"].as_str()).unwrap_or("").to_string();
  let loader = base["name"].as_str().unwrap_or("");
  let version = if loader.is_empty() {
    Some(("vanilla".into(), mc.clone(), mc.clone()))
  } else {
    // `forge-47.2.0`, `neoforge-21.1.1`, `fabric-0.15.11-1.20.1`.
    loader.split_once('-').map(|(kind, rest)| {
      let rest = rest.strip_suffix(&format!("-{mc}")).unwrap_or(rest);
      (kind.to_lowercase(), rest.to_string(), mc.clone())
    })
  };
  entry("CurseForge", json["name"].as_str().unwrap_or(""), dir, version.filter(|_| !mc.is_empty()))
}

// ─── ATLauncher ──────────────────────────────────────────────────────────────

fn atlauncher(root: &Path) -> Vec<ForeignInstance> {
  std::fs::read_dir(root.join("instances"))
    .into_iter()
    .flatten()
    .flatten()
    .filter_map(|e| atlauncher_instance(&e.path()))
    .collect()
}

fn atlauncher_instance(dir: &Path) -> Option<ForeignInstance> {
  let json = read_json(&dir.join("instance.json"))?;
  let info = json.get("launcher")?;
  let mc = json["id"].as_str()?.to_string();
  let loader = &info["loaderVersion"];
  let version = match (loader["type"].as_str(), loader["version"].as_str()) {
    (Some(kind), Some(v)) => {
      let v = v.strip_prefix(&format!("{mc}-")).unwrap_or(v);
      (kind.to_lowercase(), v.to_string(), mc)
    }
    _ => ("vanilla".into(), mc.clone(), mc),
  };
  entry("ATLauncher", info["name"].as_str().unwrap_or(""), dir, Some(version))
}

// ─── Modrinth App ────────────────────────────────────────────────────────────

fn modrinth_app(root: &Path) -> Vec<ForeignInstance> {
  let query = || -> rusqlite::Result<Vec<ForeignInstance>> {
    let conn = rusqlite::Connection::open_with_flags(
      root.join("app.db"),
      rusqlite::OpenFlags::SQLITE_OPEN_READ_ONLY | rusqlite::OpenFlags::SQLITE_OPEN_NO_MUTEX,
    )?;
    let mut stmt = conn.prepare("SELECT path, name, game_version, mod_loader, mod_loader_version FROM profiles")?;
    let rows = stmt.query_map([], |r| {
      Ok((
        r.get::<_, String>(0)?,
        r.get::<_, String>(1)?,
        r.get::<_, String>(2)?,
        r.get::<_, Option<String>>(3)?,
        r.get::<_, Option<String>>(4)?,
      ))
    })?;
    Ok(
      rows
        .flatten()
        .filter_map(|(path, name, mc, loader, version)| {
          let loader = loader.unwrap_or_else(|| "vanilla".into());
          entry("Modrinth App", &name, &root.join("profiles").join(path), Some((loader, version.unwrap_or_default(), mc)))
        })
        .collect(),
    )
  };
  query().unwrap_or_default()
}

// ─── Dónde buscar ────────────────────────────────────────────────────────────

struct Places {
  home: PathBuf,
  data: PathBuf,
  config: PathBuf,
}

fn scan(p: &Places) -> Vec<ForeignInstance> {
  let mut out = Vec::new();
  let flatpak = |id: &str| p.home.join(".var/app").join(id);
  for dir in [
    p.home.join(".minecraft"),
    p.config.join(".minecraft"),
    p.data.join("minecraft"),
    flatpak("com.mojang.Minecraft").join(".minecraft"),
  ] {
    out.extend(vanilla(&dir));
  }
  for (name, folder, id) in [
    ("Prism Launcher", "PrismLauncher", "org.prismlauncher.PrismLauncher"),
    ("PolyMC", "PolyMC", "org.polymc.PolyMC"),
    ("MultiMC", "multimc", "org.multimc.MultiMC"),
  ] {
    for dir in [p.data.join(folder), p.config.join(folder), flatpak(id).join("data").join(folder)] {
      out.extend(multimc(name, &dir));
    }
  }
  for dir in [
    p.home.join("curseforge/minecraft/Instances"),
    p.home.join("Documents/curseforge/minecraft/Instances"),
    p.home.join("Documentos/curseforge/minecraft/Instances"),
  ] {
    out.extend(curseforge(&dir));
  }
  for dir in [p.data.join("ATLauncher"), p.config.join("ATLauncher"), flatpak("com.atlauncher.ATLauncher").join("data")] {
    out.extend(atlauncher(&dir));
  }
  for name in ["ModrinthApp", "com.modrinth.theseus"] {
    for dir in [p.data.join(name), p.config.join(name), flatpak("com.modrinth.ModrinthApp").join("data").join(name)] {
      out.extend(modrinth_app(&dir));
    }
  }
  dedupe(out)
}

/// En algunos sistemas la carpeta de datos y la de configuración son la misma.
fn dedupe(list: Vec<ForeignInstance>) -> Vec<ForeignInstance> {
  let mut out: Vec<ForeignInstance> = Vec::with_capacity(list.len());
  for i in list {
    if !out.contains(&i) {
      out.push(i);
    }
  }
  out
}

pub fn detect() -> Vec<ForeignInstance> {
  let home = dirs::home_dir().unwrap_or_default();
  scan(&Places {
    data: dirs::data_dir().unwrap_or_else(|| home.join(".local/share")),
    config: dirs::config_dir().unwrap_or_else(|| home.join(".config")),
    home,
  })
}

/// Busca en una carpeta elegida a mano: la de un launcher o la de una instancia.
pub fn inspect(dir: &Path) -> Vec<ForeignInstance> {
  let mut out = Vec::new();
  out.extend(multimc_instance("Carpeta elegida", dir));
  out.extend(dir.parent().filter(|_| dir.ends_with(".minecraft") || dir.ends_with("minecraft")).and_then(|p| multimc_instance("Carpeta elegida", p)));
  out.extend(curseforge_instance(dir));
  out.extend(atlauncher_instance(dir));
  if out.is_empty() {
    out.extend(multimc("Carpeta elegida", dir));
    out.extend(curseforge(dir));
    out.extend(atlauncher(dir));
    out.extend(modrinth_app(dir));
    out.extend(vanilla(dir));
  }
  dedupe(out)
}

// ─── Copia ───────────────────────────────────────────────────────────────────

/// Copia sin seguir enlaces: podrían apuntar fuera de la instancia. Devuelve cuántos se saltó.
fn copy_dir(src: &Path, dest: &Path, top: bool) -> std::io::Result<u32> {
  let mut links = 0;
  for item in std::fs::read_dir(src)? {
    let item = item?;
    let name = item.file_name();
    if top && skipped(&name.to_string_lossy()) {
      continue;
    }
    let kind = item.file_type()?;
    let target = dest.join(&name);
    if kind.is_dir() {
      std::fs::create_dir(&target)?;
      links += copy_dir(&item.path(), &target, false)?;
    } else if kind.is_file() {
      std::fs::copy(item.path(), target)?;
    } else {
      links += 1;
    }
  }
  Ok(links)
}

#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct ImportResult {
  pub row: InstanceRow,
  pub skipped_links: u32,
}

pub fn import(db: &Db, root: &Path, from: &ForeignInstance, min_ram: i64, max_ram: i64) -> Result<ImportResult, String> {
  if let Some(why) = &from.warning {
    return Err(why.clone());
  }
  if from.minecraft_version.trim().is_empty() || !matches!(from.loader_type.as_str(), "vanilla" | "fabric" | "forge" | "neoforge") {
    return Err("Falta la versión o el loader de esa instancia.".into());
  }
  let source = dunce::canonicalize(&from.game_dir).map_err(|e| format!("No se puede leer la carpeta de origen: {e}"))?;
  let parent = root.join("instances");
  std::fs::create_dir_all(&parent).map_err(|e| e.to_string())?;
  let real_parent = dunce::canonicalize(&parent).map_err(|e| e.to_string())?;
  if real_parent.starts_with(&source) || source.starts_with(&real_parent) {
    return Err("Esa carpeta ya es de Metta Launcher.".into());
  }
  let id = uuid::Uuid::new_v4().to_string();
  let staging = parent.join(format!(".import-{id}"));
  std::fs::create_dir(&staging).map_err(|e| e.to_string())?;
  let now = chrono::Utc::now().to_rfc3339();
  let row = InstanceRow {
    instance_path: format!("instances/{id}"),
    name: from.name.trim().to_string(),
    minecraft_version: from.minecraft_version.clone(),
    loader_type: from.loader_type.clone(),
    loader_version: from.loader_version.clone(),
    icon: "default".into(),
    min_ram_mb: min_ram,
    max_ram_mb: max_ram,
    java_path: None,
    jvm_args: String::new(),
    game_args: String::new(),
    game_resolution: None,
    custom_client_jar: None,
    last_played_at: None,
    created_at: now.clone(),
    updated_at: now,
    id: id.clone(),
  };
  let publish = || -> Result<u32, String> {
    let links = copy_dir(&source, &staging, true).map_err(|e| format!("No se pudo copiar la instancia: {e}"))?;
    let meta = serde_json::to_vec_pretty(&row).map_err(|e| e.to_string())?;
    std::fs::write(staging.join(crate::instances::META_FILE), meta).map_err(|e| e.to_string())?;
    std::fs::rename(&staging, parent.join(&id)).map_err(|e| e.to_string())?;
    Ok(links)
  };
  let skipped_links = publish().inspect_err(|_| {
    let _ = std::fs::remove_dir_all(&staging);
  })?;
  db::instance_upsert(db, &row)?;
  Ok(ImportResult { row, skipped_links })
}

#[cfg(test)]
mod tests {
  use super::*;
  use serde_json::json;

  struct Temp(PathBuf);
  impl Temp {
    fn new() -> Self {
      let dir = std::env::temp_dir().join(format!("metta-foreign-{}", uuid::Uuid::new_v4()));
      std::fs::create_dir_all(&dir).unwrap();
      Self(dir)
    }
    fn file(&self, rel: &str, body: impl AsRef<[u8]>) -> &Self {
      let path = self.0.join(rel);
      std::fs::create_dir_all(path.parent().unwrap()).unwrap();
      std::fs::write(path, body).unwrap();
      self
    }
    fn places(&self) -> Places {
      Places { home: self.0.clone(), data: self.0.join("data"), config: self.0.join("config") }
    }
  }
  impl Drop for Temp {
    fn drop(&mut self) {
      let _ = std::fs::remove_dir_all(&self.0);
    }
  }

  fn v(id: &str) -> Option<(String, String, String)> {
    parse_version_id(id)
  }
  fn t(a: &str, b: &str, c: &str) -> Option<(String, String, String)> {
    Some((a.into(), b.into(), c.into()))
  }

  #[test]
  fn version_ids_of_every_loader() {
    assert_eq!(v("1.20.1"), t("vanilla", "1.20.1", "1.20.1"));
    assert_eq!(v("24w14a"), t("vanilla", "24w14a", "24w14a"));
    assert_eq!(v("b1.7.3"), t("vanilla", "b1.7.3", "b1.7.3"));
    assert_eq!(v("fabric-loader-0.15.11-1.20.1"), t("fabric", "0.15.11", "1.20.1"));
    assert_eq!(v("fabric-loader-0.16.0-1.21-pre1"), t("fabric", "0.16.0", "1.21-pre1"));
    assert_eq!(v("1.20.1-forge-47.2.0"), t("forge", "47.2.0", "1.20.1"));
    assert_eq!(v("1.8.9-forge1.8.9-11.15.1.2318-1.8.9"), t("forge", "11.15.1.2318", "1.8.9"));
    assert_eq!(v("neoforge-21.1.65"), t("neoforge", "21.1.65", "1.21.1"));
    assert_eq!(v("neoforge-21.0.10-beta"), t("neoforge", "21.0.10-beta", "1.21"));
    assert_eq!(v("1.20.1-OptiFine_HD_U_I6"), None);
    assert_eq!(v("Mi perfil"), None);
  }

  #[test]
  fn official_launcher_profiles() {
    let tmp = Temp::new();
    let other = tmp.0.join("aparte");
    tmp
      .file("aparte/saves/A/level.dat", "")
      .file("aparte/mods/a.jar", "")
      .file(".minecraft/versions/1.9.4/x", "")
      .file(".minecraft/versions/1.21.4/x", "")
      .file(".minecraft/versions/raro/raro.json", json!({"inheritsFrom": "1.12.2"}).to_string())
      .file(
        ".minecraft/launcher_profiles.json",
        json!({"profiles": {
          "a": {"name": "", "lastVersionId": "latest-release"},
          "b": {"name": "Otra vez", "lastVersionId": "1.21.4"},
          "c": {"name": "Mods", "lastVersionId": "fabric-loader-0.15.11-1.20.1", "gameDir": other},
          "d": {"name": "Heredada", "lastVersionId": "raro"},
          "e": {"name": "Sin carpeta", "lastVersionId": "1.20", "gameDir": "/no/existe"}
        }})
        .to_string(),
      );
    let found = scan(&tmp.places());
    let names: Vec<_> = found.iter().map(|f| (f.name.as_str(), f.minecraft_version.as_str(), f.loader_type.as_str())).collect();
    assert_eq!(
      names,
      [("Última versión", "1.21.4", "vanilla"), ("Mods", "1.20.1", "fabric"), ("Heredada", "1.12.2", "vanilla")]
    );
    assert_eq!((found[1].worlds, found[1].mods), (1, 1));
  }

  #[test]
  fn prism_curseforge_and_atlauncher() {
    let tmp = Temp::new();
    tmp
      .file("data/PrismLauncher/instances/uno/instance.cfg", "[General]\nname=Uno\n")
      .file("data/PrismLauncher/instances/uno/.minecraft/options.txt", "")
      .file(
        "data/PrismLauncher/instances/uno/mmc-pack.json",
        json!({"components": [{"uid": "net.minecraft", "version": "1.21.1"}, {"uid": "net.neoforged", "version": "21.1.65"}]}).to_string(),
      )
      .file("data/PrismLauncher/instances/dos/minecraft/x", "")
      .file(
        "data/PrismLauncher/instances/dos/mmc-pack.json",
        json!({"components": [{"uid": "net.minecraft", "version": "1.20"}, {"uid": "org.quiltmc.quilt-loader", "version": "0.2"}]}).to_string(),
      )
      .file(
        "curseforge/minecraft/Instances/Tres/minecraftinstance.json",
        json!({"name": "Tres", "gameVersion": "1.20.1", "baseModLoader": {"name": "fabric-0.15.11-1.20.1"}}).to_string(),
      )
      .file(
        "config/ATLauncher/instances/Cuatro/instance.json",
        json!({"id": "1.19.2", "launcher": {"name": "Cuatro", "loaderVersion": {"type": "Forge", "version": "1.19.2-43.2.0"}}}).to_string(),
      );
    let mut found = scan(&tmp.places());
    found.sort_by(|a, b| a.name.cmp(&b.name));
    let get = |n: &str| found.iter().find(|f| f.name == n).unwrap();
    assert_eq!((get("Uno").loader_type.as_str(), get("Uno").loader_version.as_str()), ("neoforge", "21.1.65"));
    assert!(get("minecraft").warning.as_deref().unwrap().contains("quilt"));
    assert_eq!(get("Tres").loader_version, "0.15.11");
    assert_eq!((get("Cuatro").loader_type.as_str(), get("Cuatro").loader_version.as_str()), ("forge", "43.2.0"));
    // Elegir a mano la carpeta interior o la del launcher da lo mismo.
    assert_eq!(inspect(&tmp.0.join("data/PrismLauncher/instances/uno/.minecraft"))[0].name, "Uno");
    assert_eq!(inspect(&tmp.0.join("data/PrismLauncher")).len(), 2);
  }

  #[test]
  fn copies_without_touching_the_source_or_its_accounts() {
    let tmp = Temp::new();
    tmp
      .file("mc/saves/A/level.dat", "mundo")
      .file("mc/config/logs/x.txt", "se queda")
      .file("mc/options.txt", "fov:1")
      .file("mc/launcher_accounts.json", "secreto")
      .file("mc/versions/1.20/1.20.jar", "")
      .file("mc/latest.log", "");
    let db = Db::open(&tmp.0.join("t.db")).unwrap();
    let from = entry("x", "Mía", &tmp.0.join("mc"), t("vanilla", "1.20", "1.20")).unwrap();
    let root = tmp.0.join("root");
    let done = import(&db, &root, &from, 1024, 4096).unwrap();
    let dir = root.join(&done.row.instance_path);
    let mut names: Vec<_> = std::fs::read_dir(&dir).unwrap().flatten().map(|e| e.file_name().to_string_lossy().to_string()).collect();
    names.sort();
    assert_eq!(names, [".metta-instance.json", "config", "options.txt", "saves"]);
    assert!(dir.join("config/logs/x.txt").is_file());
    assert!(tmp.0.join("mc/launcher_accounts.json").is_file());
    assert_eq!(db::instances_list(&db).unwrap()[0].name, "Mía");
    // Importar una instancia propia sería copiarla sobre sí misma.
    let own = ForeignInstance { game_dir: dir.to_string_lossy().to_string(), ..from };
    assert!(import(&db, &root, &own, 1, 1).is_err());
  }
}
