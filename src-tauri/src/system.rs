use crate::db::Db;
use crate::java;
use crate::paths;
use reqwest::Client;
use serde::{Deserialize, Serialize};
use std::path::{Path, PathBuf};
use std::time::Duration;

fn launcher_root(db: &Db) -> PathBuf {
  db
    .setting_get("launcherRoot")
    .ok()
    .flatten()
    .filter(|s| !s.trim().is_empty())
    .map(PathBuf::from)
    .unwrap_or_else(paths::default_launcher_root)
}

#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct SystemDiagnostic {
  pub os: String,
  pub arch: String,
  pub java_candidates: Vec<java::JavaCandidate>,
  pub launcher_root: String,
  pub app_data_dir: String,
  pub tauri_version: String,
  pub launcher_version: String,
  /// Se puede guardar en la carpeta del launcher.
  pub writable: bool,
  pub free_bytes: Option<u64>,
}

pub fn collect_diagnostics(db: &Db, app_data: &Path) -> SystemDiagnostic {
  let root = launcher_root(db);
  SystemDiagnostic {
    os: std::env::consts::OS.to_string(),
    arch: std::env::consts::ARCH.to_string(),
    java_candidates: java::detect_java_candidates(Some(&root)),
    launcher_root: root.to_string_lossy().to_string(),
    app_data_dir: app_data.to_string_lossy().to_string(),
    tauri_version: tauri::VERSION.to_string(),
    launcher_version: env!("CARGO_PKG_VERSION").to_string(),
    writable: crate::checkup::writable(&root),
    free_bytes: crate::checkup::free_space(&root),
  }
}

#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct CacheClearResult {
  pub removed_files: u64,
  pub freed_bytes: u64,
  pub paths: Vec<String>,
}

pub fn clear_cache(db: &Db, include_old_logs: bool) -> Result<CacheClearResult, String> {
  let root = launcher_root(db);
  let mut removed = 0u64;
  let mut freed = 0u64;
  let mut paths = Vec::new();

  for rel in ["shared/logs/temp", "shared/downloads/failed"] {
    let p = root.join(rel);
    if p.exists() {
      let (r, f) = remove_dir_contents(&p)?;
      removed += r;
      freed += f;
      paths.push(p.to_string_lossy().to_string());
    }
  }

  if include_old_logs {
    let logs = root.join("shared/logs");
    if logs.exists() {
      let cutoff = chrono::Utc::now() - chrono::Duration::days(30);
      if let Ok(entries) = std::fs::read_dir(&logs) {
        for entry in entries.flatten() {
          let path = entry.path();
          if path.is_file() {
            if let Ok(meta) = entry.metadata() {
              if let Ok(modified) = meta.modified() {
                let ts: chrono::DateTime<chrono::Utc> = modified.into();
                if ts < cutoff {
                  let size = meta.len();
                  if std::fs::remove_file(&path).is_ok() {
                    removed += 1;
                    freed += size;
                    paths.push(path.to_string_lossy().to_string());
                  }
                }
              }
            }
          }
        }
      }
    }
  }

  Ok(CacheClearResult {
    removed_files: removed,
    freed_bytes: freed,
    paths,
  })
}

fn remove_dir_contents(dir: &Path) -> Result<(u64, u64), String> {
  let mut removed = 0u64;
  let mut freed = 0u64;
  if !dir.exists() {
    return Ok((0, 0));
  }
  for entry in std::fs::read_dir(dir).map_err(|e| e.to_string())? {
    let entry = entry.map_err(|e| e.to_string())?;
    let path = entry.path();
    let meta = entry.metadata().map_err(|e| e.to_string())?;
    if meta.is_dir() {
      let (r, f) = remove_dir_contents(&path)?;
      removed += r;
      freed += f;
      let _ = std::fs::remove_dir_all(&path);
    } else {
      let size = meta.len();
      std::fs::remove_file(&path).map_err(|e| e.to_string())?;
      removed += 1;
      freed += size;
    }
  }
  Ok((removed, freed))
}

#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct RepairReport {
  pub checks: Vec<RepairCheck>,
  pub fixed: u64,
  pub errors: Vec<String>,
}

