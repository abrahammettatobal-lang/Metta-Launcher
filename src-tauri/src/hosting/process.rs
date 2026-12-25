//! Servidores encendidos: consola, jugadores conectados, apagado limpio y reinicio.

use crate::proc_util::NoConsole;
use serde::Serialize;
use std::collections::{BTreeMap, HashMap, VecDeque};
use std::io::{BufRead, BufReader, Write};
use std::path::PathBuf;
use std::process::{ChildStdin, Command, Stdio};
use std::sync::{Arc, Mutex, MutexGuard, OnceLock};
use std::time::{Duration, Instant};

const KEEP_LINES: usize = 2000;
/// Guardar un mundo grande puede llevar un rato: no se corta antes.
const STOP_LIMIT: Duration = Duration::from_secs(90);
const MAX_RESTARTS: usize = 3;

#[derive(Debug, Clone, Copy, PartialEq, Serialize, Default)]
#[serde(rename_all = "camelCase")]
pub enum Phase {
  #[default]
  Off,
  Starting,
  Running,
  Stopping,
}

#[derive(Debug, Clone, Serialize)]
pub struct Line {
  pub seq: u64,
  pub at: i64,
  pub text: String,
}

#[derive(Debug, Clone, Serialize, PartialEq)]
pub struct Online {
  pub name: String,
  pub since: i64,
}

#[derive(Debug, Clone, Serialize, Default)]
#[serde(rename_all = "camelCase")]
pub struct HostState {
  pub phase: Phase,
  pub started_at: Option<i64>,
  pub players: Vec<Online>,
  /// Explicación del último fallo, en palabras normales.
  pub problem: Option<String>,
  pub restarts: usize,
}

pub enum Event<'a> {
  Line(&'a str, &'a Line),
  State(&'a str, HostState),
}
pub type Emit = Arc<dyn Fn(Event) + Send + Sync>;

#[derive(Clone)]
pub struct Spec {
  pub java: String,
  pub args: Vec<String>,
  pub dir: PathBuf,
  pub restart: bool,
}

#[derive(Default)]
struct Live {
  phase: Phase,
  pid: u32,
  stdin: Option<ChildStdin>,
  lines: VecDeque<Line>,
  seq: u64,
  players: BTreeMap<String, i64>,
  started_at: Option<i64>,
  problem: Option<String>,
  saves: u64,
  crashes: Vec<Instant>,
  was_ready: bool,
  /// Lo ha pedido la persona desde el launcher.
  asked: bool,
  /// Minecraft avisó de que se rompía. Al caerse también escribe «Stopping server»
  /// y puede acabar con el código 0, así que ni lo uno ni lo otro sirven para saberlo.
  crashed: bool,
}

impl Live {
  fn state(&self) -> HostState {
    HostState {
      phase: self.phase,
      started_at: self.started_at,
      players: self.players.iter().map(|(n, t)| Online { name: n.clone(), since: *t }).collect(),
      problem: self.problem.clone(),
      restarts: self.crashes.len(),
    }
  }
}

type Shared = Arc<Mutex<Live>>;

fn all() -> MutexGuard<'static, HashMap<String, Shared>> {
  static CELL: OnceLock<Mutex<HashMap<String, Shared>>> = OnceLock::new();
  CELL.get_or_init(Default::default).lock().unwrap_or_else(|e| e.into_inner())
}

fn hold(live: &Shared) -> MutexGuard<'_, Live> {
  live.lock().unwrap_or_else(|e| e.into_inner())
}

fn slot(id: &str) -> Shared {
  all().entry(id.to_string()).or_default().clone()
}

fn now() -> i64 {
  chrono::Utc::now().timestamp_millis()
}

pub fn state(id: &str) -> HostState {
  all().get(id).map(|l| hold(l).state()).unwrap_or_default()
}

pub fn is_on(id: &str) -> bool {
  state(id).phase != Phase::Off
}

pub fn active() -> Vec<String> {
  let list: Vec<(String, Shared)> = all().iter().map(|(k, v)| (k.clone(), v.clone())).collect();
  list.into_iter().filter(|(_, l)| hold(l).phase != Phase::Off).map(|(k, _)| k).collect()
}

pub fn lines(id: &str) -> Vec<Line> {
  all().get(id).map(|l| hold(l).lines.iter().cloned().collect()).unwrap_or_default()
}

/// Cuántas veces ha confirmado el servidor que guardó el mundo.
pub fn saves(id: &str) -> u64 {
  all().get(id).map(|l| hold(l).saves).unwrap_or_default()
}

