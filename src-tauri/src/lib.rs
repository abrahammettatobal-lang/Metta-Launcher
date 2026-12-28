#![cfg_attr(not(debug_assertions), windows_subsystem = "windows")]
use crate::proc_util::NoConsole;

mod art;
mod auth;
mod bedrock;
mod bedrock_worlds;
mod bisect;
mod blueprint;
mod blueprint3d;
mod chatlist;
mod checkup;
mod codelab;
mod commands;
mod crash;
mod culprits;
mod curseforge;
mod db;
mod diary;
mod download;
mod finder;
mod foreign;
mod game;
mod gamedata;
mod gamefiles;
mod goals;
mod hosting;
mod instance_backup;
mod instances;
mod java;
mod loaders;
mod modconfig;
mod modgame;
mod modmeta;
mod making;
mod mirror;
mod modpack;
mod modsets;
mod modrinth;
mod modver;
mod nbt;
mod nbtedit;
mod newworld;
mod oldversions;
mod options;
mod ownrecipes;
mod packs;
mod packupdate;
mod paths;
mod perks;
mod players;
mod progress;
mod proc_util;
mod repair;
mod recorder;
mod rules;
mod screenshots;
mod skins;
mod servers;
mod stats;
mod storage;
mod system;
mod loot;
mod respack;
mod shortcut;
mod single;
mod sounds;
mod terrain;
mod texts;
mod textures;
mod trash;
mod vault;
mod worldmap;
mod worldpack;
mod worlds;

use loaders::{forge_list_versions, neoforge_list_versions};
use recorder::{
  recorder_delete_recording, recorder_detect_encoders, recorder_find_minecraft_window,
  recorder_get_game_status, recorder_get_settings, recorder_get_status, recorder_ffmpeg_status,
  recorder_install_ffmpeg, recorder_list_audio_devices,
  recorder_list_monitors, recorder_list_recordings, recorder_pause, recorder_probe_hardware,
  recorder_rename_recording, recorder_resume, recorder_save_settings, recorder_screenshot,
  recorder_start, recorder_stop,
};
use chrono::Utc;
use db::{AccountRow, Db, InstanceRow, LogRow};
use serde::{Deserialize, Serialize};
use std::path::{Path, PathBuf};
use std::io::Read;
use std::process::{Command, Stdio};
use std::thread;
use std::time::{Duration, Instant};
use std::sync::Arc;
use tauri::{AppHandle, Manager, State};
use uuid::Uuid;

