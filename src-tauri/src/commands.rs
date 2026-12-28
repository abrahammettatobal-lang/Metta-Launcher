//! Comandos de mundos, contenido, servidores, capturas, estadísticas y almacenamiento.

use crate::db::{self, InstanceMeta};
use crate::{
  crash, launcher_root_path, modrinth, options, packs, resolve_under_launcher_root, rules, screenshots, servers, stats,
  storage, trash, worlds, AppState,
};
use std::collections::BTreeMap;
use std::path::{Path, PathBuf};
use tauri::{AppHandle, State};

type Result<T> = std::result::Result<T, String>;
type App<'a> = State<'a, AppState>;

fn root(state: &AppState) -> PathBuf {
  launcher_root_path(&state.db)
}

pub fn instance(state: &AppState, path: &str) -> Result<PathBuf> {
  resolve_under_launcher_root(&state.db, path)
}

/// Cambiar archivos del mundo con el juego abierto puede corromperlo.
pub(crate) fn ensure_closed(state: &AppState, instance_path: &str) -> Result<()> {
  let open = crate::game::running_games();
  if open.is_empty() {
    return Ok(());
  }
  let busy = db::instances_list(&state.db)?
    .iter()
    .any(|i| i.instance_path == instance_path && open.iter().any(|g| g.instance_id == i.id));
  if busy {
    return Err("Cierra el juego antes de hacer este cambio.".into());
  }
  Ok(())
}

// ─── Mundos ──────────────────────────────────────────────────────────────────

#[tauri::command(async)]
pub fn worlds_list(state: App<'_>, instance_path: String) -> Result<Vec<worlds::WorldInfo>> {
  worlds::list(&instance(&state, &instance_path)?)
}

#[tauri::command(async)]
pub fn world_rename(state: App<'_>, instance_path: String, folder: String, name: String) -> Result<()> {
  ensure_closed(&state, &instance_path)?;
  worlds::rename(&instance(&state, &instance_path)?, &folder, &name)
}

#[tauri::command(async)]
pub fn world_recover(state: App<'_>, instance_path: String, folder: String) -> Result<()> {
  ensure_closed(&state, &instance_path)?;
  worlds::recover(&instance(&state, &instance_path)?, &folder)
}

#[tauri::command(async)]
pub fn world_rules(state: App<'_>, instance_path: String, folder: String) -> Result<rules::WorldRules> {
  rules::read(&worlds::world_dir(&instance(&state, &instance_path)?, &folder)?)
}

#[tauri::command(async)]
pub fn world_rules_save(
  state: App<'_>,
  instance_path: String,
  folder: String,
  changes: rules::RuleChanges,
) -> Result<()> {
  ensure_closed(&state, &instance_path)?;
  rules::write(&worlds::world_dir(&instance(&state, &instance_path)?, &folder)?, &changes)
}

#[tauri::command(async)]
pub fn world_copy(state: App<'_>, instance_path: String, folder: String, target_path: String) -> Result<String> {
  ensure_closed(&state, &instance_path)?;
  worlds::copy(&instance(&state, &instance_path)?, &folder, &instance(&state, &target_path)?)
}

#[tauri::command(async)]
pub fn world_delete(state: App<'_>, instance_path: String, folder: String) -> Result<()> {
  ensure_closed(&state, &instance_path)?;
  worlds::delete(&root(&state), &instance(&state, &instance_path)?, &folder)
}

#[tauri::command(async)]
pub fn world_backup(state: App<'_>, instance_path: String, folder: String) -> Result<worlds::WorldBackup> {
  worlds::backup(&root(&state), &instance(&state, &instance_path)?, &folder)
}

#[tauri::command(async)]
pub fn world_backups(state: App<'_>, instance_path: String) -> Result<Vec<worlds::WorldBackup>> {
  Ok(worlds::list_backups(&root(&state), &instance(&state, &instance_path)?))
}

#[tauri::command(async)]
pub fn world_backup_restore(state: App<'_>, instance_path: String, file_name: String) -> Result<String> {
  worlds::restore_backup(&root(&state), &instance(&state, &instance_path)?, &file_name)
}