#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct RepairCheck {
  pub name: String,
  pub ok: bool,
  pub detail: String,
}

#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct BackupInfo {
  pub path: String,
  pub size_bytes: u64,
  pub created_at: String,
}

pub fn create_instance_backup(db: &Db, instance_path: &str, name: &str) -> Result<BackupInfo, String> {
  let root = launcher_root(db);
  let instance = crate::paths::normalize_join(&root, instance_path)?;
  crate::instance_backup::create(&root, &instance, name)
}

#[derive(Debug, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct LauncherUpdateInfo {
  pub current_version: String,
  pub latest_version: Option<String>,
  pub release_url: Option<String>,
  pub changelog: Option<String>,
  pub update_available: bool,
}

/// Compara versiones `x.y.z`; una compilación local más nueva no ofrece «actualizar» hacia atrás.
pub fn is_newer_version(candidate: &str, current: &str) -> bool {
  let parts = |v: &str| -> Vec<u32> {
    v.trim_start_matches('v')
      .split(['-', '+'])
      .next()
      .unwrap_or("")
      .split('.')
      .map(|p| p.parse().unwrap_or(0))
      .collect()
  };
  let (a, b) = (parts(candidate), parts(current));
  for i in 0..a.len().max(b.len()) {
    let (x, y) = (a.get(i).copied().unwrap_or(0), b.get(i).copied().unwrap_or(0));
    if x != y {
      return x > y;
    }
  }
  false
}

pub async fn check_launcher_update(client: &Client) -> LauncherUpdateInfo {
  let current = env!("CARGO_PKG_VERSION").to_string();
  let url = "https://api.github.com/repos/abrahammettatobal-lang/Metta-Launcher/releases/latest";
  match client
    .get(url)
    .header("User-Agent", concat!("MettaLauncher/", env!("CARGO_PKG_VERSION")))
    .timeout(Duration::from_secs(15))
    .send()
    .await
  {
    Ok(res) if res.status().is_success() => {
      if let Ok(json) = res.json::<serde_json::Value>().await {
        let tag = json
          .get("tag_name")
          .and_then(|v| v.as_str())
          .map(|s| s.trim_start_matches('v').to_string());
        let html = json
          .get("html_url")
          .and_then(|v| v.as_str())
          .map(|s| s.to_string());
        let body = json
          .get("body")
          .and_then(|v| v.as_str())
          .map(|s| s.to_string());
        let update = tag.as_ref().map(|t| is_newer_version(t, &current)).unwrap_or(false);
        return LauncherUpdateInfo {
          current_version: current,
          latest_version: tag,
          release_url: html,
          changelog: body,
          update_available: update,
        };
      }
    }
    _ => {}
  }
  LauncherUpdateInfo {
    current_version: current,
    latest_version: None,
    release_url: None,
    changelog: None,
    update_available: false,
  }
}

#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct LaunchHistoryRow {
  pub id: i64,
  pub instance_id: String,
  pub instance_name: Option<String>,
  pub started_at: String,
  pub finished_at: Option<String>,
  pub exit_code: Option<i32>,
  pub success: bool,
}

pub fn launch_history_list(db: &Db, limit: i64) -> Result<Vec<LaunchHistoryRow>, String> {
  let conn = db.conn.lock().map_err(|e| e.to_string())?;
  let mut stmt = conn
    .prepare(
      "SELECT h.id, h.instance_id, i.name, h.started_at, h.finished_at, h.exit_code, h.success
       FROM launch_history h
       LEFT JOIN instances i ON i.id = h.instance_id
       ORDER BY h.id DESC LIMIT ?1",
    )
    .map_err(|e| e.to_string())?;
  let rows = stmt
    .query_map([limit], |r| {
      Ok(LaunchHistoryRow {
        id: r.get(0)?,
        instance_id: r.get(1)?,
        instance_name: r.get(2)?,
        started_at: r.get(3)?,
        finished_at: r.get(4)?,
        exit_code: r.get(5)?,
        success: r.get::<_, i64>(6)? != 0,
      })
    })
    .map_err(|e| e.to_string())?;
  let mut out = Vec::new();
  for row in rows {
    out.push(row.map_err(|e| e.to_string())?);
  }
  Ok(out)
}

