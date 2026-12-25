//! Servidores propios: crear, encender y cuidar un servidor de Minecraft en este equipo.

pub mod addons;
mod backup;
mod forge;
mod players;
mod process;
mod properties;
mod source;
mod tasks;

use crate::{launcher_root_path, modmeta, modrinth, paths, rules, resolve_under_launcher_root, trash, worlds, AppState};
use base64::{engine::general_purpose::STANDARD, Engine as _};
use serde::{Deserialize, Serialize};
use std::collections::{BTreeMap, HashSet};
use std::path::{Path, PathBuf};
use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::{Arc, Mutex};
use std::time::{Duration, Instant};
use tauri::{AppHandle, Emitter, Manager, State};

use process::stop_all;

type Result<T> = std::result::Result<T, String>;
type App<'a> = State<'a, AppState>;

const CONFIG: &str = "metta-server.json";
const DEFAULT_PORT: u16 = crate::servers::DEFAULT_PORT;

fn default_keep() -> u32 {
  5
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct HostConfig {
  pub id: String,
  pub name: String,
  pub kind: source::Kind,
  pub version: String,
  #[serde(default)]
  pub build: Option<String>,
  pub memory_mb: u32,
  pub created_at: String,
  #[serde(default)]
  pub restart_on_crash: bool,
  /// Horas entre copias automáticas; 0 = ninguna.
  #[serde(default)]
  pub backup_hours: u32,
  #[serde(default = "default_keep")]
  pub backup_keep: u32,
  #[serde(default)]
  pub tasks: Vec<tasks::Task>,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct HostInfo {
  #[serde(flatten)]
  pub config: HostConfig,
  pub path: String,
  pub eula: bool,
  pub port: u16,
  pub motd: String,
  pub online_mode: bool,
  pub has_world: bool,
  pub world_path: String,
  pub state: process::HostState,
}

#[derive(Debug, Clone, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct WorldRef {
  pub instance_path: String,
  pub folder: String,
}

#[derive(Debug, Clone, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct HostRequest {
  pub name: String,
  pub kind: source::Kind,
  pub version: String,
  pub memory_mb: u32,
  #[serde(default)]
  pub world: Option<WorldRef>,
  #[serde(default)]
  pub properties: BTreeMap<String, String>,
  /// Versión exacta del cargador de mods; sin ella, la más nueva.
  #[serde(default)]
  pub loader: Option<String>,
  /// Instancia de la que se copian los mods y sus ajustes.
  #[serde(default)]
  pub mods_from: Option<String>,
}

// ─── Carpeta y ficha ─────────────────────────────────────────────────────────

fn servers_dir(root: &Path) -> PathBuf {
  root.join("servers")
}

fn dir_of(root: &Path, id: &str) -> Result<PathBuf> {
  if id.is_empty() || !id.bytes().all(|b| b.is_ascii_alphanumeric()) {
    return Err("Servidor no válido.".into());
  }
  let dir = servers_dir(root).join(id);
  dir.join(CONFIG).is_file().then_some(dir).ok_or_else(|| "Ese servidor ya no existe.".into())
}

fn read_config(dir: &Path) -> Result<HostConfig> {
  let raw = std::fs::read(dir.join(CONFIG)).map_err(|e| e.to_string())?;
  let mut config: HostConfig = serde_json::from_slice(&raw).map_err(|e| format!("La ficha del servidor está dañada: {e}"))?;
  // Manda la carpeta: así una copia hecha a mano no se confunde con el original.
  config.id = dir.file_name().unwrap_or_default().to_string_lossy().to_string();
  Ok(config)
}

fn save_config(dir: &Path, config: &HostConfig) -> Result<()> {
  paths::write_atomic(&dir.join(CONFIG), &serde_json::to_vec_pretty(config).map_err(|e| e.to_string())?)
}

fn eula_accepted(dir: &Path) -> bool {
  std::fs::read_to_string(dir.join("eula.txt"))
    .unwrap_or_default()
    .lines()
    .any(|l| l.trim().replace(' ', "").eq_ignore_ascii_case("eula=true"))
}

fn info(dir: &Path) -> Result<HostInfo> {
  let config = read_config(dir)?;
  let props = properties::read(dir);
  Ok(HostInfo {
    world_path: dir.join(backup::level(dir)).to_string_lossy().replace('\\', "/"),
    path: dir.to_string_lossy().replace('\\', "/"),
    eula: eula_accepted(dir),
    port: port_of(&props),
    motd: props.get("motd").cloned().unwrap_or_default(),
    online_mode: props.get("online-mode").map_or(true, |v| v != "false"),
    has_world: dir.join(backup::level(dir)).join("level.dat").is_file(),
    state: process::state(&config.id),
    config,
  })
}

fn port_of(props: &BTreeMap<String, String>) -> u16 {
  props.get("server-port").and_then(|p| p.trim().parse().ok()).filter(|p| *p > 0).unwrap_or(DEFAULT_PORT)
}

fn list(root: &Path) -> Vec<HostInfo> {
  let mut out: Vec<HostInfo> = std::fs::read_dir(servers_dir(root))
    .into_iter()
    .flatten()
    .flatten()
    .filter_map(|e| info(&e.path()).ok())
    .collect();
  out.sort_by(|a, b| a.config.created_at.cmp(&b.config.created_at));
  out
}

fn free_port(used: &[u16]) -> u16 {
  (DEFAULT_PORT..=u16::MAX).find(|p| !used.contains(p)).unwrap_or(DEFAULT_PORT)
}