#[tauri::command(async)]
pub fn world_backup_delete(state: App<'_>, instance_path: String, file_name: String) -> Result<()> {
  worlds::delete_backup(&root(&state), &instance(&state, &instance_path)?, &file_name)
}

#[tauri::command(async)]
pub fn world_import(state: App<'_>, instance_path: String, zip_path: String) -> Result<String> {
  worlds::import_zip(&instance(&state, &instance_path)?, Path::new(&zip_path))
}

#[tauri::command(async)]
pub fn world_export(state: App<'_>, instance_path: String, folder: String, dest: String) -> Result<()> {
  worlds::export_zip(&instance(&state, &instance_path)?, &folder, Path::new(&dest))
}

/// Copia de todos los mundos antes de jugar, conservando las `keep` últimas de cada uno.
#[tauri::command(async)]
pub fn worlds_auto_backup(state: App<'_>, instance_path: String, keep: usize) -> Result<u32> {
  let (root, dir) = (root(&state), instance(&state, &instance_path)?);
  let backups = worlds::list_backups(&root, &dir);
  let mut made = 0;
  let mut failed: Vec<String> = Vec::new();
  for world in worlds::list(&dir)?.into_iter().filter(|w| !w.damaged) {
    // Sin partidas desde la última copia no hay nada nuevo que guardar.
    let fresh = backups.iter().find(|b| b.world == world.folder).and_then(|b| {
      let at = chrono::DateTime::parse_from_rfc3339(&b.created_at).ok()?.timestamp_millis();
      Some(at >= world.last_played?)
    });
    if fresh == Some(true) {
      continue;
    }
    // Un mundo que no se deja copiar no impide guardar los demás.
    match worlds::auto_backup(&root, &dir, &world.folder).and_then(|_| worlds::prune_backups(&root, &dir, &world.folder, keep)) {
      Ok(_) => made += 1,
      Err(e) => failed.push(format!("«{}»: {e}", world.name)),
    }
  }
  if failed.is_empty() { Ok(made) } else { Err(failed.join(" · ")) }
}

#[tauri::command(async)]
pub fn datapacks_list(state: App<'_>, instance_path: String, folder: String) -> Result<Vec<worlds::DatapackInfo>> {
  worlds::datapacks(&instance(&state, &instance_path)?, &folder)
}

#[tauri::command(async)]
pub fn datapack_add(state: App<'_>, instance_path: String, folder: String, source: String) -> Result<()> {
  worlds::add_datapack(&instance(&state, &instance_path)?, &folder, Path::new(&source))
}

#[tauri::command(async)]
pub fn datapack_remove(state: App<'_>, instance_path: String, folder: String, file_name: String) -> Result<()> {
  ensure_closed(&state, &instance_path)?;
  worlds::remove_datapack(&root(&state), &instance(&state, &instance_path)?, &folder, &file_name)
}

// ─── Paquetes, opciones y papelera ───────────────────────────────────────────

#[tauri::command(async)]
pub fn packs_list(state: App<'_>, instance_path: String, kind: String) -> Result<Vec<packs::PackInfo>> {
  packs::list(&instance(&state, &instance_path)?, &kind)
}

#[tauri::command(async)]
pub fn pack_add(state: App<'_>, instance_path: String, kind: String, source: String) -> Result<String> {
  packs::add(&instance(&state, &instance_path)?, &kind, Path::new(&source))
}

#[tauri::command(async)]
pub fn pack_remove(state: App<'_>, instance_path: String, kind: String, file_name: String) -> Result<()> {
  ensure_closed(&state, &instance_path)?;
  packs::remove(&root(&state), &instance(&state, &instance_path)?, &kind, &file_name)
}

fn pack_style_of(state: &AppState, instance_path: &str) -> Result<packs::PackStyle> {
  let row = db::instances_list(&state.db)?.into_iter().find(|i| i.instance_path == instance_path);
  Ok(row.map_or(packs::PackStyle::Prefixed, |i| packs::pack_style(&i.minecraft_version)))
}

/// Deja puesta (o quita) la skin sin cuenta, que va como paquete de recursos.
#[tauri::command(async)]
pub fn skin_pack_set(state: App<'_>, instance_path: String, version: String, enabled: bool) -> Result<()> {
  packs::set_skin_pack(&instance(&state, &instance_path)?, enabled, packs::pack_style(&version))
}

