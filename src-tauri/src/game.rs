use crate::proc_util::NoConsole;
use crate::db::Db;
use crate::java;
use crate::paths;
use serde::Serialize;
use std::io::{BufRead, BufReader, Write};
use std::path::{Path, PathBuf};
use std::process::{Command, Stdio};
use std::sync::{Arc, Mutex, OnceLock};
use std::time::{Duration, Instant};
use tauri::AppHandle;
use tauri::Emitter;

/// Partida en marcha. Cada instancia puede tener una como mucho.
#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct RunningGame {
  pub instance_id: String,
  pub pid: u32,
  pub started_at: String,
  /// El usuario pidió cerrarla: el código de salida no es un fallo del juego.
  #[serde(skip)]
  pub stopping: bool,
}

fn games() -> &'static Mutex<Vec<RunningGame>> {
  static CELL: OnceLock<Mutex<Vec<RunningGame>>> = OnceLock::new();
  CELL.get_or_init(|| Mutex::new(Vec::new()))
}

fn lock_games() -> std::sync::MutexGuard<'static, Vec<RunningGame>> {
  games().lock().unwrap_or_else(|e| e.into_inner())
}

/// Tiempo que se espera a que Minecraft guarde el mundo antes de forzar el cierre.
const GRACEFUL_STOP: Duration = Duration::from_secs(20);

#[derive(Serialize, Clone)]
#[serde(rename_all = "camelCase")]
pub struct GameLogPayload {
  pub instance_id: String,
  pub stream: String,
  pub line: String,
  pub timestamp: String,
}

#[derive(Serialize, Clone)]
#[serde(rename_all = "camelCase")]
pub struct GameExitPayload {
  pub instance_id: String,
  pub code: Option<i32>,
  pub success: bool,
  /// `true` si la partida la cerró el usuario desde el launcher.
  pub stopped_by_user: bool,
  /// Últimas líneas de stdout y stderr para diagnosticar cierres (Minecraft escribe casi todo en stdout).
  pub log_tail: Vec<String>,
  #[serde(default)]
  pub stderr_tail: Vec<String>,
}

/// Pide al proceso que se cierre (Minecraft guarda el mundo) o lo fuerza.
pub(crate) fn signal_pid(pid: u32, force: bool) {
  if pid == 0 {
    return;
  }
  #[cfg(windows)]
  {
    let id = pid.to_string();
    let mut args = vec!["/PID", id.as_str(), "/T"];
    if force {
      args.push("/F");
    }
    let _ = Command::new("taskkill")
      .no_console()
      .args(args)
      .stdout(Stdio::null())
      .stderr(Stdio::null())
      .status();
  }
  #[cfg(unix)]
  {
    let _ = Command::new("kill")
      .args([if force { "-KILL" } else { "-TERM" }, &pid.to_string()])
      .stdout(Stdio::null())
      .stderr(Stdio::null())
      .status();
  }
}

fn is_tracked(pid: u32) -> bool {
  lock_games().iter().any(|g| g.pid == pid)
}

/// Cierra la partida de `instance_id`, o todas si es `None`. Espera a que terminen.
pub fn stop_game_process(instance_id: Option<&str>) -> Result<(), String> {
  let pids: Vec<u32> = {
    let mut games = lock_games();
    games
      .iter_mut()
      .filter(|g| instance_id.map_or(true, |id| g.instance_id == id))
      .map(|g| {
        g.stopping = true;
        g.pid
      })
      .collect()
  };
  if pids.is_empty() {
    return Ok(());
  }
  for pid in &pids {
    signal_pid(*pid, false);
  }
  let started = Instant::now();
  while started.elapsed() < GRACEFUL_STOP {
    if !pids.iter().any(|p| is_tracked(*p)) {
      return Ok(());
    }
    std::thread::sleep(Duration::from_millis(150));
  }
  for pid in pids.iter().filter(|p| is_tracked(**p)) {
    signal_pid(*pid, true);
  }
  let forced = Instant::now();
  while forced.elapsed() < Duration::from_secs(5) {
    if !pids.iter().any(|p| is_tracked(*p)) {
      return Ok(());
    }
    std::thread::sleep(Duration::from_millis(100));
  }
  Err("Minecraft no respondió al cierre. Ciérralo desde el administrador de tareas.".into())
}

/// PID de la última partida abierta (la grabadora sigue esa ventana).
pub fn running_pid() -> Option<u32> {
  lock_games().last().map(|g| g.pid)
}