pub fn forget(id: &str) {
  all().remove(id);
}

// ─── Lectura de la consola ───────────────────────────────────────────────────

/// Quita `[12:00:00] [Server thread/INFO]:` (o el formato de Paper y el antiguo).
fn message(line: &str) -> &str {
  if let Some((head, rest)) = line.split_once("]: ") {
    if head.starts_with('[') {
      return rest;
    }
  }
  line.split_once("[INFO] ").map_or(line, |(_, rest)| rest)
}

fn valid_name(name: &str) -> bool {
  // Los jugadores de Bedrock (Geyser) llevan un prefijo: «.» o «*».
  let bare = name.trim_start_matches(['.', '*']);
  !bare.is_empty() && name.len() <= 20 && bare.bytes().all(|b| b.is_ascii_alphanumeric() || b == b'_')
}

#[derive(Debug, PartialEq)]
enum Seen<'a> {
  Ready,
  Joined(&'a str),
  Left(&'a str),
  Saved,
  Stopping,
  Crashed,
  Problem(&'static str),
  Nothing,
}

fn read_line(line: &str) -> Seen<'_> {
  let msg = message(line).trim();
  if msg.starts_with("Done (") && msg.contains("For help") {
    return Seen::Ready;
  }
  // El mensaje entero tiene que ser «nombre joined the game»: lo que alguien
  // escribe en el chat empieza por <nombre> y no pasa el filtro.
  if let Some(name) = msg.strip_suffix(" joined the game").filter(|n| valid_name(n)) {
    return Seen::Joined(name);
  }
  if let Some(name) = msg.strip_suffix(" left the game").filter(|n| valid_name(n)) {
    return Seen::Left(name);
  }
  // Lo que escribe la gente (chat, /me, /say y las órdenes que apunta Paper) no cuenta.
  if msg.starts_with('<') || msg.starts_with("* ") || msg.starts_with("[Not Secure] ") || msg.contains(" issued server command: ") {
    return Seen::Nothing;
  }
  if msg.starts_with("Encountered an unexpected exception") || msg.starts_with("This crash report has been saved to") {
    return Seen::Crashed;
  }
  if msg == "Saved the game" || msg == "Saved the world" {
    return Seen::Saved;
  }
  if msg == "Stopping server" || msg == "Stopping the server" {
    return Seen::Stopping;
  }
  const PROBLEMS: [(&str, &str); 16] = [
    ("FAILED TO BIND TO PORT", "El puerto está ocupado: hay otro servidor encendido con el mismo. Apágalo o cambia el puerto en Ajustes."),
    ("Address already in use", "El puerto está ocupado: hay otro servidor encendido con el mismo. Apágalo o cambia el puerto en Ajustes."),
    ("agree to the EULA", "Falta aceptar las condiciones de Minecraft (EULA)."),
    ("UnsupportedClassVersionError", "Este servidor necesita una versión de Java más nueva."),
    ("java.lang.OutOfMemoryError", "El servidor se quedó sin memoria. Dale más en Ajustes."),
    ("Could not reserve enough space", "Tu equipo no tiene libre toda la memoria asignada. Bájala en Ajustes."),
    ("Considering it to be crashed", "El servidor se quedó colgado y Minecraft lo cerró. Suele ser un mod, un plugin o una granja demasiado grande."),
    ("already locked", "Otro programa está usando este mundo. Comprueba que no haya otro servidor abierto."),
    ("created by an incompatible version", "El mundo es de una versión de Minecraft distinta y este servidor no puede abrirlo."),
    ("Incompatible mods found", "Hay mods incompatibles o les falta otro mod. La consola dice cuáles."),
    ("Incompatible mod set", "Hay mods incompatibles o les falta otro mod. La consola dice cuáles."),
    ("invalid dist DEDICATED_SERVER", "Hay un mod que solo sirve en el juego y no en un servidor. La consola dice cuál: desactívalo en Mods."),
    ("Missing or unsupported mandatory dependencies", "A algún mod le falta otro mod. La consola dice cuál."),
    ("Missing mandatory dependencies", "A algún mod le falta otro mod. La consola dice cuál."),
    ("Loading errors encountered", "Un mod falló al cargar. La consola dice cuál."),
    ("Failed to load level", "No se pudo abrir el mundo: puede estar dañado. Restaura una copia de seguridad."),
  ];
  PROBLEMS
    .iter()
    .find(|(needle, _)| msg.contains(needle))
    .map_or(Seen::Nothing, |(_, text)| Seen::Problem(text))
}

/// Los colores ANSI de Paper y Fabric no se ven en la consola del launcher.
fn clean(raw: &[u8]) -> String {
  let text = String::from_utf8_lossy(raw);
  let mut out = String::with_capacity(text.len());
  let mut chars = text.trim_end_matches(['\r', '\n']).chars().peekable();
  while let Some(c) = chars.next() {
    if c != '\u{1b}' {
      out.push(c);
      continue;
    }
    if chars.next_if_eq(&'[').is_some() {
      while chars.next().is_some_and(|c| !c.is_ascii_alphabetic()) {}
    }
  }
  // Paper redibuja el indicador «>» delante de cada línea.
  let text = out.rsplit('\r').next().unwrap_or_default();
  text.strip_prefix("> ").unwrap_or(text).to_string()
}

fn push(id: &str, live: &Shared, emit: &Emit, text: String) {
  let mut l = hold(live);
  l.seq += 1;
  let line = Line { seq: l.seq, at: now(), text };
  l.lines.push_back(line.clone());
  if l.lines.len() > KEEP_LINES {
    l.lines.pop_front();
  }
  let changed = match read_line(&line.text) {
    Seen::Ready => {
      l.was_ready = true;
      if l.phase == Phase::Starting {
        l.phase = Phase::Running;
      }
      true
    }
    Seen::Joined(name) => l.players.insert(name.to_string(), line.at).is_none(),
    Seen::Left(name) => l.players.remove(name).is_some(),
    Seen::Saved => {
      l.saves += 1;
      false
    }
    Seen::Stopping => {
      l.phase = Phase::Stopping;
      true
    }
    Seen::Crashed => {
      l.crashed = true;
      false
    }
    Seen::Problem(text) => {
      // El primer mensaje suele ser la causa; los demás, consecuencias.
      let first = l.problem.is_none();
      if first {
        l.problem = Some(text.to_string());
      }
      first
    }
    Seen::Nothing => false,
  };
  let state = changed.then(|| l.state());
  drop(l);
  emit(Event::Line(id, &line));
  if let Some(s) = state {
    emit(Event::State(id, s));
  }
}

fn listen(id: String, live: Shared, emit: Emit, reader: impl std::io::Read + Send + 'static) -> std::thread::JoinHandle<()> {
  std::thread::spawn(move || {
    let mut reader = BufReader::new(reader);
    let mut raw = Vec::new();
    loop {
      raw.clear();
      match reader.read_until(b'\n', &mut raw) {
        Ok(0) | Err(_) => break,
        Ok(_) => {}
      }
      let text = clean(&raw);
      if !text.trim().is_empty() && text.trim() != ">" {
        push(&id, &live, &emit, text);
      }
    }
  })
}

/// Escribe en la consola algo que dice el launcher, no el servidor.
pub fn note(id: &str, emit: &Emit, text: String) {
  push(id, &slot(id), emit, text);
}

// ─── Encender y apagar ───────────────────────────────────────────────────────

pub fn start(id: &str, spec: Spec, emit: Emit) -> Result<(), String> {
  let live = slot(id);
  {
    let mut l = hold(&live);
    if l.phase != Phase::Off {
      return Err("Este servidor ya está encendido.".into());
    }
    l.crashes.clear();
    l.lines.clear();
  }
  spawn(id.to_string(), live, spec, emit, Phase::Off)
}

/// Vuelve a encenderlo sin borrar la consola, que explica por qué se apagó.
pub fn start_again(id: &str, spec: Spec, emit: Emit) -> Result<(), String> {
  spawn(id.to_string(), slot(id), spec, emit, Phase::Off)
}

/// `from`: fase en la que tiene que estar; `Starting` cuando se levanta tras una caída.
fn spawn(id: String, live: Shared, spec: Spec, emit: Emit, from: Phase) -> Result<(), String> {
  let mut l = hold(&live);
  if l.phase != from {
    return Err("Este servidor ya está encendido.".into());
  }
  let mut child = Command::new(&spec.java)
    .no_console()
    .args(&spec.args)
    .current_dir(&spec.dir)
    .stdin(Stdio::piped())
    .stdout(Stdio::piped())
    .stderr(Stdio::piped())
    .spawn()
    .map_err(|e| crate::java::map_java_spawn_error(&spec.java, e))?;
  l.phase = Phase::Starting;
  l.pid = child.id();
  l.stdin = child.stdin.take();
  l.players.clear();
  l.problem = None;
  l.was_ready = false;
  l.asked = false;
  l.crashed = false;
  l.started_at = Some(now());
  let state = l.state();
  drop(l);
  emit(Event::State(&id, state));

  let out = child.stdout.take().map(|r| listen(id.clone(), live.clone(), emit.clone(), r));
  let err = child.stderr.take().map(|r| listen(id.clone(), live.clone(), emit.clone(), r));
  std::thread::spawn(move || {
    let status = child.wait().ok();
    for h in [out, err].into_iter().flatten() {
      let _ = h.join();
    }
    let ok = status.is_some_and(|s| s.success());
    let again = {
      let mut l = hold(&live);
      let failed = l.crashed || (l.phase != Phase::Stopping && !ok);
      l.stdin = None;
      l.pid = 0;
      l.players.clear();
      l.started_at = None;
      if l.asked || (l.was_ready && !failed) {
        l.problem = None;
      } else if l.problem.is_none() && failed {
        l.problem = Some("El servidor se cerró solo. Mira las últimas líneas de la consola.".into());
      }
      // Solo se reinicia lo que llegó a funcionar: si falla al abrir, fallará igual.
      l.crashes.retain(|t| t.elapsed() < Duration::from_secs(600));
      let again = !l.asked && failed && spec.restart && l.was_ready && l.crashes.len() < MAX_RESTARTS;
      if again {
        l.crashes.push(Instant::now());
      }
      // Mientras espera para levantarse cuenta como encendido: nadie debe tocar su mundo.
      l.phase = if again { Phase::Starting } else { Phase::Off };
      again
    };
    let state = hold(&live).state();
    emit(Event::State(&id, state));
    if again {
      std::thread::sleep(Duration::from_millis(if cfg!(test) { 50 } else { 3000 }));
      if hold(&live).phase == Phase::Starting {
        push(&id, &live, &emit, "[Metta] El servidor se cayó: se enciende otra vez.".into());
      }
      if let Err(e) = spawn(id.clone(), live.clone(), spec, emit.clone(), Phase::Starting) {
        let state = {
          let mut l = hold(&live);
          l.problem = if l.asked { None } else { Some(e) };
          l.phase = Phase::Off;
          l.state()
        };
        emit(Event::State(&id, state));
      }
    }
  });
  Ok(())
}

pub fn send(id: &str, command: &str) -> Result<(), String> {
  let command = command.trim().trim_start_matches('/');
  if command.is_empty() || command.contains(['\n', '\r', '\0']) {
    return Err("Escribe una orden de una sola línea.".into());
  }
  let live = slot(id);
  let mut l = hold(&live);
  let stdin = l.stdin.as_mut().ok_or("El servidor está apagado.")?;
  stdin
    .write_all(format!("{command}\n").as_bytes())
    .and_then(|_| stdin.flush())
    .map_err(|e| format!("El servidor no aceptó la orden: {e}"))
}

fn ask_to_stop(id: &str, emit: Option<&Emit>) {
  let live = slot(id);
  {
    let mut l = hold(&live);
    if l.phase == Phase::Off {
      return;
    }
    l.phase = Phase::Stopping;
    l.asked = true;
  }
  let _ = send(id, "stop");
  if let Some(emit) = emit {
    let state = hold(&live).state();
    emit(Event::State(id, state));
  }
}

fn wait_off(ids: &[String], limit: Duration) -> bool {
  let started = Instant::now();
  while started.elapsed() < limit {
    if ids.iter().all(|id| !is_on(id)) {
      return true;
    }
    std::thread::sleep(Duration::from_millis(100));
  }
  false
}

/// Pide el cierre y espera a que guarde. No fuerza nada: cortar un guardado daña el mundo.
pub fn stop(id: &str, emit: &Emit) -> Result<(), String> {
  ask_to_stop(id, Some(emit));
  if wait_off(&[id.to_string()], STOP_LIMIT) {
    return Ok(());
  }
  Err("El servidor sigue guardando. Espera un poco más o fuerza el cierre.".into())
}

pub fn kill(id: &str) -> Result<(), String> {
  let live = slot(id);
  let pid = {
    let mut l = hold(&live);
    if l.phase == Phase::Off {
      return Ok(());
    }
    l.phase = Phase::Stopping;
    l.asked = true;
    l.pid
  };
  // Sin proceso, está esperando para levantarse otra vez: basta con lo de arriba.
  if pid != 0 {
    crate::game::signal_pid(pid, true);
  }
  if wait_off(&[id.to_string()], Duration::from_secs(10)) {
    return Ok(());
  }
  Err("No se pudo cerrar el servidor. Ciérralo desde el administrador de tareas.".into())
}

/// Al salir del launcher: sin esto quedarían encendidos sin que nadie los vea.
pub fn stop_all() {
  let ids = active();
  if ids.is_empty() {
    return;
  }
  for id in &ids {
    ask_to_stop(id, None);
  }
  if !wait_off(&ids, STOP_LIMIT) {
    for id in &ids {
      let _ = kill(id);
    }
  }
}

#[cfg(test)]
mod tests {
  use super::*;

  #[test]
  fn reads_every_console_format() {
    for line in [
      "[12:00:00] [Server thread/INFO]: Ana joined the game",
      "[12:00:00 INFO]: Ana joined the game",
      "2013-01-01 12:00:00 [INFO] Ana joined the game",
      "[12:00:00] [Server thread/INFO] [minecraft/PlayerList]: Ana joined the game",
    ] {
      assert_eq!(read_line(line), Seen::Joined("Ana"), "{line}");
    }
    assert_eq!(read_line("[12:00:00] [Server thread/INFO]: .Luis_1 left the game"), Seen::Left(".Luis_1"));
    assert_eq!(
      read_line("[12:00:00] [Server thread/INFO]: Done (3.105s)! For help, type \"help\""),
      Seen::Ready
    );
  }

  #[test]
  fn chat_cannot_fake_events() {
    for line in [
      "[12:00:00] [Server thread/INFO]: <Ana> Luis joined the game",
      "[12:00:00] [Server thread/INFO]: <Ana> Stopping server",
      "[12:00:00] [Server thread/INFO]: <Ana> java.lang.OutOfMemoryError",
      "[12:00:00] [Server thread/INFO]: [Not Secure] <Ana> x left the game",
      "[12:00:00] [Server thread/INFO]: [Not Secure] <Ana> already locked",
      "[12:00:00] [Server thread/INFO]: * Ana java.lang.OutOfMemoryError",
      "[12:00:00 INFO]: Ana issued server command: /msg Luis already locked",
    ] {
      assert_eq!(read_line(line), Seen::Nothing, "{line}");
    }
  }

  #[test]
  fn console_text_is_cleaned() {
    assert_eq!(clean(b"\x1b[33;1m[12:00 WARN]: hola\x1b[0m\r\n"), "[12:00 WARN]: hola");
    assert_eq!(clean(b"> \r[12:00 INFO]: hola\n"), "[12:00 INFO]: hola");
  }

  #[cfg(unix)]
  mod real {
    use super::*;

    /// Un servidor de mentira: contesta por la consola como el de verdad.
    fn fake(body: &str) -> (String, Spec) {
      let id = uuid::Uuid::new_v4().to_string();
      let dir = std::env::temp_dir().join(format!("metta-host-{id}"));
      std::fs::create_dir_all(&dir).unwrap();
      let script = dir.join("servidor.sh");
      std::fs::write(&script, body).unwrap();
      let spec =
        Spec { java: "/bin/sh".into(), args: vec![script.to_string_lossy().into()], dir, restart: false };
      (id, spec)
    }

    fn until(what: impl Fn() -> bool) {
      let t = Instant::now();
      while !what() {
        assert!(t.elapsed() < Duration::from_secs(10), "no llegó a pasar");
        std::thread::sleep(Duration::from_millis(10));
      }
    }

    const LOOP: &str = r#"
echo '[1] [Server thread/INFO]: Done (1.0s)! For help, type "help"'
while read -r cmd; do
  case "$cmd" in
    stop) echo '[1] [Server thread/INFO]: Stopping server'; exit 0;;
    "save-all flush") echo '[1] [Server thread/INFO]: Saved the game';;
    crash) exit 1;;
    break) echo '[1] [Server thread/ERROR]: Encountered an unexpected exception'; echo '[1] [Server thread/INFO]: Stopping server'; exit 0;;
    op) echo '[1] [Server thread/INFO]: Stopping server'; exit 0;;
    *) echo "[1] [Server thread/INFO]: $cmd";;
  esac