#[tauri::command(async)]
pub fn pack_set_enabled(
  state: App<'_>,
  instance_path: String,
  kind: String,
  file_name: String,
  enabled: bool,
) -> Result<()> {
  ensure_closed(&state, &instance_path)?;
  let dir = instance(&state, &instance_path)?;
  match kind.as_str() {
    "resourcepack" => packs::set_resource_pack(&dir, &file_name, enabled, pack_style_of(&state, &instance_path)?),
    "shader" => packs::set_shader(&dir, enabled.then_some(file_name.as_str())),
    _ => Err("Este contenido no se activa desde aquí.".into()),
  }
}

#[tauri::command(async)]
pub fn options_read(state: App<'_>, instance_path: String) -> Result<BTreeMap<String, String>> {
  Ok(options::read(&instance(&state, &instance_path)?))
}

#[tauri::command(async)]
pub fn options_write(state: App<'_>, instance_path: String, changes: Vec<(String, String)>) -> Result<()> {
  ensure_closed(&state, &instance_path)?;
  options::write(&instance(&state, &instance_path)?, &changes)
}

/// Devuelve unas teclas a las de fábrica.
#[tauri::command(async)]
pub fn keys_reset(state: App<'_>, instance_path: String, keys: Vec<String>) -> Result<()> {
  ensure_closed(&state, &instance_path)?;
  if keys.iter().any(|k| !k.starts_with("key_")) {
    return Err("Eso no es una tecla.".into());
  }
  options::forget(&instance(&state, &instance_path)?, &keys)
}

#[tauri::command(async)]
pub fn options_copy(state: App<'_>, from_path: String, to_path: String, include: Vec<String>) -> Result<Vec<String>> {
  ensure_closed(&state, &to_path)?;
  options::copy_settings(&instance(&state, &from_path)?, &instance(&state, &to_path)?, &include)
}

#[tauri::command(async)]
pub fn trash_list(state: App<'_>) -> Vec<trash::TrashItem> {
  trash::list(&root(&state))
}

#[tauri::command(async)]
pub fn trash_restore(state: App<'_>, id: String) -> Result<String> {
  trash::restore(&root(&state), &id)
}

#[tauri::command(async)]
pub fn trash_purge(state: App<'_>, id: String) -> Result<()> {
  trash::purge(&root(&state), &id)
}

#[tauri::command(async)]
pub fn trash_purge_old(state: App<'_>, days: i64) -> u64 {
  trash::purge_older_than(&root(&state), days)
}

/// Manda a la papelera un archivo de la carpeta del launcher (p. ej. un mod).
#[tauri::command(async)]
pub fn trash_move(state: App<'_>, path: String, kind: String) -> Result<()> {
  trash::move_to_trash(&root(&state), &instance(&state, &path)?, &kind)
}

// ─── Servidores ──────────────────────────────────────────────────────────────

#[tauri::command(async)]
pub fn servers_read(state: App<'_>, instance_path: String) -> Result<Vec<servers::SavedServer>> {
  servers::read_saved(&instance(&state, &instance_path)?)
}

#[tauri::command(async)]
pub fn servers_write(state: App<'_>, instance_path: String, servers: Vec<servers::SavedServer>) -> Result<()> {
  ensure_closed(&state, &instance_path)?;
  servers::write_saved(&instance(&state, &instance_path)?, &servers)
}

#[tauri::command]
pub async fn server_status(address: String) -> Result<servers::ServerStatus> {
  Ok(servers::status(&address).await)
}

// ─── Capturas, registros, estadísticas y espacio ─────────────────────────────

#[tauri::command(async)]
pub fn screenshots_list(state: App<'_>) -> Result<Vec<screenshots::Screenshot>> {
  Ok(screenshots::list(&root(&state), &db::instances_list(&state.db)?))
}

#[tauri::command(async)]
pub fn screenshot_delete(state: App<'_>, instance_path: String, file_name: String) -> Result<()> {
  screenshots::delete(&root(&state), &instance(&state, &instance_path)?, &file_name)
}

#[tauri::command(async)]
pub fn screenshot_export(state: App<'_>, instance_path: String, file_name: String, dest: String) -> Result<()> {
  screenshots::export(&instance(&state, &instance_path)?, &file_name, Path::new(&dest))
}