fn check_name(name: &str) -> Result<String> {
  let name = name.trim();
  if name.is_empty() || name.chars().count() > 60 || name.chars().any(char::is_control) {
    return Err("Ponle un nombre de hasta 60 letras.".into());
  }
  Ok(name.to_string())
}

fn check_memory(mb: u32) -> Result<u32> {
  if (512..=65_536).contains(&mb) {
    return Ok(mb);
  }
  Err("La memoria tiene que estar entre 512 MB y 64 GB.".into())
}

fn must_be_off(id: &str) -> Result<()> {
  if process::is_on(id) {
    return Err("Apaga el servidor antes de hacer este cambio.".into());
  }
  Ok(())
}

// ─── Mundo ───────────────────────────────────────────────────────────────────

/// Pone una copia del mundo de una instancia. El que había va a la papelera.
fn bring_world(root: &Path, server: &Path, instance: &Path, folder: &str) -> Result<()> {
  let source = instance.join("saves").join(worlds::safe_folder(folder)?);
  if !source.join("level.dat").is_file() {
    return Err("Ese mundo no existe o está dañado.".into());
  }
  let staging = server.join(format!(".mundo-{}", uuid::Uuid::new_v4().as_simple()));
  if let Err(e) = paths::copy_tree(&source, &staging) {
    let _ = std::fs::remove_dir_all(&staging);
    return Err(e);
  }
  let _ = std::fs::remove_file(staging.join("session.lock"));
  let result = remove_world(root, server)
    .and_then(|_| std::fs::rename(&staging, server.join(backup::level(server))).map_err(|e| e.to_string()));
  if result.is_err() {
    let _ = std::fs::remove_dir_all(&staging);
  }
  result
}

fn remove_world(root: &Path, server: &Path) -> Result<()> {
  let level = backup::level(server);
  for name in [level.clone(), format!("{level}_nether"), format!("{level}_the_end")] {
    let path = server.join(name);
    if path.is_dir() {
      trash::move_to_trash(root, &path, "world")?;
    }
  }
  Ok(())
}

/// Copia el mundo del servidor a una instancia para jugarlo a solas.
fn take_world(server: &Path, instance: &Path, name: &str) -> Result<String> {
  let level = backup::level(server);
  let source = server.join(&level);
  if !source.join("level.dat").is_file() {
    return Err("El servidor todavía no tiene mundo.".into());
  }
  let saves = instance.join("saves");
  std::fs::create_dir_all(&saves).map_err(|e| e.to_string())?;
  let folder = worlds::folder_from_name(name);
  let staging = worlds::free_path(&saves, &format!(".copiando-{folder}"));
  let result = (|| {
    paths::copy_tree(&source, &staging)?;
    // Paper guarda el Nether y el End aparte; el juego normal los busca dentro.
    for (suffix, dim) in [("nether", "DIM-1"), ("the_end", "DIM1")] {
      let from = server.join(format!("{level}_{suffix}")).join(dim);
      if from.is_dir() && !staging.join(dim).exists() {
        paths::copy_tree(&from, &staging.join(dim))?;
      }
    }
    let _ = std::fs::remove_file(staging.join("session.lock"));
    let dest = worlds::free_path(&saves, &folder);
    std::fs::rename(&staging, &dest).map_err(|e| e.to_string())?;
    Ok(dest.file_name().unwrap_or_default().to_string_lossy().to_string())
  })();
  if result.is_err() {
    let _ = std::fs::remove_dir_all(&staging);
  }
  result
}

// ─── Arranque ────────────────────────────────────────────────────────────────

/// Segundo número de `1.x`; `None` en las versiones con la numeración nueva.
fn minor(version: &str) -> Option<u32> {
  version.strip_prefix("1.")?.split(['.', '-']).next()?.parse().ok()
}

/// Log4Shell: con una línea de chat se podía controlar el equipo que tiene el servidor.
/// Mojang no arregló los `server.jar` antiguos, así que se tapa al arrancar.
pub const LOG4J_CONFIG: &str = r#"<?xml version="1.0" encoding="UTF-8"?>
<Configuration status="WARN">
  <Appenders>
    <Console name="SysOut" target="SYSTEM_OUT">
      <PatternLayout pattern="[%d{HH:mm:ss}] [%t/%level]: %msg%n"/>
    </Console>
    <RollingRandomAccessFile name="File" fileName="logs/latest.log" filePattern="logs/%d{yyyy-MM-dd}-%i.log.gz">
      <PatternLayout pattern="[%d{HH:mm:ss}] [%t/%level]: %msg%n"/>
      <Policies>
        <TimeBasedTriggeringPolicy/>
        <OnStartupTriggeringPolicy/>
      </Policies>
    </RollingRandomAccessFile>
  </Appenders>
  <Loggers>
    <Root level="info">
      <Filters>
        <MarkerFilter marker="NETWORK_PACKETS" onMatch="DENY" onMismatch="NEUTRAL"/>
        <RegexFilter regex="(?s).*\$\{[^}]*\}.*" onMatch="DENY" onMismatch="NEUTRAL"/>
      </Filters>
      <AppenderRef ref="SysOut"/>
      <AppenderRef ref="File"/>
    </Root>
  </Loggers>
</Configuration>
"#;
const LOG4J_FILE: &str = "metta-log4j2.xml";