pub fn recommended_java_major(mc_version: &str) -> u8 {
  let trimmed = mc_version.trim();
  // `b1.7.3`, `a1.0.4`, `c0.30`, `rd-132211`…
  if !trimmed.starts_with(|c: char| c.is_ascii_digit()) {
    return 8;
  }
  // Snapshots antiguas: año y semana.
  if let Some((year, week)) = trimmed.split_once('w').and_then(|(y, w)| Some((y.parse::<u32>().ok()?, w.get(..2)?.parse::<u32>().ok()?))) {
    return match year * 100 + week {
      0..=2118 => 8,
      2119..=2143 => 16,
      2144..=2413 => 17,
      _ => 21,
    };
  }

  let parts: Vec<u32> = trimmed
    .split('.')
    .filter_map(|p| {
      p.chars()
        .take_while(|c| c.is_ascii_digit())
        .collect::<String>()
        .parse()
        .ok()
    })
    .collect();
  if parts.is_empty() {
    return 8;
  }
  // Minecraft 26+ (archivos de clase 69) pide Java 25.
  if parts[0] >= 26 {
    return 25;
  }
  // Otras numeraciones posteriores a la 1.x, por si acaso.
  if parts[0] > 1 {
    return 21;
  }
  // Numeración clásica 1.x.
  if parts.len() >= 2 {
    let minor = parts[1];
    if minor >= 21 || (parts.len() >= 3 && parts[1] == 20 && parts[2] >= 5) {
      return 21;
    }
    if minor >= 18 {
      return 17;
    }
    if minor == 17 {
      return 16;
    }
  }
  8
}

const CLIENT_MAIN_CLASS: &str = "net/minecraft/client/main/Main.class";

#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct ClientJarValidation {
  pub launchable: bool,
  pub has_standard_main: bool,
  pub version_prefixed_main: Option<String>,
}

/// Comprueba si un jar se puede abrir con el `net.minecraft.client.main.Main` de vanilla.
pub fn validate_client_jar(jar_path: &Path) -> ClientJarValidation {
  let file = match std::fs::File::open(jar_path) {
    Ok(f) => f,
    Err(_) => {
      return ClientJarValidation {
        launchable: false,
        has_standard_main: false,
        version_prefixed_main: None,
      };
    }
  };
  let mut archive = match zip::ZipArchive::new(std::io::BufReader::new(file)) {
    Ok(a) => a,
    Err(_) => {
      return ClientJarValidation {
        launchable: false,
        has_standard_main: false,
        version_prefixed_main: None,
      };
    }
  };

  if archive.by_name(CLIENT_MAIN_CLASS).is_ok() {
    return ClientJarValidation {
      launchable: true,
      has_standard_main: true,
      version_prefixed_main: None,
    };
  }

  let mut version_prefixed_main: Option<String> = None;
  for name in archive.file_names() {
    let name = name.replace('\\', "/");
    if let Some(prefix) = name.strip_suffix(CLIENT_MAIN_CLASS) {
      let prefix = prefix.trim_end_matches('/');
      if prefix.is_empty() || prefix.contains('/') {
        continue;
      }
      version_prefixed_main = Some(prefix.to_string());
      break;
    }
  }

  ClientJarValidation {
    launchable: false,
    has_standard_main: false,
    version_prefixed_main,
  }
}

#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct LaunchableClientJar {
  pub abs_path: String,
  pub repacked: bool,
  pub note: Option<String>,
}