done
"#;

    #[test]
    fn full_life_of_a_server() {
      let (id, spec) = fake(LOOP);
      let dir = spec.dir.clone();
      let emit: Emit = Arc::new(|_| {});
      assert!(send(&id, "say hola").is_err());
      start(&id, spec.clone(), emit.clone()).unwrap();
      assert!(start(&id, spec, emit.clone()).is_err(), "no se abre dos veces");
      until(|| state(&id).phase == Phase::Running);
      send(&id, "/Ana joined the game").unwrap();
      until(|| state(&id).players.len() == 1);
      send(&id, "save-all flush").unwrap();
      until(|| saves(&id) == 1);
      assert!(send(&id, "a\nstop").is_err());
      assert!(active().contains(&id));
      stop(&id, &emit).unwrap();
      let end = state(&id);
      assert!(end.phase == Phase::Off && end.players.is_empty() && end.problem.is_none());
      assert!(lines(&id).iter().any(|l| l.text.contains("Ana joined")));
      std::fs::remove_dir_all(dir).unwrap();
    }

    #[test]
    fn failures_are_explained() {
      let (id, spec) = fake("echo '[1] [main/WARN]: **** FAILED TO BIND TO PORT!'; exit 1\n");
      let dir = spec.dir.clone();
      start(&id, Spec { restart: true, ..spec }, Arc::new(|_| {})).unwrap();
      until(|| !is_on(&id));
      assert!(state(&id).problem.unwrap().contains("puerto"));
      std::thread::sleep(Duration::from_millis(150));
      assert!(!is_on(&id), "lo que no llega a arrancar no se reinicia");
      std::fs::remove_dir_all(dir).unwrap();
    }

    /// Minecraft escribe «Stopping server» también cuando se cae o no puede abrir.
    #[test]
    fn a_crash_is_not_mistaken_for_a_normal_stop() {
      let emit: Emit = Arc::new(|_| {});
      let (id, spec) = fake(LOOP);
      let dir = spec.dir.clone();
      start(&id, Spec { restart: true, ..spec }, emit.clone()).unwrap();
      until(|| state(&id).phase == Phase::Running);
      send(&id, "break").unwrap();
      until(|| state(&id).restarts == 1 && state(&id).phase == Phase::Running);
      // Un operador que escribe /stop dentro del juego sí lo apaga de verdad.
      send(&id, "op").unwrap();
      until(|| !is_on(&id));
      std::thread::sleep(Duration::from_millis(150));
      assert!(!is_on(&id) && state(&id).problem.is_none());
      std::fs::remove_dir_all(dir).unwrap();

      let (id, spec) = fake("echo '[1] [Server thread/WARN]: **** FAILED TO BIND TO PORT!'; echo '[1] [Server thread/INFO]: Stopping server'\n");
      let dir = spec.dir.clone();
      start(&id, spec, emit).unwrap();
      until(|| !is_on(&id));
      assert!(state(&id).problem.unwrap().contains("puerto"));
      std::fs::remove_dir_all(dir).unwrap();
    }

    #[test]
    fn can_be_stopped_while_waiting_to_restart() {
      let (id, spec) = fake(LOOP);
      let dir = spec.dir.clone();
      let emit: Emit = Arc::new(|_| {});
      start(&id, Spec { restart: true, ..spec }, emit.clone()).unwrap();
      until(|| state(&id).phase == Phase::Running);
      send(&id, "crash").unwrap();
      until(|| state(&id).restarts == 1);
      stop(&id, &emit).unwrap();
      std::thread::sleep(Duration::from_millis(150));
      assert!(!is_on(&id) && state(&id).problem.is_none());
      std::fs::remove_dir_all(dir).unwrap();
    }

    #[test]
    fn restarts_after_a_crash_but_not_forever() {
      let (id, spec) = fake(LOOP);
      let dir = spec.dir.clone();
      let emit: Emit = Arc::new(|_| {});
      start(&id, Spec { restart: true, ..spec }, emit).unwrap();
      for n in 1..=MAX_RESTARTS {
        until(|| state(&id).phase == Phase::Running);
        send(&id, "crash").unwrap();
        until(|| state(&id).restarts == n && state(&id).phase == Phase::Running);
      }
      send(&id, "crash").unwrap();
      until(|| !is_on(&id));
      std::thread::sleep(Duration::from_millis(150));
      assert!(!is_on(&id) && state(&id).problem.is_some());
      std::fs::remove_dir_all(dir).unwrap();
    }

    #[test]
    fn kill_works_when_it_hangs() {
      let (id, spec) = fake("echo x\nexec sleep 60\n");
      let dir = spec.dir.clone();
      start(&id, spec, Arc::new(|_| {})).unwrap();
      kill(&id).unwrap();
      assert!(!is_on(&id));
      std::fs::remove_dir_all(dir).unwrap();
    }
  }
}