/// `entry`: qué se ejecuta; cambia según el tipo de servidor.
fn java_args(config: &HostConfig, entry: Vec<String>) -> Vec<String> {
  let mut args = vec![
    format!("-Xms{}M", (config.memory_mb / 2).max(512)),
    format!("-Xmx{}M", config.memory_mb),
    "-XX:+UseG1GC".into(),
    "-XX:+ParallelRefProcEnabled".into(),
    "-XX:MaxGCPauseMillis=200".into(),
    "-Dfile.encoding=UTF-8".into(),
    "-Dstdout.encoding=UTF-8".into(),
    "-Dstderr.encoding=UTF-8".into(),
    "-Dterminal.jline=false".into(),
    "-Dterminal.ansi=false".into(),
  ];
  if let Some(n) = minor(&config.version).filter(|n| (7..=18).contains(n)) {
    args.push("-Dlog4j2.formatMsgNoLookups=true".into());
    if n <= 16 {
      args.push(format!("-Dlog4j.configurationFile={LOG4J_FILE}"));
    }
  }
  args.extend(entry);
  args.push("nogui".into());
  args
}

fn entry(dir: &Path, config: &HostConfig) -> Result<Vec<String>> {
  let found = if config.kind.is_forge() {
    forge::entry(dir, config.kind, config.build.as_deref().unwrap_or_default())
  } else {
    dir.join("server.jar").is_file().then(|| vec!["-jar".into(), "server.jar".into()])
  };
  let mut entry = found.ok_or("Falta el programa del servidor. Pulsa «Actualizar» en Ajustes para volver a descargarlo.")?;
  // Opciones de Java que el dueño haya escrito a mano, como hace el arranque oficial.
  // Java 8 no entiende los archivos de argumentos: solo cuando el propio Forge usa uno.
  if entry[0].starts_with('@') && dir.join("user_jvm_args.txt").is_file() {
    entry.insert(0, "@user_jvm_args.txt".into());
  }
  Ok(entry)
}

fn emitter(app: &AppHandle) -> process::Emit {
  #[derive(Clone, Serialize)]
  struct LineEvent<'a> {
    id: &'a str,
    line: &'a process::Line,
  }
  #[derive(Clone, Serialize)]
  struct StateEvent<'a> {
    id: &'a str,
    state: process::HostState,
  }
  let app = app.clone();
  Arc::new(move |event| {
    let _ = match event {
      process::Event::Line(id, line) => app.emit("host://line", LineEvent { id, line }),
      process::Event::State(id, state) => app.emit("host://state", StateEvent { id, state }),
    };
  })
}

/// Copias automáticas: solo si alguien ha jugado desde la última.
fn watch_backups(root: PathBuf, dir: PathBuf, id: String) {
  static WATCHED: Mutex<Option<HashSet<String>>> = Mutex::new(None);
  let watched = || WATCHED.lock().unwrap_or_else(|e| e.into_inner());
  if !watched().get_or_insert_with(HashSet::new).insert(id.clone()) {
    return;
  }
  std::thread::spawn(move || {
    let (mut last, mut last_on, mut played) = (Instant::now(), Instant::now(), false);
    // Un reinicio tras una caída lo deja apagado unos segundos.
    while last_on.elapsed() < Duration::from_secs(30) {
      std::thread::sleep(Duration::from_secs(5));
      let state = process::state(&id);
      if state.phase != process::Phase::Off {
        last_on = Instant::now();
      }
      played |= !state.players.is_empty();
      let Ok(config) = read_config(&dir) else {
        break;
      };
      let every = Duration::from_secs(u64::from(config.backup_hours) * 3600);
      if every.is_zero() || !played || last.elapsed() < every || state.phase != process::Phase::Running {
        continue;
      }
      last = Instant::now();
      if backup::create(&root, &id, &dir, true).is_ok() {
        played = !process::state(&id).players.is_empty();
        backup::prune(&root, &id, config.backup_keep as usize);
      }
    }
    watched().get_or_insert_with(HashSet::new).remove(&id);
  });
}

/// Descarga y comprueba el programa. Devuelve la versión instalada, para la ficha.
async fn install_program(app: &AppHandle, http: &reqwest::Client, root: &Path, dir: &Path, new: &Program<'_>) -> Result<Option<String>> {
  if new.kind.is_forge() {
    return install_forge(app, http, root, dir, new).await.map(Some);
  }
  let jar = source::resolve(http, new.kind, new.version, new.loader).await?;
  let fresh = dir.join("server.jar.new");
  let _ = std::fs::remove_file(&fresh);
  let result = crate::download::download_to_path(app, http, &format!("host-{}", new.id), &jar.url, &fresh, jar.sha1.as_deref(), None)
    .await
    .and_then(|_| source::verify(&fresh, &jar))
    .and_then(|_| std::fs::rename(&fresh, dir.join("server.jar")).map_err(|e| e.to_string()));
  if result.is_err() {
    let _ = std::fs::remove_file(&fresh);
  }
  result.map(|_| jar.build)
}

struct Program<'a> {
  id: &'a str,
  kind: source::Kind,
  version: &'a str,
  loader: Option<&'a str>,
  /// Solo hace falta para los que traen instalador.
  java: Option<&'a str>,
}