pub struct AppState {
  pub db: Arc<Db>,
  pub http: reqwest::Client,
  pub recorder: Arc<recorder::RecorderManager>,
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct AppPaths {
  pub app_data_dir: String,
  pub db_path: String,
  pub default_launcher_root: String,
  pub launcher_root: String,
}

fn profile_data_dir(app: &AppHandle) -> Result<PathBuf, String> {
  if let Some(dir) = paths::profile_dir() { return Ok(dir); }
  app.path().app_data_dir().map_err(|e| e.to_string())
}

fn launcher_root_path(db: &Db) -> PathBuf {
  let raw = db
    .setting_get("launcherRoot")
    .ok()
    .flatten()
    .filter(|s| !s.trim().is_empty())
    .map(|s| paths::strip_extended_path_prefix(&s))
    .map(PathBuf::from)
    .unwrap_or_else(paths::default_launcher_root);
  paths::normalize_launcher_root(&raw)
}

const DEFAULT_JVM_ARGS: &str = "-XX:+UnlockExperimentalVMOptions\n-XX:+UseG1GC\n-XX:G1NewSizePercent=20\n-XX:G1ReservePercent=20\n-XX:MaxGCPauseMillis=50\n-XX:G1HeapRegionSize=16M";

fn ensure_folders(db: &Db) -> Result<(), String> {
  let root = launcher_root_path(db);
  if instances::root_lost(db, &root) {
    return Err(instances::lost_text(&root));
  }
  create_folders(&root)?;
  let _ = instances::sync_instances_from_disk(db);
  Ok(())
}

fn create_folders(root: &Path) -> Result<(), String> {
  std::fs::create_dir_all(root).map_err(|e| format!("No se pudo crear la carpeta «{}»: {e}", root.display()))?;
  for sub in [
    "shared/assets/indexes",
    "shared/assets/objects",
    "shared/libraries",
    "shared/versions",
    "shared/version_profiles",
    "shared/forge_runs",
    "shared/neoforge_runs",
    "shared/logs",
    "instances",
  ] {
    std::fs::create_dir_all(root.join(sub)).map_err(|e| e.to_string())?;
  }
  Ok(())
}

fn set_defaults(db: &Db) -> Result<(), String> {
  let jvm = db.setting_get("globalJvmArgs")?;
  if jvm.as_ref().map(|s| s.trim().is_empty()).unwrap_or(true) {
    db.setting_set("globalJvmArgs", DEFAULT_JVM_ARGS)?;
  }
  let jp = db.setting_get("javaPath")?;
  if jp.as_ref().map(|s| s.trim().is_empty()).unwrap_or(true) {
    let cand = java::detect_java_candidates(None);
    if let Some(f) = cand.first() {
      db.setting_set("javaPath", &f.path)?;
    }
  }
  let auto_install = db.setting_get("autoInstallUpdates")?;
  if auto_install.is_none() {
    db.setting_set("autoInstallUpdates", "false")?;
  }
  Ok(())
}

fn resolve_under_launcher_root(db: &Db, raw: &str) -> Result<PathBuf, String> {
  let root = launcher_root_path(db);
  if !root.is_dir() {
    if instances::root_lost(db, &root) {
      return Err(instances::lost_text(&root));
    }
    std::fs::create_dir_all(&root).map_err(|e| e.to_string())?;
  }
  let candidate = Path::new(raw);
  let full = if candidate.is_absolute() {
    candidate.to_path_buf()
  } else {
    root.join(candidate)
  };
  paths::ensure_path_under_root(&root, &full)
}

/// Archivos de entrada externos (p. ej. ZIP en Descargas) o rutas relativas bajo el launcher.
fn resolve_import_archive_path(db: &Db, raw: &str) -> Result<PathBuf, String> {
  let candidate = Path::new(raw);
  if candidate.is_absolute() {
    if !candidate.is_file() {
      return Err(format!("No se encontró el archivo: {raw}"));
    }
    return dunce::canonicalize(candidate)
      .map_err(|e| format!("No se pudo abrir el archivo: {e}"));
  }
  resolve_under_launcher_root(db, raw)
}

fn du_dir(path: &Path) -> Result<u64, String> {
  let mut total = 0u64;
  if path.is_file() {
    return Ok(path.metadata().map(|m| m.len()).unwrap_or(0));
  }
  for entry in std::fs::read_dir(path).map_err(|e| e.to_string())? {
    let entry = entry.map_err(|e| e.to_string())?;
    let p = entry.path();
    let meta = entry.metadata().map_err(|e| e.to_string())?;
    if meta.is_dir() {
      total += du_dir(&p)?;
    } else {
      total += meta.len();
    }
  }
  Ok(total)
}

#[tauri::command]
fn app_paths(app: AppHandle, state: State<'_, AppState>) -> Result<AppPaths, String> {
  let app_data = profile_data_dir(&app)?;
  let db_path = app_data.join("metta.db");
  let root = launcher_root_path(&state.db);
  let root_display = dunce::simplified(&root).to_string_lossy().to_string();
  Ok(AppPaths {
    app_data_dir: app_data.to_string_lossy().to_string(),
    db_path: db_path.to_string_lossy().to_string(),
    default_launcher_root: paths::normalize_launcher_root(&paths::default_launcher_root())
      .to_string_lossy()
      .to_string(),
    launcher_root: root_display,
  })
}

#[tauri::command]
fn setting_get(state: State<'_, AppState>, key: String) -> Result<Option<String>, String> {
  state.db.setting_get(&key)
}

#[tauri::command]
fn setting_set(state: State<'_, AppState>, key: String, value: String) -> Result<(), String> {
  state.db.setting_set(&key, &value)
}

#[tauri::command]
fn launcher_set_root(app: AppHandle, state: State<'_, AppState>, path: String) -> Result<(), String> {
  let p = PathBuf::from(path.trim());
  if !p.is_absolute() {
    return Err("Escribe la ruta completa de la carpeta.".into());
  }
  if !game::running_games().is_empty() {
    return Err("Cierra el juego antes de cambiar la carpeta.".into());
  }
  std::fs::create_dir_all(&p).map_err(|e| format!("No se pudo crear la carpeta: {e}"))?;
  if !checkup::writable(&p) {
    return Err("No se puede escribir en esa carpeta. Elige otra.".into());
  }
  let simple = paths::normalize_launcher_root(&p);
  create_folders(&simple)?;
  let _ = app.asset_protocol_scope().allow_directory(&simple, true);
  state.db.setting_set("launcherRoot", &simple.to_string_lossy())?;
  // La biblioteca pasa a ser la de esa carpeta.
  instances::sync_instances_from_disk(&state.db).map(|_| ())
}

/// `None` si la carpeta del launcher está disponible; si no, qué pasa.
#[tauri::command(async)]
fn root_problem(state: State<'_, AppState>) -> Option<String> {
  ensure_folders(&state.db).err()
}

/// Empezar de cero en la misma carpeta, cuando de verdad ya no existe.
#[tauri::command(async)]
fn root_recreate(state: State<'_, AppState>) -> Result<(), String> {
  create_folders(&launcher_root_path(&state.db))?;
  instances::sync_instances_from_disk(&state.db).map(|_| ())
}

#[tauri::command(async)]
fn log_append(
  state: State<'_, AppState>,
  source: String,
  instance_id: Option<String>,
  level: String,
  message: String,
) -> Result<(), String> {
  state.db.log_insert(&source, instance_id.as_deref(), &level, &message)
}

#[tauri::command(async)]
fn logs_query(
  state: State<'_, AppState>,
  limit: i64,
  level: Option<String>,
  source: Option<String>,
) -> Result<Vec<LogRow>, String> {
  state
    .db
    .logs_query(limit, level.as_deref(), source.as_deref())
}

#[tauri::command(async)]
fn logs_clear(state: State<'_, AppState>) -> Result<(), String> {
  state.db.logs_clear()
}

#[tauri::command(async)]
fn instances_list(state: State<'_, AppState>) -> Result<Vec<InstanceRow>, String> {
  db::instances_list(&state.db)
}

#[tauri::command(async)]
fn instance_get(state: State<'_, AppState>, id: String) -> Result<Option<InstanceRow>, String> {
  db::instance_get(&state.db, &id)
}

#[tauri::command(async)]
fn instance_save(state: State<'_, AppState>, row: InstanceRow) -> Result<(), String> {
  db::instance_upsert(&state.db, &row)?;
  instances::write_instance_meta(&state.db, &row)
}

#[tauri::command]
async fn instance_duplicate(state: State<'_, AppState>, id: String) -> Result<(), String> {
  if game::running_games().iter().any(|g| g.instance_id == id) {
    return Err("Cierra el juego antes de duplicarla: el mundo se está guardando y la copia saldría a medias.".into());
  }
  let db = state.db.clone();
  tauri::async_runtime::spawn_blocking(move || instances::duplicate_instance(&db, &id))
    .await.map_err(|e| e.to_string())?
}

#[tauri::command(async)]
fn instance_delete(state: State<'_, AppState>, id: String) -> Result<(), String> {
  if game::running_games().iter().any(|g| g.instance_id == id) {
    return Err("Cierra el juego antes de eliminar la instancia.".into());
  }
  let row = db::instance_get(&state.db, &id)?
    .ok_or_else(|| "Instancia no encontrada.".to_string())?;
  // Primero los archivos: si algo falla, la instancia sigue en la biblioteca.
  instances::remove_instance_files(&state.db, &row)?;
  db::instance_delete(&state.db, &id)
}

#[tauri::command(async)]
fn instances_sync(state: State<'_, AppState>) -> Result<u32, String> {
  instances::sync_instances_from_disk(&state.db)
}

#[tauri::command]
fn accounts_list(state: State<'_, AppState>) -> Result<Vec<AccountRow>, String> {
  db::accounts_list(&state.db)
}

/// Un perfil local no guarda nada en el llavero: no hay que abrirlo (puede pedir la contraseña).
fn forget_session(db: &Db, account_id: &str) -> Result<(), String> {
  let microsoft = db::accounts_list(db)?.iter().any(|a| a.id == account_id && a.kind == "microsoft");
  if microsoft { auth::keyring_delete_minecraft(account_id) } else { Ok(()) }
}

#[tauri::command(async)]
fn account_delete(state: State<'_, AppState>, id: String) -> Result<(), String> {
  forget_session(&state.db, &id)?;
  db::account_delete(&state.db, &id)?;
  // Sin ninguna elegida no se podría jugar.
  let left = db::accounts_list(&state.db)?;
  match left.first().filter(|_| !left.iter().any(|a| a.is_active)) {
    Some(next) => db::account_set_active(&state.db, &next.id),
    None => Ok(()),
  }
}

#[tauri::command]
fn account_set_active(state: State<'_, AppState>, id: String) -> Result<(), String> {
  db::account_set_active(&state.db, &id)
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct OfflineAccountRequest {
  pub username: String,
}

#[tauri::command]
fn account_add_offline(
  state: State<'_, AppState>,
  payload: OfflineAccountRequest,
) -> Result<AccountRow, String> {
  let name = auth::valid_player_name(&payload.username)?;
  let taken = db::accounts_list(&state.db)?;
  if taken.iter().any(|a| a.kind == "offline" && a.username.eq_ignore_ascii_case(&name)) {
    return Err(format!("Ya tienes una cuenta local llamada {name}."));
  }
  let session = auth::offline_session(&name);
  let id = Uuid::new_v4().to_string();
  let now = Utc::now().to_rfc3339();
  let row = AccountRow {
    id: id.clone(),
    kind: "offline".into(),
    username: session.username.clone(),
    uuid: session.uuid.clone(),
    is_active: false,
    created_at: now.clone(),
    updated_at: now,
  };
  db::account_insert(&state.db, &row)?;
  let list = db::accounts_list(&state.db)?;
  if list.len() == 1 {
    db::account_set_active(&state.db, &id)?;
  }
  Ok(db::accounts_list(&state.db)?
    .into_iter()
    .find(|a| a.id == id)
    .unwrap())
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct LaunchSession {
  pub access_token: String,
  pub uuid: String,
  pub username: String,
  pub user_type: String,
  pub xuid: String,
}

#[tauri::command]
async fn get_launch_session(
  state: State<'_, AppState>,
  account_id: String,
) -> Result<LaunchSession, String> {
  let accounts = db::accounts_list(&state.db)?;
  let acc = accounts
    .into_iter()
    .find(|a| a.id == account_id)
    .ok_or_else(|| "Cuenta no encontrada.".to_string())?;
  if acc.kind == "offline" {
    let token = acc
      .uuid
      .replace('-', "")
      .chars()
      .filter(|c| c.is_ascii_hexdigit())
      .collect::<String>();
    let access_token = if token.len() == 32 {
      token
    } else {
      auth::offline_uuid(&acc.username).as_simple().to_string()
    };
    return Ok(LaunchSession {
      access_token,
      uuid: acc.uuid,
      username: acc.username,
      user_type: "legacy".into(),
      xuid: String::new(),
    });
  }
  let secrets = auth::ensure_valid_secrets(&state.http, &state.db, &account_id).await?;
  // Puede haber cambiado de nombre desde la última vez.
  let username = db::accounts_list(&state.db)?.into_iter().find(|a| a.id == account_id).map_or(acc.username, |a| a.username);
  Ok(LaunchSession {
    access_token: secrets.minecraft_access_token,
    uuid: acc.uuid,
    username,
    user_type: "msa".into(),
    xuid: secrets.xuid.unwrap_or_default(),
  })
}

#[tauri::command(async)]
fn account_logout(state: State<'_, AppState>, account_id: String) -> Result<(), String> {
  forget_session(&state.db, &account_id)?;
  let accounts = db::accounts_list(&state.db)?;
  if accounts.iter().any(|a| a.id == account_id && a.is_active) {
    // Si era la única, no queda ninguna elegida: sin sesión no se puede jugar con ella.
    let next = accounts.iter().find(|a| a.id != account_id).map_or("", |a| a.id.as_str());
    db::account_set_active(&state.db, next)?;
  }
  Ok(())
}

#[tauri::command(rename_all = "camelCase")]
fn instance_touch_last_played(state: State<'_, AppState>, id: String) -> Result<(), String> {
  state.db.instance_touch_last_played(&id)
}

#[tauri::command(async, rename_all = "camelCase")]
fn launch_history_list(state: State<'_, AppState>, limit: i64) -> Result<Vec<system::LaunchHistoryRow>, String> {
  system::launch_history_list(&state.db, limit)
}

#[tauri::command]
async fn microsoft_device_start(
  state: State<'_, AppState>,
) -> Result<auth::DeviceCodeStart, String> {
  auth::microsoft_start_device_flow(&state.http, &state.db).await
}

#[tauri::command(rename_all = "camelCase")]
async fn microsoft_device_poll(
  state: State<'_, AppState>,
  device_code: String,
) -> Result<auth::MicrosoftAuthOutcome, String> {
  let outcome = auth::microsoft_poll_device_code(&state.http, &state.db, &device_code).await?;
  if let auth::MicrosoftAuthOutcome::Success {
    ref account_id,
    ref username,
    ref uuid,
  } = outcome
  {
    let now = Utc::now().to_rfc3339();
    let formatted_uuid = auth::format_uuid(uuid);
    let secrets = auth::keyring_get_minecraft(account_id)?
      .ok_or_else(|| "No se pudieron guardar las credenciales.".to_string())?;

    let existing = db::accounts_list(&state.db)?
      .into_iter()
      .find(|a| {
        a.kind == "microsoft"
          && a.uuid.replace('-', "") == formatted_uuid.replace('-', "")
      });

    let final_id = if let Some(acc) = existing {
      auth::keyring_store_minecraft(&acc.id, &secrets)?;
      auth::keyring_delete_minecraft(account_id)?;
      let row = AccountRow {
        id: acc.id.clone(),
        kind: "microsoft".into(),
        username: username.clone(),
        uuid: formatted_uuid,
        is_active: acc.is_active,
        created_at: acc.created_at,
        updated_at: now,
      };
      db::account_upsert(&state.db, &row)?;
      acc.id
    } else {
      let row = AccountRow {
        id: account_id.clone(),
        kind: "microsoft".into(),
        username: username.clone(),
        uuid: formatted_uuid,
        is_active: false,
        created_at: now.clone(),
        updated_at: now,
      };
      db::account_insert(&state.db, &row)?;
      account_id.clone()
    };

    let list = db::accounts_list(&state.db)?;
    if list.iter().filter(|a| a.is_active).count() == 0 {
      db::account_set_active(&state.db, &final_id)?;
    }

    return Ok(auth::MicrosoftAuthOutcome::Success {
      account_id: final_id,
      username: username.clone(),
      uuid: auth::format_uuid(uuid),
    });
  }
  Ok(outcome)
}

#[tauri::command(rename_all = "camelCase")]
async fn download_file_cmd(
  app: AppHandle,
  state: State<'_, AppState>,
  id: String,
  url: String,
  dest_path: String,
  sha1: Option<String>,
  curseforge_api_key: Option<String>,
) -> Result<(), String> {
  let dest = resolve_under_launcher_root(&state.db, &dest_path)?;
  download::download_to_path(
    &app,
    &state.http,
    &id,
    &url,
    &dest,
    sha1.as_deref(),
    curseforge_api_key.as_deref(),
  )
  .await?;
  Ok(())
}

#[tauri::command(async)]
fn read_text_file(state: State<'_, AppState>, path: String) -> Result<String, String> {
  let p = resolve_under_launcher_root(&state.db, &path)?;
  std::fs::read_to_string(&p).map_err(|e| e.to_string())
}

#[tauri::command(async)]
fn write_text_file(state: State<'_, AppState>, path: String, content: String) -> Result<(), String> {
  paths::write_atomic(&resolve_under_launcher_root(&state.db, &path)?, content.as_bytes())
}

#[tauri::command(async)]
fn write_binary_file(state: State<'_, AppState>, path: String, data: Vec<u8>) -> Result<(), String> {
  paths::write_atomic(&resolve_under_launcher_root(&state.db, &path)?, &data)
}

#[tauri::command(async)]
fn path_exists(state: State<'_, AppState>, path: String) -> Result<bool, String> {
  let p = resolve_under_launcher_root(&state.db, &path)?;
  Ok(p.exists())
}

/// Devuelve las rutas relativas (a la raíz del launcher) que faltan o no son archivos normales.
#[tauri::command(async)]
fn missing_paths_cmd(state: State<'_, AppState>, paths: Vec<String>) -> Result<Vec<String>, String> {
  let mut missing = Vec::new();
  for path in paths {
    match resolve_under_launcher_root(&state.db, &path) {
      Ok(p) => {
        if !p.is_file() {
          missing.push(path);
        }
      }
      Err(_) => missing.push(path),
    }
  }
  Ok(missing)
}

#[tauri::command(async)]
fn mkdir_all_cmd(state: State<'_, AppState>, path: String) -> Result<(), String> {
  let p = resolve_under_launcher_root(&state.db, &path)?;
  std::fs::create_dir_all(&p).map_err(|e| e.to_string())
}

#[tauri::command(async)]
fn remove_file_cmd(state: State<'_, AppState>, path: String) -> Result<(), String> {
  let p = resolve_under_launcher_root(&state.db, &path)?;
  std::fs::remove_file(&p).map_err(|e| e.to_string())
}

#[tauri::command(async)]
fn move_path_cmd(state: State<'_, AppState>, from: String, to: String) -> Result<(), String> {
  let a = resolve_under_launcher_root(&state.db, &from)?;
  let b = resolve_under_launcher_root(&state.db, &to)?;
  std::fs::rename(&a, &b).map_err(|e| e.to_string())
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct DirEntryInfo {
  pub name: String,
  pub path: String,
  pub is_dir: bool,
  pub size: Option<u64>,
}

#[tauri::command(async)]
fn list_dir_cmd(state: State<'_, AppState>, path: String) -> Result<Vec<DirEntryInfo>, String> {
  let p = resolve_under_launcher_root(&state.db, &path)?;
  let mut out = Vec::new();
  for entry in std::fs::read_dir(&p).map_err(|e| e.to_string())? {
    let entry = entry.map_err(|e| e.to_string())?;
    let meta = entry.metadata().map_err(|e| e.to_string())?;
    let name = entry.file_name().to_string_lossy().to_string();
    let full = entry.path();
    out.push(DirEntryInfo {
      path: full.to_string_lossy().to_string(),
      name,
      is_dir: meta.is_dir(),
      size: if meta.is_file() {
        Some(meta.len())
      } else {
        None
      },
    });
  }
  out.sort_by(|a, b| a.name.to_lowercase().cmp(&b.name.to_lowercase()));
  Ok(out)
}

#[tauri::command(async)]
fn dir_disk_usage(state: State<'_, AppState>, path: String) -> Result<u64, String> {
  let p = resolve_under_launcher_root(&state.db, &path)?;
  du_dir(&p)
}

#[tauri::command(async)]
fn sha1_file_cmd(state: State<'_, AppState>, path: String) -> Result<String, String> {
  let p = resolve_under_launcher_root(&state.db, &path)?;
  download::sha1_file_hex(&p)
}

#[tauri::command(async)]
fn extract_zip_cmd(state: State<'_, AppState>, zip_path: String, dest_dir: String) -> Result<(), String> {
  extract_archive_cmd(state, zip_path, dest_dir)
}

#[tauri::command(async)]
fn extract_archive_cmd(state: State<'_, AppState>, archive_path: String, dest_dir: String) -> Result<(), String> {
  let archive_p = resolve_import_archive_path(&state.db, &archive_path)?;
  let dest = resolve_under_launcher_root(&state.db, &dest_dir)?;
  extract_archive_file(&archive_p, &dest)
}

fn extract_archive_file(archive_path: &Path, out_dir: &Path) -> Result<(), String> {
  std::fs::create_dir_all(out_dir).map_err(|e| e.to_string())?;
  let name = archive_path.to_string_lossy().to_lowercase();
  let result = if name.ends_with(".tar.gz") || name.ends_with(".tgz") {
    extract_tar_gz(archive_path, out_dir)
  } else {
    extract_zip_file(archive_path, out_dir)
  };
  #[cfg(target_os = "macos")]
  strip_macos_quarantine(out_dir);
  result
}

#[cfg(unix)]
fn extract_tar_gz(archive_path: &Path, out_dir: &Path) -> Result<(), String> {
  let status = Command::new("tar").no_console()
    .arg("-xzf")
    .arg(archive_path)
    .arg("-C")
    .arg(out_dir)
    .status()
    .map_err(|e| format!("No se pudo ejecutar tar: {e}"))?;
  if status.success() {
    Ok(())
  } else {
    Err("No se pudo extraer el archivo .tar.gz".into())
  }
}

#[cfg(not(unix))]
fn extract_tar_gz(_archive_path: &Path, _out_dir: &Path) -> Result<(), String> {
  Err("Extracción .tar.gz no soportada en esta plataforma.".into())
}

#[cfg(target_os = "macos")]
fn strip_macos_quarantine(path: &Path) {
  if let Some(s) = path.to_str() {
    let _ = Command::new("xattr").no_console()
      .args(["-dr", "com.apple.quarantine", s])
      .stdout(Stdio::null())
      .stderr(Stdio::null())
      .status();
  }
}

fn extract_zip_file(zip_path: &Path, out_dir: &Path) -> Result<(), String> {
  let file = std::fs::File::open(zip_path).map_err(|e| e.to_string())?;
  let mut archive =
    zip::ZipArchive::new(std::io::BufReader::new(file)).map_err(|e| e.to_string())?;
  for i in 0..archive.len() {
    let mut file = archive.by_index(i).map_err(|e| e.to_string())?;
    let outpath = match file.enclosed_name() {
      Some(p) => out_dir.join(p),
      None => continue,
    };
    if file.name().ends_with('/') {
      std::fs::create_dir_all(&outpath).map_err(|e| e.to_string())?;
    } else {
      if let Some(parent) = outpath.parent() {
        std::fs::create_dir_all(parent).map_err(|e| e.to_string())?;
      }
      let mut outfile = std::fs::File::create(&outpath).map_err(|e| e.to_string())?;
      std::io::copy(&mut file, &mut outfile).map_err(|e| e.to_string())?;
    }
  }
  Ok(())
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct RunJavaRequest {
  pub java_path: String,
  pub jar_path: String,
  pub work_dir: String,
  pub args: Vec<String>,
  #[serde(default)]
  pub timeout_secs: Option<u64>,
}

#[tauri::command(async)]
fn run_java_jar(state: State<'_, AppState>, req: RunJavaRequest) -> Result<String, String> {
  let jar = resolve_under_launcher_root(&state.db, &req.jar_path)?;
  let cwd = resolve_under_launcher_root(&state.db, &req.work_dir)?;
  let root = launcher_root_path(&state.db);
  let java = java::resolve_java_executable(&root, &req.java_path)?;
  let mut cmd = Command::new(&java);
  cmd.no_console();
  cmd
    .arg("-Xmx1024M")
    .arg("-jar")
    .arg(&jar)
    .args(&req.args)
    .current_dir(&cwd)
    .stdout(Stdio::piped())
    .stderr(Stdio::piped());

  let mut child = cmd
    .spawn()
    .map_err(|e| format!("Fallo al ejecutar instalador: {e}"))?;

  let stdout = child.stdout.take();
  let stderr = child.stderr.take();

  let out_handle = thread::spawn(move || {
    stdout
      .map(|mut s| {
        let mut buf = Vec::new();
        let _ = s.read_to_end(&mut buf);
        String::from_utf8_lossy(&buf).to_string()
      })
      .unwrap_or_default()
  });
  let err_handle = thread::spawn(move || {
    stderr
      .map(|mut s| {
        let mut buf = Vec::new();
        let _ = s.read_to_end(&mut buf);
        String::from_utf8_lossy(&buf).to_string()
      })
      .unwrap_or_default()
  });

  let timeout = Duration::from_secs(req.timeout_secs.unwrap_or(600));
  let started = Instant::now();
  let status = loop {
    match child.try_wait() {
      Ok(Some(status)) => break status,
      Ok(None) => {
        if started.elapsed() > timeout {
          let _ = child.kill();
          let _ = child.wait();
          let stdout = out_handle.join().unwrap_or_default();
          let stderr = err_handle.join().unwrap_or_default();
          let merged = format!("{stdout}{stderr}");
          return Err(format!(
            "El instalador superó el tiempo límite ({} s). Última salida:\n{}",
            timeout.as_secs(),
            merged.trim()
          ));
        }
        thread::sleep(Duration::from_millis(250));
      }
      Err(e) => return Err(format!("Fallo esperando instalador: {e}")),
    }
  };
  let stdout = out_handle.join().unwrap_or_default();
  let stderr = err_handle.join().unwrap_or_default();
  let merged = format!("{stdout}{stderr}");

  if !status.success() {
    return Err(format!(
      "El instalador terminó con error ({}): {}",
      status,
      merged.trim()
    ));
  }
  Ok(merged)
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct SpawnLaunchRequest {
  pub java_path: String,
  pub cwd: String,
  pub args: Vec<String>,
  pub env: Vec<(String, String)>,
  pub instance_id: Option<String>,
}

#[tauri::command(async)]
fn spawn_java_game(
  app: AppHandle,
  state: State<'_, AppState>,
  req: SpawnLaunchRequest,
) -> Result<(), String> {
  let cwd = PathBuf::from(&req.cwd);
  std::fs::create_dir_all(&cwd).map_err(|e| e.to_string())?;
  let root = launcher_root_path(&state.db);
  let java = java::resolve_java_executable(&root, &req.java_path)?;
  let history_id = if let Some(ref id) = req.instance_id {
    state.db.launch_history_insert_start(id).ok()
  } else {
    None
  };
  let result = game::spawn_game_process(
    app,
    state.db.clone(),
    history_id,
    java.to_string_lossy().to_string(),
    req.args,
    req.cwd,
    req.env,
    req.instance_id.clone().unwrap_or_default(),
  );
  if result.is_ok() {
    if let Some(id) = req.instance_id { let _ = state.db.instance_touch_last_played(&id); }
  } else if let Some(id) = history_id {
    let _ = state.db.launch_history_finish(id, None, false);
  }
  result
}

#[tauri::command(async)]
fn stop_java_game(instance_id: Option<String>) -> Result<(), String> {
  game::stop_game_process(instance_id.as_deref())
}

#[tauri::command]
fn running_games() -> Vec<game::RunningGame> {
  game::running_games()
}

#[tauri::command(async)]
fn java_detect(state: State<'_, AppState>) -> Result<Vec<java::JavaCandidate>, String> {
  Ok(java::detect_java_candidates(Some(&launcher_root_path(&state.db))))
}

#[tauri::command(async)]
fn remove_dir_recursive(state: State<'_, AppState>, path: String) -> Result<(), String> {
  let p = resolve_under_launcher_root(&state.db, &path)?;
  // Una ruta vacía apunta a la carpeta del launcher entera.
  if launcher_root_path(&state.db).starts_with(&p) {
    return Err("Esa carpeta no se puede borrar.".into());
  }
  std::fs::remove_dir_all(&p).map_err(|e| e.to_string())
}

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
  let context = tauri::generate_context!();
  // Al actualizarse, Metta se reinicia con los mismos argumentos: el juego ya se abrió.
  let again = std::env::var_os(single::DONE).is_some();
  let play = single::wanted(std::env::args().skip(1)).filter(|_| !again);
  std::env::set_var(single::DONE, "1");
  // La misma carpeta que `profile_data_dir`, que aquí todavía no se puede preguntar.
  let data = paths::profile_dir().or_else(|| dirs::data_dir().map(|d| d.join(&context.config().identifier)));
  if data.is_some_and(|dir| single::hand_over(&dir, play.as_deref())) {
    return;
  }
  tauri::Builder::default()
    .plugin(tauri_plugin_opener::init())
    .plugin(tauri_plugin_dialog::init())
    .plugin(tauri_plugin_updater::Builder::new().build())
    .plugin(tauri_plugin_process::init())
    .on_window_event(|window, event| {
      if let tauri::WindowEvent::CloseRequested { api, .. } = event {
        if !hosting::may_close(window.app_handle()) {
          api.prevent_close();
        }
      }
    })
    .setup(move |app| {
      let app_data = profile_data_dir(app.handle()).map_err(std::io::Error::other)?;
      std::fs::create_dir_all(&app_data).expect("create app data");
      vault::init(&app_data);
      single::start(app.handle(), &app_data, play.clone());
      let db_path = app_data.join("metta.db");
      let db = Arc::new(Db::open_or_restart(&db_path).map_err(std::io::Error::other)?);
      set_defaults(&db).map_err(std::io::Error::other)?;
      // Con la carpeta en un disco sin conectar, la app se abre igual y lo cuenta.
      if let Err(e) = ensure_folders(&db) {
        let _ = db.log_insert("launcher", None, "error", &e);
      }
      let instances = launcher_root_path(&db).join("instances");
      let ended = |id: &str| instances.join(id).join("logs/latest.log").metadata().and_then(|m| m.modified()).ok().map(Into::into);
      let _ = db.close_open_history(ended);
      let http = reqwest::Client::builder()
        .user_agent(concat!("MettaLauncher/", env!("CARGO_PKG_VERSION"), " (+https://metta-launcher.vercel.app)"))
        .connect_timeout(std::time::Duration::from_secs(30))
        .timeout(std::time::Duration::from_secs(300))
        .build()
        .expect("http client");
      // Las capturas y miniaturas se muestran desde la carpeta del launcher, que en
      // Linux cuelga de una carpeta oculta que el permiso general no cubre.
      let root = launcher_root_path(&db);
      let _ = app.asset_protocol_scope().allow_directory(&root, true);
      app.manage(AppState {
        db: db.clone(),
        http,
        recorder: Arc::new(recorder::RecorderManager::new()),
      });

      #[cfg(debug_assertions)]
      if let Some(w) = app.get_webview_window("main") {
        w.open_devtools();
      }

      Ok(())
    })
    .invoke_handler(tauri::generate_handler![
      app_paths,
      setting_get,
      setting_set,
      launcher_set_root,
      root_problem,
      root_recreate,
      log_append,
      logs_query,
      logs_clear,
      instances_list,
      instance_get,
      instance_save,
      instance_delete,
      instance_duplicate,
      instances_sync,
      accounts_list,
      account_delete,
      account_set_active,
      account_add_offline,
      get_launch_session,
      microsoft_device_start,
      microsoft_device_poll,
      download_file_cmd,
      read_text_file,
      write_text_file,
      write_binary_file,
      path_exists,
      missing_paths_cmd,
      mkdir_all_cmd,
      remove_file_cmd,
      move_path_cmd,
      remove_dir_recursive,
      list_dir_cmd,
      dir_disk_usage,
      sha1_file_cmd,
      extract_zip_cmd,
      extract_archive_cmd,
      host_platform,
      open_devtools,
      run_java_jar,
      forge_list_versions,
      neoforge_list_versions,
      spawn_java_game,
      stop_java_game,
      running_games,
      commands::worlds_list,
      commands::java_probe,
      commands::mods_check,
      commands::world_rename,
      commands::world_recover,
      commands::world_copy,
      commands::world_rules,
      commands::world_rules_save,
      hosting::host_rules,
      hosting::host_rules_save,
      commands::world_delete,
      commands::world_backup,
      commands::world_backups,
      commands::world_backup_restore,
      commands::world_backup_delete,
      commands::world_import,
      commands::world_export,
      commands::worlds_auto_backup,
      commands::datapacks_list,
      commands::datapack_add,
      commands::datapack_remove,
      commands::packs_list,
      commands::pack_add,
      commands::pack_remove,
      commands::pack_set_enabled,
      commands::skin_pack_set,
      commands::options_read,
      commands::options_write,
      commands::options_copy,
      commands::keys_reset,
      modgame::key_names,
      commands::trash_list,
      commands::trash_restore,
      commands::trash_purge,
      commands::trash_purge_old,
      commands::trash_move,
      commands::servers_read,
      commands::servers_write,
      commands::server_status,
      commands::screenshots_list,
      commands::screenshot_delete,
      commands::screenshot_export,
      commands::log_files_list,
      commands::log_file_read,
      commands::crash_summarize,
      commands::text_export,
      culprits::crash_culprits,
      modsets::modsets_list,
      modsets::modset_save,
      modsets::modset_use,
      modsets::modset_delete,
      bisect::bisect_state,
      bisect::bisect_start,
      bisect::bisect_answer,
      bisect::bisect_finish,
      commands::play_stats,
      commands::storage_report,
      commands::storage_clean,
      commands::instance_meta_list,
      commands::instance_meta_save,
      commands::modrinth_search,
      commands::modrinth_project,
      commands::modrinth_versions,
      commands::modrinth_install,
      commands::modrinth_identify,
      commands::content_records,
      commands::modrinth_updates,
      commands::mrpack_inspect,
      commands::mrpack_download,
      commands::mrpack_install,
      commands::mrpack_export,
      commands::foreign_detect,
      commands::foreign_inspect,
      commands::foreign_import,
      commands::system_memory,
      commands::machine,
      commands::download_batch,
      commands::download_cancel,
      commands::code_open,
      commands::code_search,
      commands::code_class,
      commands::code_method,
      commands::code_probe,
      commands::code_catalogue,
      commands::code_recipe,
      commands::code_recipe_save,
      commands::code_prepare,
      hosting::host_list,
      hosting::host_create,
      hosting::host_configure,
      hosting::host_update,
      hosting::host_delete,
      hosting::host_accept_eula,
      hosting::host_start,
      hosting::host_tasks_save,
      hosting::host_task_run,
      hosting::host_icon,
      hosting::host_icon_set,
      hosting::host_stop,
      hosting::host_send,
      hosting::host_console,
      hosting::host_active,
      hosting::host_properties,
      hosting::host_properties_save,
      hosting::host_players,
      hosting::host_player_set,
      hosting::host_backups,
      hosting::host_backup_create,
      hosting::host_backup_restore,
      hosting::host_backup_delete,
      hosting::host_world_bring,
      hosting::host_world_take,
      hosting::host_world_reset,
      hosting::host_mods_copy,
      hosting::host_local_address,
      hosting::host_quit,
      hosting::addons::host_addons,
      hosting::addons::host_addon_install,
      hosting::addons::host_addon_updates,
      hosting::addons::host_addon_add,
      hosting::addons::host_addon_enable,
      hosting::addons::host_addon_remove,
      worldmap::map_info,
      worldmap::map_tile,
      worldmap::map_block,
      blueprint::blueprint_list,
      blueprint::blueprint_open,
      blueprint::blueprint_view,
      blueprint::blueprint_render,
      blueprint::blueprint_import,
      blueprint::blueprint_convert,
      blueprint::blueprint_delete,
      blueprint::blueprint_capture,
      finder::world_find,
      packupdate::pack_state,
      packupdate::pack_installed,
      packupdate::pack_link,
      packupdate::pack_plan,
      packupdate::pack_update,
      loot::loot_tables,
      loot::loot_read,
      loot::loot_save,
      loot::loot_export,
      newworld::world_new_choices,
      newworld::world_new,
      chatlist::chat_commands_ready,
      art::art_read,
      art::art_save,
      art::art_add_painting,
      art::art_add_song,
      perks::perks_read,
      perks::perks_save,
      perks::perks_export,
      terrain::terrain_read,
      terrain::terrain_save,
      terrain::terrain_add_build,
      terrain::terrain_export,
      terrain::terrain_copy,
      terrain::terrain_worlds,
      oldversions::assets_prepare_old,
      oldversions::client_log4j_config,
      oldversions::forge_old_install,
      making::making_read,
      making::making_save,
      making::making_export,
      goals::goals_read,
      goals::goals_save,
      goals::goals_export,
      mirror::backups_mirror,
      mirror::backups_mirror_check,
      shortcut::shortcut_create,
      single::take_wanted_instance,
      sounds::sound_list,
      sounds::sound_clip,
      sounds::sound_file,
      sounds::sound_save,
      sounds::sound_reset_all,
      sounds::sound_export,
      texts::text_list,
      texts::text_save,
      texts::text_splashes,
      texts::text_reset_all,
      texts::text_pack_export,
      textures::texture_list,
      textures::texture_open,
      textures::texture_thumbs,
      textures::texture_save,
      textures::texture_reset,
      textures::texture_export,
      ownrecipes::own_recipes,
      ownrecipes::own_recipes_save,
      ownrecipes::own_recipes_export,
      progress::world_progress,
      modconfig::config_files,
      modconfig::config_read,
      modconfig::config_save,
      modconfig::config_undo,
      modconfig::config_search,
      gamedata::game_data,
      gamedata::game_items,
      gamefiles::game_names,
      gamefiles::set_language,
      modgame::mod_game_data,
      modgame::mod_names,
      gamefiles::game_icons,
      players::players_list,
      nbtedit::nbt_files,
      nbtedit::nbt_view,
      nbtedit::nbt_find,
      nbtedit::nbt_save,
      nbtedit::nbt_copies,
      nbtedit::nbt_restore,
      players::player_edit,
      players::player_in_backup,
      players::player_restore,
      worldmap::map_export,
      worldmap::map_prune_preview,
      worldmap::map_prune,
      java_detect,
      bedrock_detect,
      bedrock_launch,
      bedrock_open_folder,
      bedrock_open_store,
      bedrock_worlds::bedrock_worlds,
      bedrock_worlds::bedrock_world_export,
      bedrock_worlds::bedrock_world_backup,
      bedrock_worlds::bedrock_world_delete,
      bedrock_worlds::bedrock_backups,
      bedrock_worlds::bedrock_backup_restore,
      bedrock_worlds::bedrock_backup_delete,
      bedrock_worlds::bedrock_import,
      skins::skin_upload,
      skins::skin_export,
      reset_microsoft_skin,
      resolve_minecraft_skin,
      account_logout,
      instance_touch_last_played,
      launch_history_list,
      system_diagnose,
      network_check,
      cache_clear,
      instance_repair,
      instance_backup,
      launcher_check_update,
      recommended_java,
      mod_parse_metadata,
      validate_client_jar,
      ensure_launchable_client_jar,
      backups_list,
      instance_restore_backup,
      modpack::modpack_detect_root,
      modpack::modpack_read_manifest,
      modpack::modpack_copy_overrides,
      modpack::modpack_copy_tree,
      modpack::modpack_count_mod_jars,
      curseforge_project_name,
      diary::diary_read,
      curseforge_get_download_info,
      curseforge_find_compatible_file,
      recorder_get_settings,
      recorder_save_settings,
  recorder_get_status,
  recorder_ffmpeg_status,
  recorder_install_ffmpeg,
  recorder_probe_hardware,
      recorder_detect_encoders,
      recorder_list_audio_devices,
      recorder_list_monitors,
      recorder_find_minecraft_window,
      recorder_get_game_status,
      recorder_start,
      recorder_stop,
      recorder_pause,
      recorder_resume,
      recorder_screenshot,
      recorder_list_recordings,
      recorder_delete_recording,
      recorder_rename_recording,
    ])
    .build(context)
    .expect("no se pudo arrancar la aplicación")
    .run(|app, event| {
      if let tauri::RunEvent::Exit = event {
        hosting::on_exit(app);
      }
    });
}

#[tauri::command(async)]
fn system_diagnose(app: AppHandle, state: State<'_, AppState>) -> Result<system::SystemDiagnostic, String> {
  let app_data = profile_data_dir(&app)?;
  Ok(system::collect_diagnostics(&state.db, &app_data))
}

#[tauri::command]
async fn network_check(state: State<'_, AppState>) -> Result<Vec<checkup::NetworkEndpoint>, String> {
  Ok(checkup::network(&state.http).await)
}

#[tauri::command(async, rename_all = "camelCase")]
fn cache_clear(state: State<'_, AppState>, include_old_logs: bool) -> Result<system::CacheClearResult, String> {
  system::clear_cache(&state.db, include_old_logs)
}

#[tauri::command(async, rename_all = "camelCase")]
fn instance_repair(
  state: State<'_, AppState>,
  instance_path: String,
  minecraft_version: String,
) -> Result<system::RepairReport, String> {
  let root = launcher_root_path(&state.db);
  // Una versión es un nombre de carpeta, nunca una ruta.
  paths::safe_relative(&root, &format!("shared/versions/{minecraft_version}"))?;
  let instance = resolve_under_launcher_root(&state.db, &instance_path)?;
  Ok(repair::run(&root, &instance, &minecraft_version))
}

#[tauri::command(async, rename_all = "camelCase")]
fn instance_backup(
  state: State<'_, AppState>,
  instance_path: String,
  name: String,
) -> Result<system::BackupInfo, String> {
  system::create_instance_backup(&state.db, &instance_path, &name)
}

#[tauri::command]
async fn launcher_check_update(state: State<'_, AppState>) -> Result<system::LauncherUpdateInfo, String> {
  Ok(system::check_launcher_update(&state.http).await)
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct HostPlatform {
  pub os: String,
  pub arch: String,
}

#[tauri::command]
fn host_platform() -> HostPlatform {
  HostPlatform {
    os: std::env::consts::OS.to_string(),
    arch: std::env::consts::ARCH.to_string(),
  }
}

#[tauri::command]
fn open_devtools(app: AppHandle) -> Result<(), String> {
  app
    .get_webview_window("main")
    .ok_or_else(|| "Ventana principal no encontrada.".to_string())?
    .open_devtools();
  Ok(())
}

#[tauri::command]
fn recommended_java(minecraft_version: String) -> u8 {
  system::recommended_java_major(&minecraft_version)
}

#[tauri::command(async, rename_all = "camelCase")]
fn mod_parse_metadata(jar_path: String) -> Result<modmeta::ModMetadata, String> {
  Ok(modmeta::parse(Path::new(&jar_path)))
}

#[tauri::command(async, rename_all = "camelCase")]
fn validate_client_jar(
  state: State<'_, AppState>,
  jar_path: String,
) -> Result<system::ClientJarValidation, String> {
  let p = resolve_under_launcher_root(&state.db, &jar_path)?;
  Ok(system::validate_client_jar(&p))
}

#[tauri::command(async, rename_all = "camelCase")]
fn ensure_launchable_client_jar(
  state: State<'_, AppState>,
  jar_path: String,
) -> Result<system::LaunchableClientJar, String> {
  let p = resolve_under_launcher_root(&state.db, &jar_path)?;
  system::ensure_launchable_client_jar(&state.db, &p)
}

#[tauri::command(async)]
fn backups_list(state: State<'_, AppState>) -> Result<Vec<system::BackupListItem>, String> {
  system::list_backups(&state.db)
}

#[tauri::command(async, rename_all = "camelCase")]
fn instance_restore_backup(
  state: State<'_, AppState>,
  zip_path: String,
  instance_path: String,
) -> Result<(), String> {
  system::restore_instance_backup(&state.db, &zip_path, &instance_path)
}

#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
struct CurseForgeDependency {
  project_id: u32,
  relation_type: u32,
}

#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
struct CurseForgeDownloadInfo {
  project_id: u32,
  file_id: u32,
  download_url: String,
  file_name: String,
  /// `mods`, `resourcepacks` o `shaderpacks`.
  folder: &'static str,
  sha1: Option<String>,
  dependencies: Vec<CurseForgeDependency>,
}

fn parse_curseforge_dependencies(file_json: &serde_json::Value) -> Vec<CurseForgeDependency> {
  let mut out = Vec::new();
  let Some(deps) = file_json.pointer("/data/dependencies").and_then(|v| v.as_array()) else {
    return out;
  };
  for dep in deps {
    let Some(project_id) = dep.get("modId").and_then(|v| v.as_u64()) else {
      continue;
    };
    let relation_type = dep
      .get("relationType")
      .and_then(|v| v.as_u64())
      .unwrap_or(0) as u32;
    out.push(CurseForgeDependency {
      project_id: project_id as u32,
      relation_type,
    });
  }
  out
}

fn curseforge_download_info_from_json(
  project_id: u32,
  file_id: u32,
  file_json: &serde_json::Value,
) -> CurseForgeDownloadInfo {
  let file_name = file_json
    .pointer("/data/fileName")
    .and_then(|v| v.as_str())
    .unwrap_or("mod.jar")
    .to_string();
  let download_url = file_json
    .pointer("/data/downloadUrl")
    .and_then(|v| v.as_str())
    .filter(|s| !s.is_empty())
    .map(str::to_string)
    .unwrap_or_else(|| curseforge_cdn_url(file_id, &file_name));
  CurseForgeDownloadInfo {
    project_id,
    file_id,
    download_url,
    file_name,
    folder: curseforge::folder_for(&file_json["data"]),
    sha1: curseforge::sha1_of(&file_json["data"]),
    dependencies: parse_curseforge_dependencies(file_json),
  }
}

fn curseforge_loader_type(loader: &str) -> u32 {
  match loader {
    "forge" => 1,
    "fabric" => 4,
    "quilt" => 5,
    "neoforge" => 6,
    _ => 0,
  }
}

fn curseforge_loader_label_matches(entry: &str, loader_type: &str) -> bool {
  let lower = entry.to_lowercase();
  match loader_type {
    "fabric" => lower == "fabric",
    "quilt" => lower == "quilt",
    "forge" => lower == "forge",
    "neoforge" => lower == "neoforge",
    _ => true,
  }
}

fn curseforge_file_matches(
  file: &serde_json::Value,
  game_version: &str,
  loader_type: &str,
) -> bool {
  let Some(versions) = file.get("gameVersions").and_then(|v| v.as_array()) else {
    return false;
  };
  let mut has_mc = false;
  let mut loader_tags: Vec<String> = Vec::new();
  for v in versions {
    let Some(s) = v.as_str() else { continue };
    if s == game_version {
      has_mc = true;
    } else if !s.contains('.') {
      loader_tags.push(s.to_lowercase());
    }
  }
  if !has_mc {
    return false;
  }
  if loader_type.is_empty() || loader_type == "vanilla" {
    return true;
  }
  if loader_tags.is_empty() {
    return true;
  }
  loader_tags
    .iter()
    .any(|tag| curseforge_loader_label_matches(tag, loader_type))
}

async fn curseforge_fetch_mod_files(
  http: &reqwest::Client,
  api_key: &str,
  project_id: u32,
  game_version: &str,
  mod_loader_type: Option<u32>,
) -> Result<Vec<serde_json::Value>, String> {
  let mut url = format!(
    "https://api.curseforge.com/v1/mods/{project_id}/files?gameVersion={}&pageSize=50&sortField=2&sortOrder=desc",
    urlencoding::encode(game_version)
  );
  if let Some(loader) = mod_loader_type.filter(|l| *l > 0) {
    url.push_str(&format!("&modLoaderType={loader}"));
  }
  let res = http
    .get(&url)
    .header("x-api-key", api_key)
    .header("Accept", "application/json")
    .send()
    .await
    .map_err(|e| format!("CurseForge API: {e}"))?;
  if !res.status().is_success() {
    return Err(format!(
      "CurseForge API error {} al listar archivos del mod {project_id}",
      res.status()
    ));
  }
  let json: serde_json::Value = res.json().await.map_err(|e| format!("CurseForge API JSON: {e}"))?;
  Ok(json
    .get("data")
    .and_then(|v| v.as_array())
    .map(|arr| arr.iter().cloned().collect())
    .unwrap_or_default())
}

async fn curseforge_mod_display_name(
  http: &reqwest::Client,
  api_key: &str,
  project_id: u32,
) -> String {
  let url = format!("https://api.curseforge.com/v1/mods/{project_id}");
  let Ok(res) = http
    .get(&url)
    .header("x-api-key", api_key)
    .header("Accept", "application/json")
    .send()
    .await
  else {
    return format!("mod {project_id}");
  };
  if !res.status().is_success() {
    return format!("mod {project_id}");
  }
  let Ok(json) = res.json::<serde_json::Value>().await else {
    return format!("mod {project_id}");
  };
  json
    .pointer("/data/name")
    .and_then(|v| v.as_str())
    .unwrap_or("mod desconocido")
    .to_string()
}

#[tauri::command(rename_all = "camelCase")]
async fn curseforge_project_name(state: State<'_, AppState>, project_id: u32, api_key: String) -> Result<String, String> {
  Ok(curseforge_mod_display_name(&state.http, api_key.trim(), project_id).await)
}

fn curseforge_cdn_url(file_id: u32, file_name: &str) -> String {
  let id = file_id.to_string();
  let (part1, part2) = if id.len() <= 4 {
    (id, "0".to_string())
  } else {
    (id[..4].to_string(), id[4..].to_string())
  };
  format!(
    "https://edge.forgecdn.net/files/{}/{}/{}",
    part1,
    part2,
    urlencoding::encode(file_name)
  )
}

#[tauri::command(rename_all = "camelCase")]
async fn curseforge_get_download_info(
  state: State<'_, AppState>,
  project_id: u32,
  file_id: u32,
  api_key: String,
) -> Result<CurseForgeDownloadInfo, String> {
  let key = api_key.trim();
  if key.is_empty() {
    return Err(
      "Configura tu CurseForge API Key en Ajustes para importar modpacks.".into(),
    );
  }

  let file_url = format!(
    "https://api.curseforge.com/v1/mods/{project_id}/files/{file_id}"
  );
  let file_res = state
    .http
    .get(&file_url)
    .header("x-api-key", key)
    .header("Accept", "application/json")
    .send()
    .await
    .map_err(|e| format!("CurseForge API: {e}"))?;
  if !file_res.status().is_success() {
    return Err(format!(
      "CurseForge API error {} al consultar mod {project_id} file {file_id}",
      file_res.status()
    ));
  }
  let file_json: serde_json::Value = file_res
    .json()
    .await
    .map_err(|e| format!("CurseForge API JSON: {e}"))?;

  Ok(curseforge_download_info_from_json(project_id, file_id, &file_json))
}

#[tauri::command(rename_all = "camelCase")]
async fn curseforge_find_compatible_file(
  state: State<'_, AppState>,
  project_id: u32,
  game_version: String,
  loader_type: String,
  api_key: String,
) -> Result<CurseForgeDownloadInfo, String> {
  let key = api_key.trim();
  if key.is_empty() {
    return Err(
      "Configura tu CurseForge API Key en Ajustes para importar modpacks.".into(),
    );
  }

  let gv = game_version.trim();
  let lt = loader_type.trim();
  let loader = curseforge_loader_type(lt);

  let mut candidates = curseforge_fetch_mod_files(&state.http, key, project_id, gv, Some(loader))
    .await
    .unwrap_or_default();
  if !candidates
    .iter()
    .any(|f| curseforge_file_matches(f, gv, lt))
  {
    let mut extra =
      curseforge_fetch_mod_files(&state.http, key, project_id, gv, None).await.unwrap_or_default();
    for file in extra.drain(..) {
      let id = file.get("id").and_then(|v| v.as_u64());
      if candidates
        .iter()
        .any(|c| c.get("id").and_then(|v| v.as_u64()) == id)
      {
        continue;
      }
      candidates.push(file);
    }
  }

  let Some(file) = candidates
    .iter()
    .find(|f| curseforge_file_matches(f, gv, lt))
  else {
    let name = curseforge_mod_display_name(&state.http, key, project_id).await;
    return Err(format!(
      "No hay versión de {name} ({project_id}) compatible con {lt} {gv} (p. ej. dependencia de otro loader)"
    ));
  };
  let file_id = file
    .get("id")
    .and_then(|v| v.as_u64())
    .ok_or_else(|| format!("Archivo de CurseForge inválido para mod {project_id}"))? as u32;

  let file_url = format!(
    "https://api.curseforge.com/v1/mods/{project_id}/files/{file_id}"
  );
  let file_res = state
    .http
    .get(&file_url)
    .header("x-api-key", key)
    .header("Accept", "application/json")
    .send()
    .await
    .map_err(|e| format!("CurseForge API: {e}"))?;
  if !file_res.status().is_success() {
    return Err(format!(
      "CurseForge API error {} al consultar mod {project_id} file {file_id}",
      file_res.status()
    ));
  }
  let file_json: serde_json::Value = file_res
    .json()
    .await
    .map_err(|e| format!("CurseForge API JSON: {e}"))?;

  Ok(curseforge_download_info_from_json(project_id, file_id, &file_json))
}

// ─── Bedrock (solo funciona en Windows; los comandos se registran siempre para
// que la interfaz pueda decir con claridad que el sistema no es compatible).
// ─────────────────────────────────────────────────────────────────────────────

#[tauri::command]
async fn bedrock_detect() -> Result<bedrock::BedrockInstallation, String> {
  tokio::task::spawn_blocking(bedrock::detect)
    .await
    .map_err(|e| e.to_string())
}

#[tauri::command]
async fn bedrock_launch() -> Result<(), String> {
  tokio::task::spawn_blocking(bedrock::launch)
    .await
    .map_err(|e| e.to_string())?
}

#[tauri::command(rename_all = "camelCase")]
async fn bedrock_open_folder(kind: String) -> Result<String, String> {
  tokio::task::spawn_blocking(move || bedrock::open_folder(&kind))
    .await
    .map_err(|e| e.to_string())?
}

#[tauri::command]
async fn bedrock_open_store() -> Result<(), String> {
  tokio::task::spawn_blocking(bedrock::open_store)
    .await
    .map_err(|e| e.to_string())?
}

// ─── Skin (Microsoft accounts → Mojang Services API) ────────────────────────

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct ResolvedSkin {
  pub uuid: String,
  pub name: String,
  pub skin_url: String,
  pub model: String,
  pub skin_bytes: Vec<u8>,
}

#[tauri::command(rename_all = "camelCase")]
async fn resolve_minecraft_skin(
  state: State<'_, AppState>,
  username: String,
) -> Result<ResolvedSkin, String> {
  use base64::{engine::general_purpose::STANDARD as B64, Engine as _};

  let trimmed = username.trim();
  if trimmed.is_empty() {
    return Err("Nombre vacío.".into());
  }

  let lookup_url = format!(
    "https://api.mojang.com/users/profiles/minecraft/{}",
    urlencoding::encode(trimmed)
  );
  let lookup_res = state
    .http
    .get(&lookup_url)
    .header("User-Agent", concat!("MettaLauncher/", env!("CARGO_PKG_VERSION")))
    .send()
    .await
    .map_err(|e| format!("Mojang lookup: {e}"))?;
  if lookup_res.status() == 204 || lookup_res.status() == 404 {
    return Err(format!("El jugador \"{trimmed}\" no existe en Mojang."));
  }
  let lookup_json: serde_json::Value = lookup_res
    .error_for_status()
    .map_err(|e| format!("Mojang lookup: {e}"))?
    .json()
    .await
    .map_err(|e| e.to_string())?;
  let uuid = lookup_json
    .get("id")
    .and_then(|v| v.as_str())
    .ok_or("Respuesta inválida del API de Mojang.")?
    .to_string();
  let real_name = lookup_json
    .get("name")
    .and_then(|v| v.as_str())
    .unwrap_or(trimmed)
    .to_string();

  let profile_url = format!(
    "https://sessionserver.mojang.com/session/minecraft/profile/{}?unsigned=true",
    uuid
  );
  let profile: serde_json::Value = state
    .http
    .get(&profile_url)
    .header("User-Agent", concat!("MettaLauncher/", env!("CARGO_PKG_VERSION")))
    .send()
    .await
    .map_err(|e| format!("Mojang session: {e}"))?
    .error_for_status()
    .map_err(|e| format!("Mojang session: {e}"))?
    .json()
    .await
    .map_err(|e| e.to_string())?;

  let properties = profile
    .get("properties")
    .and_then(|v| v.as_array())
    .ok_or("Perfil sin propiedades de textura.")?;
  let textures_prop = properties
    .iter()
    .find(|p| p.get("name").and_then(|n| n.as_str()) == Some("textures"))
    .ok_or("El perfil no tiene textura de skin.")?;
  let value_b64 = textures_prop
    .get("value")
    .and_then(|v| v.as_str())
    .ok_or("Textura sin payload base64.")?;
  let decoded_bytes = B64
    .decode(value_b64)
    .map_err(|e| format!("base64: {e}"))?;
  let decoded: serde_json::Value =
    serde_json::from_slice(&decoded_bytes).map_err(|e| e.to_string())?;

  let skin = decoded
    .pointer("/textures/SKIN")
    .ok_or("El jugador no tiene skin personalizada (usa la skin por defecto).")?;
  let skin_url = skin
    .get("url")
    .and_then(|v| v.as_str())
    .ok_or("Skin sin URL.")?
    .to_string();
  let model = skin
    .pointer("/metadata/model")
    .and_then(|v| v.as_str())
    .unwrap_or("classic");
  let model = if model == "slim" { "slim" } else { "classic" };

  let bytes = state
    .http
    .get(&skin_url)
    .header("User-Agent", concat!("MettaLauncher/", env!("CARGO_PKG_VERSION")))
    .send()
    .await
    .map_err(|e| format!("Descarga de skin: {e}"))?
    .error_for_status()
    .map_err(|e| format!("Descarga de skin: {e}"))?
    .bytes()
    .await
    .map_err(|e| format!("Descarga de skin: {e}"))?
    .to_vec();

  Ok(ResolvedSkin {
    uuid,
    name: real_name,
    skin_url,
    model: model.to_string(),
    skin_bytes: bytes,
  })
}

#[tauri::command(rename_all = "camelCase")]
async fn reset_microsoft_skin(
  state: State<'_, AppState>,
  account_id: String,
) -> Result<(), String> {
  let secrets = auth::ensure_valid_secrets(&state.http, &state.db, &account_id).await?;

  let res = state
    .http
    .delete("https://api.minecraftservices.com/minecraft/profile/skins/active")
    .bearer_auth(&secrets.minecraft_access_token)
    .send()
    .await
    .map_err(|e| format!("Mojang API: {e}"))?;

  let status = res.status();
  if !status.is_success() {
    let body = res.text().await.unwrap_or_default();
    return Err(format!("Mojang API {status}: {body}"));
  }
  Ok(())
}