#[tauri::command(async)]
pub fn log_files_list(state: App<'_>, instance_path: String) -> Result<Vec<crash::LogFile>> {
  Ok(crash::list(&instance(&state, &instance_path)?))
}

#[tauri::command(async)]
pub fn log_file_read(state: App<'_>, instance_path: String, kind: String, file_name: String) -> Result<String> {
  crash::read(&instance(&state, &instance_path)?, &kind, &file_name)
}

/// Guarda un texto en el archivo que ha elegido el jugador.
#[tauri::command(async)]
pub fn text_export(dest: String, content: String) -> Result<()> {
  std::fs::write(&dest, content).map_err(|e| format!("No se pudo guardar el archivo: {e}"))
}

#[tauri::command(async)]
pub fn crash_summarize(text: String) -> crash::CrashSummary {
  crash::summarize(&text)
}

#[tauri::command(async)]
pub fn play_stats(state: App<'_>, instance_id: Option<String>, days: i64) -> Result<stats::PlayStats> {
  stats::load(&state.db, instance_id.as_deref(), days)
}

#[tauri::command(async)]
pub fn storage_report(state: App<'_>) -> Result<storage::StorageReport> {
  Ok(storage::report(&root(&state), &db::instances_list(&state.db)?))
}

#[tauri::command(async)]
pub fn storage_clean(state: App<'_>, keys: Vec<String>) -> Result<u64> {
  if keys.iter().any(|k| k != "trash") && !crate::game::running_games().is_empty() {
    return Err("Cierra el juego antes de liberar espacio.".into());
  }
  storage::clean(&root(&state), &db::instances_list(&state.db)?, &keys)
}

// ─── Organización de la biblioteca ───────────────────────────────────────────

#[tauri::command(async)]
pub fn instance_meta_list(state: App<'_>) -> Result<Vec<InstanceMeta>> {
  db::instance_meta_list(&state.db)
}

#[tauri::command(async)]
pub fn instance_meta_save(state: App<'_>, meta: InstanceMeta) -> Result<()> {
  db::instance_meta_save(&state.db, &meta)
}

// ─── Modrinth ────────────────────────────────────────────────────────────────

#[tauri::command]
pub async fn modrinth_search(state: App<'_>, request: modrinth::SearchRequest) -> Result<modrinth::SearchPage> {
  modrinth::search(&state.http, &request).await
}

#[tauri::command]
pub async fn modrinth_project(state: App<'_>, id: String) -> Result<modrinth::Project> {
  modrinth::project(&state.http, &id).await
}

#[tauri::command]
pub async fn modrinth_versions(
  state: App<'_>,
  id: String,
  loader: Option<String>,
  game_version: Option<String>,
) -> Result<Vec<modrinth::Version>> {
  modrinth::versions(&state.http, &id, loader.as_deref(), game_version.as_deref()).await
}

#[tauri::command]
#[allow(clippy::too_many_arguments)]
pub async fn modrinth_install(
  app: AppHandle,
  state: App<'_>,
  instance_path: String,
  kind: String,
  version_id: String,
  loader: Option<String>,
  game_version: Option<String>,
  dependencies: bool,
) -> Result<modrinth::InstallReport> {
  if kind == "mod" {
    ensure_closed(&state, &instance_path)?;
  }
  let (root, dir) = (root(&state), instance(&state, &instance_path)?);
  let target = modrinth::Target {
    app: &app,
    http: &state.http,
    root: &root,
    instance: &dir,
    kind: &kind,
    loader: loader.as_deref(),
    game_version: game_version.as_deref(),
  };
  modrinth::install(&target, &version_id, dependencies).await
}

#[tauri::command]
pub async fn modrinth_identify(
  state: App<'_>,
  instance_path: String,
  kind: String,
) -> Result<BTreeMap<String, modrinth::ContentRecord>> {
  modrinth::identify(&state.http, &instance(&state, &instance_path)?, &kind).await
}

#[tauri::command(async)]
pub fn content_records(state: App<'_>, instance_path: String) -> Result<BTreeMap<String, modrinth::ContentRecord>> {
  Ok(modrinth::read_records(&instance(&state, &instance_path)?))
}