/// Se instala en una carpeta aparte: si falla, el servidor que había sigue funcionando.
async fn install_forge(app: &AppHandle, http: &reqwest::Client, root: &Path, dir: &Path, new: &Program<'_>) -> Result<String> {
  let java = crate::java::resolve_java_executable(root, new.java.unwrap_or_default())?;
  let (build, url) = forge::find(http, new.kind, new.version, new.loader).await?;
  let staging = dir.join(".instalando");
  let _ = std::fs::remove_dir_all(&staging);
  std::fs::create_dir_all(&staging).map_err(|e| e.to_string())?;
  let result = async {
    let installer = staging.join("installer.jar");
    crate::download::download_to_path(app, http, &format!("host-{}", new.id), &url, &installer, None, None).await?;
    let plain = source::Jar { url, sha1: None, sha256: None, build: None };
    source::verify(&installer, &plain)?;
    let (app, id, into, server) = (app.clone(), new.id.to_string(), staging.clone(), dir.to_path_buf());
    let (kind, wanted) = (new.kind, build.clone());
    tokio::task::spawn_blocking(move || {
      let step = |text: String| {
        let _ = app.emit("host://install", serde_json::json!({ "id": id, "text": text }));
      };
      step("Preparando el instalador…".into());
      forge::install(&java, &installer, &into, &step)?;
      forge::entry(&into, kind, &wanted).ok_or("El instalador terminó, pero no dejó un servidor que se pueda encender.")?;
      forge::adopt(&into, &server)
    })
    .await
    .map_err(|e| e.to_string())?
  }
  .await;
  let _ = std::fs::remove_dir_all(&staging);
  result.map(|_| build)
}

// ─── Comandos ────────────────────────────────────────────────────────────────

fn root(state: &AppState) -> PathBuf {
  launcher_root_path(&state.db)
}

#[tauri::command(async)]
pub fn host_list(state: App<'_>) -> Vec<HostInfo> {
  list(&root(&state))
}

#[tauri::command]
pub async fn host_create(app: AppHandle, state: App<'_>, id: String, request: HostRequest, java: Option<String>) -> Result<HostInfo> {
  let root = root(&state);
  let name = check_name(&request.name)?;
  if id.len() < 8 || !id.bytes().all(|b| b.is_ascii_alphanumeric()) {
    return Err("Servidor no válido.".into());
  }
  let dir = servers_dir(&root).join(&id);
  if dir.exists() {
    return Err("Ya existe un servidor con ese identificador.".into());
  }
  let mut config = HostConfig {
    id: id.clone(),
    name: name.clone(),
    kind: request.kind,
    version: request.version.trim().to_string(),
    build: None,
    memory_mb: check_memory(request.memory_mb)?,
    created_at: chrono::Utc::now().to_rfc3339(),
    restart_on_crash: true,
    backup_hours: 6,
    backup_keep: default_keep(),
    tasks: Vec::new(),
  };
  let used: Vec<u16> = list(&root).iter().map(|h| h.port).collect();
  std::fs::create_dir_all(&dir).map_err(|e| e.to_string())?;
  let result = async {
    let program = Program { id: &id, kind: config.kind, version: &config.version, loader: request.loader.as_deref(), java: java.as_deref() };
    config.build = install_program(&app, &state.http, &root, &dir, &program).await?;
    if let Some(from) = &request.mods_from {
      let instance = resolve_under_launcher_root(&state.db, from)?;
      let extra = bring_mods(&state.http, &instance, &dir, true).await?;
      let _ = app.emit("host://mods", serde_json::json!({ "id": id, "result": extra }));
    }
    let mut props = request.properties.clone();
    props.entry("motd".into()).or_insert(name);
    props.entry("server-port".into()).or_insert_with(|| free_port(&used).to_string());
    properties::write(&dir, &props)?;
    if let Some(w) = &request.world {
      let instance = resolve_under_launcher_root(&state.db, &w.instance_path)?;
      bring_world(&root, &dir, &instance, &w.folder)?;
    }
    // La ficha va la última: sin ella la carpeta a medias no cuenta como servidor.
    save_config(&dir, &config)?;
    info(&dir)
  }
  .await;
  if result.is_err() {
    let _ = std::fs::remove_dir_all(&dir);
  }
  result
}

#[tauri::command(async)]
pub fn host_configure(state: App<'_>, id: String, config: HostConfig) -> Result<HostInfo> {
  let dir = dir_of(&root(&state), &id)?;
  let mut next = read_config(&dir)?;
  next.name = check_name(&config.name)?;
  next.memory_mb = check_memory(config.memory_mb)?;
  next.restart_on_crash = config.restart_on_crash;
  next.backup_hours = config.backup_hours.min(168);
  next.backup_keep = config.backup_keep.clamp(1, 100);
  save_config(&dir, &next)?;
  info(&dir)
}

/// Cambia de versión. Antes guarda una copia: los mundos no se pueden pasar a una anterior.
#[tauri::command]
pub async fn host_update(app: AppHandle, state: App<'_>, id: String, version: String, java: Option<String>) -> Result<HostInfo> {
  let root = root(&state);
  let dir = dir_of(&root, &id)?;
  must_be_off(&id)?;
  let mut config = read_config(&dir)?;
  if dir.join(backup::level(&dir)).is_dir() {
    let (r, d, i) = (root.clone(), dir.clone(), id.clone());
    tokio::task::spawn_blocking(move || backup::create(&r, &i, &d, false)).await.map_err(|e| e.to_string())??;
  }
  let program = Program { id: &id, kind: config.kind, version: &version, loader: None, java: java.as_deref() };
  config.build = install_program(&app, &state.http, &root, &dir, &program).await?;
  config.version = version;
  save_config(&dir, &config)?;
  info(&dir)
}

#[tauri::command(async)]
pub fn host_delete(state: App<'_>, id: String) -> Result<()> {
  let root = root(&state);
  let dir = dir_of(&root, &id)?;
  must_be_off(&id)?;
  trash::move_to_trash(&root, &dir, "server")?;
  process::forget(&id);
  Ok(())
}