pub fn running_games() -> Vec<RunningGame> {
  lock_games().clone()
}

fn push_log_tail(tail: &Arc<Mutex<Vec<String>>>, line: String) {
  if let Ok(mut buf) = tail.lock() {
    buf.push(line);
    if buf.len() > 96 {
      let drop = buf.len() - 96;
      buf.drain(0..drop);
    }
  }
}

fn stream_game_output(
  app: AppHandle,
  instance_id: String,
  stream: &str,
  mut reader: impl BufRead + Send + 'static,
  log_tail: Arc<Mutex<Vec<String>>>,
) {
  let mut raw = Vec::new();
  // Por bytes y no con `lines()`: una línea que no sea UTF-8 cortaría la lectura,
  // el pipe se llenaría y el juego se quedaría congelado.
  loop {
    raw.clear();
    match reader.read_until(b'\n', &mut raw) {
      Ok(0) | Err(_) => break,
      Ok(_) => {}
    }
    let line = decode_log_line(&raw);
    push_log_tail(&log_tail, line.clone());
    let ts = chrono::Utc::now().to_rfc3339();
    let _ = app.emit(
      "game-log",
      GameLogPayload {
        instance_id: instance_id.clone(),
        stream: stream.to_string(),
        line,
        timestamp: ts,
      },
    );
  }
}

/// NeoForge colorea la consola con códigos (`\x1b[32m`) que aquí solo ensucian.
fn without_colors(line: &str) -> String {
  let mut parts = line.split("\x1b[");
  let mut out = parts.next().unwrap_or_default().to_string();
  for part in parts {
    let end = part.find(|c: char| c.is_ascii_alphabetic()).map_or(part.len(), |i| i + 1);
    out.push_str(&part[end..]);
  }
  out
}

fn decode_log_line(raw: &[u8]) -> String {
  crate::crash::hide_secrets(without_colors(&String::from_utf8_lossy(raw)).trim_end_matches(['\r', '\n']))
}

/// Código de salida. En Linux y macOS, a un proceso que mata el sistema (sin memoria, un fallo
/// del controlador gráfico) le corresponde 128 más la señal, como en la terminal.
pub(crate) fn exit_code(status: &std::process::ExitStatus) -> Option<i32> {
  #[cfg(unix)]
  if let Some(signal) = std::os::unix::process::ExitStatusExt::signal(status) {
    return Some(128 + signal);
  }
  status.code()
}

const ARG_FILE: &str = ".metta-java-args.txt";

fn write_java_arg_file(cwd: &Path, args: &[String]) -> Result<PathBuf, String> {
  let path = cwd.join(ARG_FILE);
  let mut file = std::fs::File::create(&path).map_err(|e| e.to_string())?;
  for arg in args {
    let arg = paths::strip_extended_path_prefix(arg);
    let esc = arg.replace('\\', "\\\\").replace('"', "\\\"");
    writeln!(file, "\"{esc}\"").map_err(|e| e.to_string())?;
  }
  Ok(path)
}