#[tauri::command]
pub async fn modrinth_updates(
  state: App<'_>,
  instance_path: String,
  kind: String,
  loader: String,
  game_version: String,
) -> Result<Vec<modrinth::UpdateInfo>> {
  modrinth::check_updates(&state.http, &instance(&state, &instance_path)?, &kind, &loader, &game_version).await
}

#[tauri::command(async)]
pub fn mrpack_inspect(path: String) -> Result<modrinth::PackSummary> {
  modrinth::inspect_pack(Path::new(&path))
}

/// Descarga un `.mrpack` de Modrinth a la carpeta temporal y devuelve su ruta.
#[tauri::command]
pub async fn mrpack_download(app: AppHandle, state: App<'_>, version_id: String) -> Result<String> {
  let version = modrinth::version(&state.http, &version_id).await?;
  let file = version
    .files
    .iter()
    .find(|f| f.filename.to_lowercase().ends_with(".mrpack"))
    .ok_or("Esa versión no incluye un archivo .mrpack.")?;
  if !file.url.starts_with("https://cdn.modrinth.com/") {
    return Err("El enlace del modpack no es de Modrinth.".into());
  }
  let name = worlds::folder_from_name(&file.filename);
  let dest = root(&state).join("shared/downloads").join(name);
  let sha1 = file.hashes.get("sha1").map(String::as_str);
  crate::download::download_to_path(&app, &state.http, "mrpack", &file.url, &dest, sha1, None).await?;
  Ok(dest.to_string_lossy().to_string())
}

#[tauri::command]
pub async fn mrpack_install(
  app: AppHandle,
  state: App<'_>,
  path: String,
  instance_path: String,
) -> Result<modrinth::PackSummary> {
  let dir = instance(&state, &instance_path)?;
  modrinth::install_pack(&app, &state.http, &dir, &instance_path, Path::new(&path)).await
}

#[tauri::command]
pub async fn mrpack_export(
  state: App<'_>,
  instance_path: String,
  request: modrinth::ExportRequest,
  dest: String,
) -> Result<modrinth::PackSummary> {
  let dir = instance(&state, &instance_path)?;
  modrinth::export_pack(&state.http, &dir, request, PathBuf::from(dest)).await
}

// ─── Java y revisión de mods ─────────────────────────────────────────────────

#[tauri::command(async)]
pub fn java_probe(path: String) -> Option<crate::java::JavaCandidate> {
  crate::java::probe(Path::new(&path))
}

#[tauri::command(async)]
pub fn mods_check(
  state: App<'_>,
  instance_path: String,
  loader: String,
  game_version: String,
) -> Result<Vec<crate::modmeta::ModProblem>> {
  let dir = instance(&state, &instance_path)?.join("mods");
  Ok(crate::modmeta::check(&dir, &loader, &game_version))
}

// ─── Otros launchers ─────────────────────────────────────────────────────────

#[tauri::command(async)]
pub fn foreign_detect() -> Vec<crate::foreign::ForeignInstance> {
  crate::foreign::detect()
}

#[tauri::command(async)]
pub fn foreign_inspect(path: String) -> Vec<crate::foreign::ForeignInstance> {
  crate::foreign::inspect(Path::new(&path))
}

#[tauri::command(async)]
pub fn foreign_import(
  state: App<'_>,
  instance: crate::foreign::ForeignInstance,
  min_ram_mb: i64,
  max_ram_mb: i64,
) -> Result<crate::foreign::ImportResult> {
  crate::foreign::import(&state.db, &root(&state), &instance, min_ram_mb, max_ram_mb)
}

type Flag = std::sync::Arc<std::sync::atomic::AtomicBool>;
static BATCHES: std::sync::Mutex<BTreeMap<String, Flag>> = std::sync::Mutex::new(BTreeMap::new());