/// Solo se llama cuando la persona marca la casilla: nadie acepta por ella.
#[tauri::command(async)]
pub fn host_accept_eula(state: App<'_>, id: String) -> Result<()> {
  let dir = dir_of(&root(&state), &id)?;
  let text = format!("#Aceptado en Metta Launcher: https://aka.ms/MinecraftEULA\n#{}\neula=true\n", chrono::Local::now().to_rfc2822());
  paths::write_atomic(&dir.join("eula.txt"), text.as_bytes())
}

/// El launcher se está cerrando: ya no se enciende nada.
static CLOSING: AtomicBool = AtomicBool::new(false);

fn launch(root: &Path, dir: &Path, id: &str, java: &str, emit: process::Emit, again: bool) -> Result<()> {
  if CLOSING.load(Ordering::SeqCst) {
    return Err("El launcher se está cerrando.".into());
  }
  let config = read_config(dir)?;
  if !eula_accepted(dir) {
    return Err("Falta aceptar las condiciones de Minecraft (EULA).".into());
  }
  let entry = entry(dir, &config)?;
  let port = port_of(&properties::read(dir));
  if let Some(other) = list(root).into_iter().find(|h| h.config.id != id && h.port == port && h.state.phase != process::Phase::Off) {
    return Err(format!("«{}» ya usa el puerto {port}. Apágalo o cambia el puerto en Ajustes.", other.config.name));
  }
  let args = java_args(&config, entry);
  if args.iter().any(|a| a.ends_with(LOG4J_FILE)) {
    paths::write_atomic(&dir.join(LOG4J_FILE), LOG4J_CONFIG.as_bytes())?;
  }
  let java = crate::java::resolve_java_executable(root, java)?.to_string_lossy().to_string();
  let spec = process::Spec { java, args, dir: dir.to_path_buf(), restart: config.restart_on_crash };
  if again { process::start_again(id, spec, emit) } else { process::start(id, spec, emit) }
}

#[tauri::command(async)]
pub fn host_start(app: AppHandle, state: App<'_>, id: String, java: String) -> Result<()> {
  let root = root(&state);
  let dir = dir_of(&root, &id)?;
  launch(&root, &dir, &id, &java, emitter(&app), false)?;
  watch_tasks(root.clone(), dir.clone(), id.clone(), java, emitter(&app));
  watch_backups(root, dir, id);
  Ok(())
}

/// Tareas automáticas mientras esté encendido, y durante sus reinicios.
fn watch_tasks(root: PathBuf, dir: PathBuf, id: String, java: String, emit: process::Emit) {
  /// El Java de cada servidor vigilado: si se cambia, vale para el próximo reinicio.
  static WATCHED: Mutex<BTreeMap<String, String>> = Mutex::new(BTreeMap::new());
  let watched = || WATCHED.lock().unwrap_or_else(|e| e.into_inner());
  if watched().insert(id.clone(), java).is_some() {
    return;
  }
  std::thread::spawn(move || {
    let (r, d, i, e) = (root.clone(), dir.clone(), id.clone(), emit.clone());
    let launch = move || {
      let java = watched().get(&i).cloned().unwrap_or_default();
      launch(&r, &d, &i, &java, e.clone(), true)
    };
    tasks::Runner { root, dir, id: id.clone(), emit, launch: Box::new(launch) }.watch();
    watched().remove(&id);
  });
}

#[tauri::command(async)]
pub fn host_tasks_save(state: App<'_>, id: String, tasks: Vec<tasks::Task>) -> Result<HostInfo> {
  let dir = dir_of(&root(&state), &id)?;
  tasks::check(&tasks)?;
  let mut config = read_config(&dir)?;
  config.tasks = tasks;
  save_config(&dir, &config)?;
  info(&dir)
}

#[tauri::command(async)]
pub fn host_task_run(state: App<'_>, id: String, task: String) -> Result<()> {
  dir_of(&root(&state), &id)?;
  if process::state(&id).phase != process::Phase::Running {
    return Err("Enciende el servidor primero.".into());
  }
  tasks::run_now(&id, &task);
  Ok(())
}

/// Dibujo que se ve en la lista de servidores, como `data:`.
#[tauri::command(async)]
pub fn host_icon(state: App<'_>, id: String) -> Result<Option<String>> {
  let dir = dir_of(&root(&state), &id)?;
  Ok(tasks::read_png(&dir).map(|b| format!("data:image/png;base64,{}", STANDARD.encode(b))))
}

#[tauri::command(async)]
pub fn host_icon_set(state: App<'_>, id: String, png: Option<String>) -> Result<()> {
  let path = dir_of(&root(&state), &id)?.join("server-icon.png");
  let Some(png) = png else {
    return if path.is_file() { std::fs::remove_file(path).map_err(|e| e.to_string()) } else { Ok(()) };
  };
  let raw = STANDARD.decode(png.rsplit(',').next().unwrap_or("")).map_err(|_| "Esa imagen no se puede leer.")?;
  if !tasks::good_icon(&raw) {
    return Err("El icono tiene que ser un PNG de 64 × 64.".into());
  }
  paths::write_atomic(&path, &raw)
}

#[tauri::command(async)]
pub fn host_stop(app: AppHandle, id: String, force: bool) -> Result<()> {
  if force {
    process::kill(&id)
  } else {
    process::stop(&id, &emitter(&app))
  }
}

#[tauri::command(async)]
pub fn host_send(state: App<'_>, id: String, command: String) -> Result<()> {
  dir_of(&root(&state), &id)?;
  process::send(&id, &command)
}

#[tauri::command(async)]
pub fn host_console(id: String) -> Vec<process::Line> {
  process::lines(&id)
}