/// Quita el prefijo de los paquetes de MC (p. ej. `26.2/`) para que `Main` cargue desde el classpath.
pub fn repack_version_prefixed_client_jar(
  source: &Path,
  dest: &Path,
  prefix: &str,
) -> Result<(), String> {
  let prefix_dir = format!("{}/", prefix.trim_end_matches('/'));
  if let Some(parent) = dest.parent() {
    std::fs::create_dir_all(parent).map_err(|e| e.to_string())?;
  }
  let tmp = dest.with_extension("part");
  if tmp.exists() {
    let _ = std::fs::remove_file(&tmp);
  }

  let src_file = std::fs::File::open(source).map_err(|e| e.to_string())?;
  let mut archive =
    zip::ZipArchive::new(std::io::BufReader::new(src_file)).map_err(|e| e.to_string())?;

  let out_file = std::fs::File::create(&tmp).map_err(|e| e.to_string())?;
  let mut writer = zip::ZipWriter::new(std::io::BufWriter::new(out_file));
  let options = zip::write::SimpleFileOptions::default()
    .compression_method(zip::CompressionMethod::Deflated);

  for i in 0..archive.len() {
    let mut entry = archive.by_index(i).map_err(|e| e.to_string())?;
    let name = entry.name().replace('\\', "/");
    let Some(stripped) = name.strip_prefix(&prefix_dir) else {
      continue;
    };
    if stripped.is_empty() || stripped.ends_with('/') {
      continue;
    }
    writer
      .start_file(stripped, options)
      .map_err(|e| e.to_string())?;
    std::io::copy(&mut entry, &mut writer).map_err(|e| e.to_string())?;
  }

  writer.finish().map_err(|e| e.to_string())?;
  std::fs::rename(&tmp, dest).map_err(|e| e.to_string())?;
  Ok(())
}

pub fn ensure_launchable_client_jar(db: &Db, jar_path: &Path) -> Result<LaunchableClientJar, String> {
  let validation = validate_client_jar(jar_path);
  let abs = jar_path.to_string_lossy().to_string();

  if validation.launchable {
    assert_client_jar_binary_compatible(jar_path)?;
    return Ok(LaunchableClientJar {
      abs_path: abs,
      repacked: false,
      note: None,
    });
  }

  let prefix = validation.version_prefixed_main.ok_or_else(|| {
    "El JAR no contiene net.minecraft.client.main.Main en la raíz del ZIP.".to_string()
  })?;

  let digest = crate::download::sha1_file_hex(jar_path)?;
  let cache_dir = launcher_root(db).join("shared/cache/repacked-clients");
  std::fs::create_dir_all(&cache_dir).map_err(|e| e.to_string())?;
  let dest = cache_dir.join(format!("{digest}.jar"));

  if !dest.is_file() {
    repack_version_prefixed_client_jar(jar_path, &dest, &prefix)?;
  }

  if !validate_client_jar(&dest).launchable {
    let _ = std::fs::remove_file(&dest);
    return Err(
      "No se pudo reempaquetar el client.jar personalizado para lanzamiento.".into(),
    );
  }

  assert_client_jar_binary_compatible(&dest)?;

  Ok(LaunchableClientJar {
    abs_path: dest.to_string_lossy().to_string(),
    repacked: true,
    note: Some(format!(
      "Client modificado reempaquetado ({prefix}/ → raíz). Se usa tu JAR, no el oficial de Mojang."
    )),
  })
}

const GAMERULES_CLASS: &str = "net/minecraft/world/level/gamerules/GameRules.class";
const BOOTSTRAP_METHOD: &[u8] = b"bootstrap";

/// Vanilla 26.x espera `GameRules.bootstrap(Registry)`. Los parches de cliente rotos suelen quitarlo.
fn client_jar_has_gamerules_bootstrap(jar_path: &Path) -> bool {
  let file = match std::fs::File::open(jar_path) {
    Ok(f) => f,
    Err(_) => return false,
  };
  let mut archive = match zip::ZipArchive::new(std::io::BufReader::new(file)) {
    Ok(a) => a,
    Err(_) => return false,
  };
  let mut entry = match archive.by_name(GAMERULES_CLASS) {
    Ok(f) => f,
    Err(_) => return true,
  };
  let mut buf = Vec::new();
  if std::io::Read::read_to_end(&mut entry, &mut buf).is_err() {
    return false;
  }
  buf.windows(BOOTSTRAP_METHOD.len())
    .any(|window| window == BOOTSTRAP_METHOD)
}

fn assert_client_jar_binary_compatible(jar_path: &Path) -> Result<(), String> {
  if client_jar_has_gamerules_bootstrap(jar_path) {
    return Ok(());
  }
  Err(
    "El client.jar modificado tiene GameRules incompatible (falta el método bootstrap). \
     El parche rompió clases del juego y no arranca con las librerías vanilla. \
     Parte de shared/versions/{versión}/{versión}.jar, usa un mod Mixin, \
     o aplica /gamerule keepInventory true en el mundo."
      .into(),
  )
}