/// Descarga un grupo de archivos a la vez y avisa del avance por `download://batch`.
#[tauri::command(rename_all = "camelCase")]
pub async fn download_batch(
  app: AppHandle,
  state: App<'_>,
  id: String,
  files: Vec<crate::download::BatchFile>,
  curseforge_api_key: Option<String>,
) -> Result<()> {
  use tauri::Emitter;
  let root = root(&state);
  let files = files
    .into_iter()
    .map(|f| crate::paths::safe_relative(&root, &f.path).map(|dest| (f, dest)))
    .collect::<Result<Vec<_>>>()?;
  let flag = Flag::default();
  BATCHES.lock().map_err(|e| e.to_string())?.insert(id.clone(), flag.clone());
  let report = |mut p: crate::download::BatchProgress| {
    p.id = id.clone();
    app.emit("download://batch", p).ok();
  };
  let result = crate::download::download_batch(&state.http, files, &flag, curseforge_api_key.as_deref(), &report).await;
  if let Ok(mut all) = BATCHES.lock() {
    all.remove(&id);
  }
  result
}

#[tauri::command]
pub fn download_cancel(id: String) {
  if let Some(flag) = BATCHES.lock().ok().and_then(|all| all.get(&id).cloned()) {
    flag.store(true, std::sync::atomic::Ordering::Relaxed);
  }
}

/// Lo que hace falta saber del equipo para aconsejar ajustes.
#[tauri::command]
pub fn machine() -> serde_json::Value {
  serde_json::json!({
    "memoryMb": crate::repair::total_memory_mb(),
    "cores": std::thread::available_parallelism().ok().map(|n| n.get()),
  })
}

/// Memoria total del equipo en MB, para no dejar elegir más de la que hay.
#[tauri::command]
pub fn system_memory() -> Option<u64> {
  crate::repair::total_memory_mb()
}

// ─── Laboratorio ─────────────────────────────────────────────────────────────

/// Lee el código de una versión para que las consultas siguientes sean rápidas.
#[tauri::command(async)]
pub fn code_open(state: App<'_>, version: String) -> Result<()> {
  crate::codelab::lab(&root(&state), &version).map(|_| ())
}

#[tauri::command(async)]
pub fn code_search(state: App<'_>, version: String, query: String) -> Result<Vec<crate::codelab::ClassHit>> {
  Ok(crate::codelab::lab(&root(&state), &version)?.search(&query, 60))
}

#[tauri::command(async)]
pub fn code_class(state: App<'_>, version: String, class: String) -> Result<crate::codelab::ClassView> {
  crate::codelab::lab(&root(&state), &version)?.class_view(&class)
}

#[tauri::command(async)]
pub fn code_method(
  state: App<'_>,
  version: String,
  class: String,
  method: String,
  signature: String,
) -> Result<crate::codelab::MethodView> {
  crate::codelab::lab(&root(&state), &version)?.method_view(&class, &method, &signature)
}

#[tauri::command(async)]
pub fn code_probe(
  state: App<'_>,
  version: String,
  targets: Vec<crate::codelab::Target>,
) -> Result<Vec<Option<crate::codelab::Found>>> {
  Ok(crate::codelab::lab(&root(&state), &version)?.probe(&targets))
}

/// Una lista completa: bloques, objetos, criaturas, atributos…
#[tauri::command(async)]
pub fn code_catalogue(state: App<'_>, version: String, section: String) -> Result<Vec<crate::codelab::catalogue::Dial>> {
  Ok(crate::codelab::lab(&root(&state), &version)?.catalogue(&section))
}

#[tauri::command(async)]
pub fn code_recipe(state: App<'_>, instance_path: String) -> Result<crate::codelab::Recipe> {
  crate::codelab::read_recipe(&instance(&state, &instance_path)?)
}

/// Guarda los cambios, después de comprobar que se pueden aplicar.
#[tauri::command(async)]
pub fn code_recipe_save(state: App<'_>, instance_path: String, recipe: crate::codelab::Recipe) -> Result<()> {
  if !recipe.edits.is_empty() {
    crate::codelab::lab(&root(&state), &recipe.version)?.patch(&recipe.edits)?;
  }
  crate::codelab::write_recipe(&instance(&state, &instance_path)?, &recipe)
}

#[tauri::command(async)]
pub fn code_prepare(
  state: App<'_>,
  instance_path: String,
  version: String,
  loader: String,
  jar: String,
) -> Result<Option<crate::codelab::Prepared>> {
  crate::codelab::prepare(&root(&state), &instance(&state, &instance_path)?, &version, &loader, Path::new(&jar))
}