#[tauri::command(async)]
pub fn host_active() -> Vec<String> {
  process::active()
}

#[tauri::command(async)]
pub fn host_properties(state: App<'_>, id: String) -> Result<BTreeMap<String, String>> {
  Ok(properties::read(&dir_of(&root(&state), &id)?))
}

#[tauri::command(async)]
pub fn host_properties_save(state: App<'_>, id: String, changes: BTreeMap<String, String>) -> Result<()> {
  if let Some(port) = changes.get("server-port") {
    port.parse::<u16>().ok().filter(|p| *p >= 1024).ok_or("El puerto tiene que estar entre 1024 y 65535.")?;
  }
  if let Some(level) = changes.get("level-name") {
    worlds::safe_folder(level)?;
  }
  properties::write(&dir_of(&root(&state), &id)?, &changes)
}

#[tauri::command(async)]
pub fn host_players(state: App<'_>, id: String) -> Result<Vec<players::Player>> {
  Ok(players::list(&dir_of(&root(&state), &id)?))
}

#[tauri::command]
pub async fn host_player_set(
  state: App<'_>,
  id: String,
  list: players::List,
  name: String,
  add: bool,
  reason: Option<String>,
) -> Result<()> {
  let dir = dir_of(&root(&state), &id)?;
  players::set(&state.http, &id, &dir, list, &name, add, reason.as_deref().unwrap_or("")).await
}

#[tauri::command(async)]
pub fn host_backups(state: App<'_>, id: String) -> Result<Vec<backup::HostBackup>> {
  let root = root(&state);
  dir_of(&root, &id)?;
  Ok(backup::list(&root, &id))
}

#[tauri::command(async)]
pub fn host_backup_create(state: App<'_>, id: String) -> Result<backup::HostBackup> {
  let root = root(&state);
  backup::create(&root, &id, &dir_of(&root, &id)?, false)
}

#[tauri::command(async)]
pub fn host_backup_restore(state: App<'_>, id: String, file_name: String) -> Result<()> {
  let root = root(&state);
  backup::restore(&root, &id, &dir_of(&root, &id)?, &file_name)
}

#[tauri::command(async)]
pub fn host_backup_delete(state: App<'_>, id: String, file_name: String) -> Result<()> {
  let root = root(&state);
  dir_of(&root, &id)?;
  backup::delete(&root, &id, &file_name)
}

#[tauri::command(async)]
pub fn host_world_bring(state: App<'_>, id: String, world: WorldRef) -> Result<()> {
  let root = root(&state);
  let dir = dir_of(&root, &id)?;
  must_be_off(&id)?;
  let instance = resolve_under_launcher_root(&state.db, &world.instance_path)?;
  bring_world(&root, &dir, &instance, &world.folder)
}

#[tauri::command(async)]
pub fn host_world_take(state: App<'_>, id: String, instance_path: String) -> Result<String> {
  let dir = dir_of(&root(&state), &id)?;
  must_be_off(&id)?;
  take_world(&dir, &resolve_under_launcher_root(&state.db, &instance_path)?, &read_config(&dir)?.name)
}

/// Empieza de cero con otra semilla. El mundo anterior queda en la papelera.
#[tauri::command(async)]
pub fn host_world_reset(state: App<'_>, id: String, seed: String) -> Result<()> {
  let root = root(&state);
  let dir = dir_of(&root, &id)?;
  must_be_off(&id)?;
  remove_world(&root, &dir)?;
  properties::write(&dir, &BTreeMap::from([("level-seed".into(), seed.trim().to_string())]))
}

#[tauri::command(async)]
pub fn host_rules(state: App<'_>, id: String) -> Result<rules::WorldRules> {
  let dir = dir_of(&root(&state), &id)?;
  rules::read(&dir.join(backup::level(&dir)))
}

/// Encendido, las reglas se cambian con la orden del juego; apagado, en el archivo.
#[tauri::command(async)]
pub fn host_rules_save(state: App<'_>, id: String, changes: BTreeMap<String, String>) -> Result<()> {
  let dir = dir_of(&root(&state), &id)?;
  if !process::is_on(&id) {
    let changes = rules::RuleChanges { rules: changes, ..Default::default() };
    return rules::write(&dir.join(backup::level(&dir)), &changes);
  }
  for (key, value) in &changes {
    if [key, value].iter().any(|t| t.is_empty() || t.contains(char::is_whitespace)) {
      return Err(format!("Regla no válida: {key}"));
    }
  }
  changes.iter().try_for_each(|(key, value)| process::send(&id, &format!("gamerule {key} {value}")))
}

#[derive(Debug, Serialize, Default, PartialEq)]
pub struct ModsCopied {
  pub copied: Vec<String>,
  /// Mods que solo sirven en el juego, no en el servidor.
  pub skipped: Vec<String>,
  /// No se pudo preguntar a Modrinth: puede haberse colado alguno que no sirve.
  pub unsure: bool,
}

struct ModFile {
  path: PathBuf,
  label: String,
  sha1: String,
  client: bool,
}

fn mods_in(folder: &Path) -> Result<Vec<ModFile>> {
  let mut files: Vec<PathBuf> = std::fs::read_dir(folder)
    .into_iter()
    .flatten()
    .flatten()
    .map(|e| e.path())
    .filter(|p| p.is_file() && p.extension().is_some_and(|x| x.eq_ignore_ascii_case("jar")))
    .collect();
  files.sort();
  files
    .into_iter()
    .map(|path| {
      let meta = modmeta::parse(&path);
      let label = meta.name.unwrap_or_else(|| path.file_name().unwrap_or_default().to_string_lossy().to_string());
      Ok(ModFile { sha1: crate::download::sha1_file_hex(&path)?, client: meta.side.as_deref() == Some("client"), label, path })
    })
    .collect()
}