#[cfg(test)]
mod client_jar_tests {
  use super::*;
  use std::path::Path;

  #[test]
  fn a_jar_wrapped_in_a_version_folder_becomes_launchable() {
    use std::io::Write;
    let dir = std::env::temp_dir().join(format!("metta-repack-{}", uuid::Uuid::new_v4()));
    std::fs::create_dir_all(&dir).unwrap();
    let jar = |path: &Path, files: &[(&str, &[u8])]| {
      let mut z = zip::ZipWriter::new(std::fs::File::create(path).unwrap());
      for (name, raw) in files {
        z.start_file(*name, zip::write::SimpleFileOptions::default()).unwrap();
        z.write_all(raw).unwrap();
      }
      z.finish().unwrap();
    };
    let (src, dest) = (dir.join("a.jar"), dir.join("cache/b.jar"));
    let (main, rules) = (format!("26.2/{CLIENT_MAIN_CLASS}"), format!("26.2/{GAMERULES_CLASS}"));
    jar(&src, &[(&main, b"x"), (&rules, b"..bootstrap..")]);
    let v = validate_client_jar(&src);
    assert!(!v.launchable && v.version_prefixed_main.as_deref() == Some("26.2"));
    repack_version_prefixed_client_jar(&src, &dest, "26.2").unwrap();
    assert!(validate_client_jar(&dest).launchable && assert_client_jar_binary_compatible(&dest).is_ok());
    jar(&src, &[(CLIENT_MAIN_CLASS, b"x"), (GAMERULES_CLASS, b"roto")]);
    assert!(assert_client_jar_binary_compatible(&src).is_err());
    std::fs::remove_dir_all(dir).unwrap();
  }

  #[test]
  fn picks_java_for_every_version() {
    for (mc, java) in [
      ("1.8.9", 8), ("1.16.5", 8), ("1.17.1", 16), ("1.18.2", 17), ("1.20.4", 17), ("1.20.5", 21), ("1.21.11", 21), ("26.1", 25), ("26.1-snapshot-1", 25),
      ("13w41a", 8), ("20w51a", 8), ("21w19a", 16), ("21w44a", 17), ("23w45a", 17), ("24w14a", 21), ("25w41a", 21),
      ("b1.7.3", 8), ("a1.0.4", 8), ("c0.30_01c", 8), ("rd-132211", 8), ("inf-20100618", 8),
    ] {
      assert_eq!(recommended_java_major(mc), java, "{mc}");
    }
  }
}

#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct BackupListItem {
  pub path: String,
  pub name: String,
  pub size_bytes: u64,
  pub modified_at: String,
}

pub fn list_backups(db: &Db) -> Result<Vec<BackupListItem>, String> {
  let root = launcher_root(db);
  let dir = root.join("backups");
  if !dir.is_dir() {
    return Ok(Vec::new());
  }
  let mut out = Vec::new();
  for entry in std::fs::read_dir(&dir).map_err(|e| e.to_string())? {
    let entry = entry.map_err(|e| e.to_string())?;
    let path = entry.path();
    if !path.is_file() {
      continue;
    }
    if path.extension().and_then(|e| e.to_str()) != Some("zip") {
      continue;
    }
    let meta = entry.metadata().map_err(|e| e.to_string())?;
    let modified: chrono::DateTime<chrono::Utc> = meta.modified().map_err(|e| e.to_string())?.into();
    out.push(BackupListItem {
      path: path.to_string_lossy().to_string(),
      name: entry.file_name().to_string_lossy().to_string(),
      size_bytes: meta.len(),
      modified_at: modified.to_rfc3339(),
    });
  }
  out.sort_by(|a, b| b.modified_at.cmp(&a.modified_at));
  Ok(out)
}

pub fn restore_instance_backup(db: &Db, zip_path: &str, instance_path: &str) -> Result<(), String> {
  let root = launcher_root(db);
  let instance = crate::paths::normalize_join(&root, instance_path)?;
  crate::instance_backup::restore(&root, &instance, Path::new(zip_path))
}