pub fn spawn_game_process(
  app: AppHandle,
  db: Arc<Db>,
  history_id: Option<i64>,
  java: String,
  args: Vec<String>,
  cwd: String,
  extra_env: Vec<(String, String)>,
  instance_id: String,
) -> Result<(), String> {
  if lock_games().iter().any(|g| g.instance_id == instance_id) {
    return Err("Esta instancia ya está abierta.".into());
  }

  let cwd_path = PathBuf::from(&cwd);
  std::fs::create_dir_all(&cwd_path).map_err(|e| e.to_string())?;
  // Los archivos de argumentos (@archivo) solo existen desde Java 9: Java 8 (las
  // versiones antiguas de Minecraft) los toma como nombre de clase y falla. Se
  // pasan los argumentos directamente salvo que no quepan en la línea de comandos
  // de Windows (~32 000 caracteres), algo que solo ocurre con classpaths enormes
  // de versiones modernas, que ya usan Java 17+.
  let clean: Vec<String> = args
    .iter()
    .map(|a| paths::strip_extended_path_prefix(a).to_string())
    .collect();
  let cmd_len: usize = clean.iter().map(|a| a.len() + 3).sum::<usize>() + java.len();
  let launch_args: Vec<String> = if cmd_len > 30_000 {
    let arg_file = write_java_arg_file(&cwd_path, &args)?;
    vec![format!("@{}", arg_file.display())]
  } else {
    clean
  };

  let mut cmd = Command::new(&java);
  cmd.no_console();
  cmd
    .args(&launch_args)
    .current_dir(&cwd_path)
    .stdout(Stdio::piped())
    .stderr(Stdio::piped());
  for (k, v) in extra_env {
    cmd.env(k, v);
  }

  let mut child = cmd
    .spawn()
    .map_err(|e| java::map_java_spawn_error(&java, e))?;

  let pid = child.id();
  lock_games().push(RunningGame {
    instance_id: instance_id.clone(),
    pid,
    started_at: chrono::Utc::now().to_rfc3339(),
    stopping: false,
  });

  let stdout = child
    .stdout
    .take()
    .ok_or_else(|| "No se pudo capturar stdout.".to_string())?;
  let stderr = child
    .stderr
    .take()
    .ok_or_else(|| "No se pudo capturar stderr.".to_string())?;

  let log_tail: Arc<Mutex<Vec<String>>> = Arc::new(Mutex::new(Vec::new()));

  let app_out = app.clone();
  let iid_out = instance_id.clone();
  let tail_out = Arc::clone(&log_tail);
  let stdout_handle = std::thread::spawn(move || {
    stream_game_output(app_out, iid_out, "stdout", BufReader::new(stdout), tail_out);
  });

  let app_err = app.clone();
  let iid_err = instance_id.clone();
  let tail_err = Arc::clone(&log_tail);
  let stderr_handle = std::thread::spawn(move || {
    stream_game_output(app_err, iid_err, "stderr", BufReader::new(stderr), tail_err);
  });

  let app_wait = app.clone();
  let iid_wait = instance_id.clone();
  std::thread::spawn(move || {
    let status = child.wait().ok();
    // Lleva la clave de la sesión: no se queda en el disco.
    let _ = std::fs::remove_file(cwd_path.join(ARG_FILE));
    // Un programa que abrió el juego puede seguir usando su salida: no se le espera para dar
    // la partida por cerrada.
    let closed = Instant::now();
    while !(stdout_handle.is_finished() && stderr_handle.is_finished()) && closed.elapsed() < Duration::from_secs(3) {
      std::thread::sleep(Duration::from_millis(20));
    }
    let stopped_by_user = {
      let mut games = lock_games();
      let stopping = games.iter().any(|g| g.pid == pid && g.stopping);
      games.retain(|g| g.pid != pid);
      stopping
    };
    let code = status.as_ref().and_then(exit_code);
    let success = stopped_by_user || status.map(|s| s.success()).unwrap_or(false);
    if let Some(hid) = history_id {
      let _ = db.launch_history_finish(hid, code, success);
    }
    let tail = log_tail.lock().map(|v| v.clone()).unwrap_or_default();
    let stderr_only: Vec<String> = tail
      .iter()
      .filter(|l| {
        l.contains("Exception")
          || l.contains("Error")
          || l.to_lowercase().contains("error:")
      })
      .cloned()
      .collect();
    let _ = app_wait.emit(
      "game-exit",
      GameExitPayload {
        instance_id: iid_wait,
        code,
        success,
        stopped_by_user,
        log_tail: tail,
        stderr_tail: stderr_only,
      },
    );
  });

  Ok(())
}

#[cfg(test)]
mod tests {
  use super::*;

  #[test]
  fn invalid_utf8_does_not_cut_the_line() {
    assert_eq!(decode_log_line(b"[Chat] hola\r\n"), "[Chat] hola");
    assert_eq!(decode_log_line(b"\x1b[m\x1b[1;32m[main/INFO]: hola\x1b[m\n"), "[main/INFO]: hola");
    let line = decode_log_line(b"a\xf1o nuevo\n");
    assert!(line.starts_with('a') && line.ends_with("o nuevo"));
  }

  #[test]
  fn log_tail_keeps_only_the_last_lines() {
    let tail = Arc::new(Mutex::new(Vec::new()));
    for i in 0..200 {
      push_log_tail(&tail, i.to_string());
    }
    let lines = tail.lock().unwrap();
    assert_eq!(lines.len(), 96);
    assert_eq!(lines.last().unwrap(), "199");
  }

  #[cfg(unix)]
  #[test]
  fn a_killed_game_has_an_exit_code() {
    let run = |script: &str| exit_code(&Command::new("sh").args(["-c", script]).status().unwrap());
    assert_eq!((run("kill -9 $$"), run("exit 3"), run("true")), (Some(137), Some(3), Some(0)));
  }

  #[test]
  fn stopping_without_games_is_ok() {
    assert!(stop_game_process(Some("no-existe")).is_ok());
  }
}