fn copy_mods(files: Vec<ModFile>, only_client: &HashSet<String>, to: &Path) -> Result<ModsCopied> {
  let mut out = ModsCopied::default();
  std::fs::create_dir_all(to).map_err(|e| e.to_string())?;
  for m in files {
    if m.client || only_client.contains(&m.sha1) {
      out.skipped.push(m.label);
      continue;
    }
    std::fs::copy(&m.path, to.join(m.path.file_name().unwrap_or_default())).map_err(|e| format!("{}: {e}", m.label))?;
    out.copied.push(m.label);
  }
  Ok(out)
}

/// Carpetas que usan los mods y que tienen que coincidir entre el juego y el servidor.
const MOD_FOLDERS: [&str; 4] = ["config", "defaultconfigs", "kubejs", "scripts"];

/// Copia los mods que sirven en un servidor y, si se pide, también sus ajustes.
async fn bring_mods(http: &reqwest::Client, instance: &Path, server: &Path, settings: bool) -> Result<ModsCopied> {
  let folder = instance.join("mods");
  let files = tokio::task::spawn_blocking(move || mods_in(&folder)).await.map_err(|e| e.to_string())??;
  // Los de Forge casi nunca dicen en su ficha que son solo del juego; Modrinth sí lo sabe.
  let hashes: Vec<String> = files.iter().filter(|m| !m.client).map(|m| m.sha1.clone()).collect();
  let known = modrinth::client_only(http, &hashes).await;
  let (instance, server) = (instance.to_path_buf(), server.to_path_buf());
  tokio::task::spawn_blocking(move || {
    let unsure = known.is_err();
    let out = copy_mods(files, &known.unwrap_or_default(), &server.join("mods"))?;
    if settings {
      for name in MOD_FOLDERS {
        let (from, to) = (instance.join(name), server.join(name));
        if from.is_dir() && !to.exists() {
          paths::copy_tree(&from, &to)?;
        }
      }
    }
    Ok(ModsCopied { unsure, ..out })
  })
  .await
  .map_err(|e| e.to_string())?
}

#[tauri::command]
pub async fn host_mods_copy(state: App<'_>, id: String, instance_path: String) -> Result<ModsCopied> {
  let dir = dir_of(&root(&state), &id)?;
  must_be_off(&id)?;
  if !matches!(read_config(&dir)?.kind, source::Kind::Fabric | source::Kind::Forge | source::Kind::NeoForge) {
    return Err("Solo los servidores de Fabric, Forge o NeoForge usan mods.".into());
  }
  let instance = resolve_under_launcher_root(&state.db, &instance_path)?;
  bring_mods(&state.http, &instance, &dir, false).await
}

/// Dirección de este equipo en la red de casa. Abrir el socket no envía nada.
#[tauri::command(async)]
pub fn host_local_address() -> Option<String> {
  let socket = std::net::UdpSocket::bind("0.0.0.0:0").ok()?;
  socket.connect("192.0.2.1:9").ok()?;
  let ip = socket.local_addr().ok()?.ip();
  (!ip.is_loopback() && !ip.is_unspecified()).then(|| ip.to_string())
}

/// Algún servidor encendido tiene ese mundo abierto.
pub fn uses(root: &Path, world: &Path) -> bool {
  process::active().iter().filter_map(|id| dir_of(root, id).ok()).any(|dir| world.starts_with(dir))
}

/// `true` si se puede cerrar la ventana. Con un servidor encendido se pregunta primero;
/// si se insiste enseguida se cierra igual, por si la interfaz no respondiera.
pub fn may_close(app: &AppHandle) -> bool {
  static ASKED: Mutex<Option<Instant>> = Mutex::new(None);
  if process::active().is_empty() {
    return true;
  }
  let mut asked = ASKED.lock().unwrap_or_else(|e| e.into_inner());
  let insisted = asked.is_some_and(|t| t.elapsed() < Duration::from_secs(4));
  *asked = Some(Instant::now());
  insisted || app.emit("host://closing", ()).is_err()
}

/// Guarda los mundos, apaga los servidores y cierra el launcher.
#[tauri::command(async)]
pub fn host_quit(app: AppHandle) {
  CLOSING.store(true, Ordering::SeqCst);
  stop_all();
  app.exit(0);
}

/// Última red: al salir por cualquier vía no puede quedar un servidor sin dueño.
pub fn on_exit(app: &AppHandle) {
  CLOSING.store(true, Ordering::SeqCst);
  for w in app.webview_windows().values() {
    let _ = w.hide();
  }
  stop_all();
}

#[cfg(test)]
mod tests {
  use super::*;

  fn config(version: &str) -> HostConfig {
    serde_json::from_value(serde_json::json!({
      "id": "x", "name": "n", "kind": "vanilla", "version": version, "memoryMb": 2048, "createdAt": ""
    }))
    .unwrap()
  }

  fn setup() -> (PathBuf, PathBuf, PathBuf) {
    let root = std::env::temp_dir().join(format!("metta-host-{}", uuid::Uuid::new_v4()));
    let (server, instance) = (root.join("servers/abc12345"), root.join("instances/i"));
    for (file, text) in [("saves/Casa/level.dat", "casa"), ("saves/Casa/session.lock", ""), ("saves/Casa/region/r", "r")] {
      let p = instance.join(file);
      std::fs::create_dir_all(p.parent().unwrap()).unwrap();
      std::fs::write(p, text).unwrap();
    }
    std::fs::create_dir_all(&server).unwrap();
    save_config(&server, &config("1.21.11")).unwrap();
    (root, server, instance)
  }

  #[test]
  fn worlds_go_in_and_out() {
    let (root, server, instance) = setup();
    bring_world(&root, &server, &instance, "Casa").unwrap();
    assert!(server.join("world/level.dat").is_file() && !server.join("world/session.lock").exists());
    assert!(trash::list(&root).is_empty());
    bring_world(&root, &server, &instance, "Casa").unwrap();
    assert_eq!(trash::list(&root).len(), 1, "el mundo reemplazado se conserva");
    assert!(bring_world(&root, &server, &instance, "../../servers").is_err());

    std::fs::create_dir_all(server.join("world_nether/DIM-1/region")).unwrap();
    let folder = take_world(&server, &instance, "Mi servidor").unwrap();
    assert!(instance.join("saves").join(&folder).join("DIM-1/region").is_dir());
    assert_eq!(std::fs::read_to_string(instance.join("saves/Casa/level.dat")).unwrap(), "casa");
    std::fs::remove_dir_all(root).unwrap();
  }

  #[test]
  fn info_reads_the_folder() {
    let (root, server, _) = setup();
    properties::write(&server, &BTreeMap::from([("server-port".into(), "25570".into()), ("online-mode".into(), "false".into())])).unwrap();
    std::fs::write(server.join("eula.txt"), "#x\neula = TRUE\n").unwrap();
    let all = list(&root);
    assert_eq!((all.len(), all[0].port, all[0].online_mode, all[0].eula), (1, 25570, false, true));
    assert_eq!(all[0].config.id, "abc12345", "manda la carpeta");
    assert_eq!(all[0].config.backup_keep, 5);
    assert!(dir_of(&root, "../abc12345").is_err() && dir_of(&root, "nada").is_err());
    assert_eq!(free_port(&[25565, 25566]), 25567);
    std::fs::remove_dir_all(root).unwrap();
  }

  #[test]
  fn old_versions_get_the_log4shell_protection() {
    let jar = || vec!["-jar".to_string(), "server.jar".into()];
    let has = |v: &str, text: &str| java_args(&config(v), jar()).iter().any(|a| a.contains(text));
    for v in ["1.7.10", "1.12.2", "1.16.5"] {
      assert!(has(v, LOG4J_FILE) && has(v, "NoLookups=true"), "{v}");
    }
    assert!(has("1.18.1", "NoLookups=true") && !has("1.18.1", LOG4J_FILE));
    for v in ["1.21.11", "26.4.1", "24w14a"] {
      assert!(!has(v, "log4j"), "{v}");
    }
    assert!(java_args(&config("1.21.11"), jar()).ends_with(&["-jar".into(), "server.jar".into(), "nogui".into()]));
  }

  #[test]
  fn each_kind_starts_with_its_own_program() {
    let (root, server, _) = setup();
    let mut c = config("1.20.1");
    assert!(entry(&server, &c).is_err(), "sin programa no se enciende");
    std::fs::write(server.join("server.jar"), "").unwrap();
    std::fs::write(server.join("user_jvm_args.txt"), "").unwrap();
    assert_eq!(entry(&server, &c).unwrap(), ["-jar", "server.jar"]);
    c.kind = serde_json::from_str("\"neoforge\"").unwrap();
    assert!(entry(&server, &c).is_err());
    c.kind = source::Kind::Forge;
    c.build = Some("1.20.1-47".into());
    std::fs::write(server.join("forge-1.20.1-47.jar"), "").unwrap();
    assert_eq!(entry(&server, &c).unwrap(), ["-jar", "forge-1.20.1-47.jar"]);
    let args = server.join("libraries/net/minecraftforge/forge/1.20.1-47");
    std::fs::create_dir_all(&args).unwrap();
    for f in ["unix_args.txt", "win_args.txt"] {
      std::fs::write(args.join(f), "").unwrap();
    }
    assert_eq!(entry(&server, &c).unwrap()[0], "@user_jvm_args.txt");
    std::fs::remove_dir_all(root).unwrap();
  }

  #[test]
  fn client_only_mods_stay_home() {
    let (root, server, instance) = setup();
    let mods = instance.join("mods");
    std::fs::create_dir_all(&mods).unwrap();
    for (file, env) in [("a.jar", "client"), ("b.jar", "*"), ("c.jar.disabled", "*"), ("d.jar", "*")] {
      let mut z = zip::ZipWriter::new(std::fs::File::create(mods.join(file)).unwrap());
      z.start_file("fabric.mod.json", zip::write::SimpleFileOptions::default()).unwrap();
      let json = format!(r#"{{"schemaVersion":1,"id":"x","version":"1","name":"{file}","environment":"{env}"}}"#);
      std::io::Write::write_all(&mut z, json.as_bytes()).unwrap();
      z.finish().unwrap();
    }
    // De «d.jar» solo Modrinth sabe que no sirve en un servidor.
    let files = mods_in(&mods).unwrap();
    let known = HashSet::from([files[2].sha1.clone()]);
    let out = copy_mods(files, &known, &server.join("mods")).unwrap();
    assert_eq!(out, ModsCopied { copied: vec!["b.jar".into()], skipped: vec!["a.jar".into(), "d.jar".into()], unsure: false });
    std::fs::remove_dir_all(root).unwrap();
  }
}
