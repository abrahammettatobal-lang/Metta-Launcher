//! Tareas automáticas de un servidor: avisos, órdenes, copias y reinicios.

use super::{backup, process, read_config, Result};
use chrono::{Datelike, Duration as Span, NaiveDateTime, NaiveTime};
use serde::{Deserialize, Serialize};
use std::collections::HashMap;
use std::path::{Path, PathBuf};
use std::sync::Mutex;
use std::time::Duration;

const MAX_TASKS: usize = 30;
const MAX_LINES: usize = 30;
/// Tras un parón así (el equipo suspendido) no se hace de golpe lo que quedó atrás.
const GAP: i64 = 120;

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq)]
#[serde(rename_all = "camelCase", tag = "kind")]
pub enum When {
  Every { minutes: u32 },
  /// `at`: «04:30». `days`: 0 es lunes; vacío, todos.
  Daily { at: String, days: Vec<u8> },
  /// Al terminar de encenderse.
  Ready,
  /// Cuando lleva un rato sin nadie.
  Empty { minutes: u32 },
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq)]
#[serde(rename_all = "camelCase", tag = "kind")]
pub enum Action {
  /// Cada vez, el siguiente de la lista.
  Say { lines: Vec<String> },
  /// Todas, en orden.
  Commands { lines: Vec<String> },
  Backup,
  /// `warn`: minutos de aviso a los jugadores.
  Restart { warn: u32 },
  Stop { warn: u32 },
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct Task {
  pub id: String,
  pub enabled: bool,
  pub when: When,
  pub action: Action,
  /// No se hace si no hay nadie conectado.
  #[serde(default)]
  pub only_with_players: bool,
}

impl Task {
  /// Segundos de aviso: la cuenta atrás empieza antes para acabar a la hora puesta.
  fn lead(&self) -> i64 {
    match (&self.when, &self.action) {
      (When::Every { .. } | When::Daily { .. }, Action::Restart { warn } | Action::Stop { warn }) => i64::from(*warn) * 60,
      _ => 0,
    }
  }
}

fn time_of(at: &str) -> Option<NaiveTime> {
  NaiveTime::parse_from_str(at, "%H:%M").ok()
}

pub fn check(tasks: &[Task]) -> Result<()> {
  if tasks.len() > MAX_TASKS {
    return Err(format!("Son demasiadas tareas: el máximo es {MAX_TASKS}."));
  }
  for t in tasks {
    let long = matches!(t.action, Action::Restart { .. } | Action::Stop { .. });
    match &t.when {
      When::Every { minutes } => {
        let least = if long { 30 } else { 1 };
        if !(least..=10_080).contains(minutes) {
          return Err(if long { "Entre un reinicio y otro tiene que pasar al menos media hora." } else { "El intervalo va de 1 minuto a 7 días." }.into());
        }
      }
      When::Daily { at, days } => {
        if time_of(at).is_none() || days.iter().any(|d| *d > 6) {
          return Err("Hay una tarea con una hora que no existe.".into());
        }
      }
      When::Ready if long => return Err("Reiniciar o apagar justo al encenderse no acabaría nunca.".into()),
      When::Empty { minutes } if !(1..=1440).contains(minutes) => return Err("El rato sin nadie va de 1 minuto a un día.".into()),
      _ => {}
    }
    match &t.action {
      Action::Say { lines } | Action::Commands { lines } => {
        if lines.is_empty() || lines.len() > MAX_LINES || lines.iter().any(|l| l.trim().is_empty() || l.chars().count() > 500 || l.contains(['\n', '\r', '\0'])) {
          return Err(format!("Escribe entre 1 y {MAX_LINES} líneas, cada una de 500 letras como mucho."));
        }
      }
      Action::Restart { warn } | Action::Stop { warn } if *warn > 25 => return Err("El aviso puede ser de 25 minutos como mucho.".into()),
      _ => {}
    }
  }
  Ok(())
}

/// Lo que hay que saber en cada momento para decidir si toca.
struct Tick {
  prev: NaiveDateTime,
  now: NaiveDateTime,
  /// Desde cuándo está listo.
  ready: NaiveDateTime,
  just_ready: bool,
  /// Desde cuándo no hay nadie.
  empty: Option<NaiveDateTime>,
}

fn due(task: &Task, last: Option<NaiveDateTime>, t: &Tick) -> bool {
  if !task.enabled || (task.only_with_players && t.empty.is_some()) {
    return false;
  }
  let lead = Span::seconds(task.lead());
  match &task.when {
    When::Ready => t.just_ready,
    When::Every { minutes } => t.now - last.map_or(t.ready, |l| l.max(t.ready)) + lead >= Span::minutes(i64::from(*minutes)),
    // Una vez cada vez que se queda vacío.
    When::Empty { minutes } => t.empty.is_some_and(|e| t.now - e >= Span::minutes(i64::from(*minutes)) && last.is_none_or(|l| l < e)),
    When::Daily { at, days } => {
      let (from, to) = (t.prev + lead, t.now + lead);
      let Some(time) = time_of(at).filter(|_| to - from <= Span::seconds(GAP)) else { return false };
      [from.date(), to.date()].iter().any(|d| {
        let target = d.and_time(time);
        from < target && target <= to && (days.is_empty() || days.contains(&(d.weekday().num_days_from_monday() as u8)))
      })
    }
  }
}

/// Mensaje a todos los jugadores, con el texto tal cual (comillas incluidas).
fn announce(text: &str) -> String {
  format!("tellraw @a {}", serde_json::json!({"text": text, "color": "gold"}))
}

/// Aviso que toca al pasar de `before` a `left` segundos, si toca alguno.
fn warning(before: i64, left: i64, restart: bool) -> Option<String> {
  let marks = [1500, 1200, 900, 600, 300, 60, 30, 10, 5];
  let mark = marks.into_iter().rev().find(|m| left <= *m && *m < before)?;
  let time = match mark {
    60 => "1 minuto".to_string(),
    m if m > 60 => format!("{} minutos", m / 60),
    m => format!("{m} segundos"),
  };
  Some(if restart { format!("El servidor se reinicia en {time}. Vuelve enseguida.") } else { format!("El servidor se apaga en {time}.") })
}

/// Reinicio o apagado en marcha.
struct Countdown {
  end: NaiveDateTime,
  left: i64,
  restart: bool,
}

pub struct Runner {
  pub root: PathBuf,
  pub dir: PathBuf,
  pub id: String,
  pub emit: process::Emit,
  /// Vuelve a encender el servidor con su configuración.
  pub launch: Box<dyn Fn() -> Result<()> + Send>,
}

fn asked() -> std::sync::MutexGuard<'static, Vec<(String, String)>> {
  static ASKED: Mutex<Vec<(String, String)>> = Mutex::new(Vec::new());
  ASKED.lock().unwrap_or_else(|e| e.into_inner())
}

/// «Hacer ahora»: la hace quien vigila el servidor en su siguiente vuelta.
pub fn run_now(id: &str, task: &str) {
  asked().push((id.into(), task.into()));
}

impl Runner {
  fn note(&self, text: &str) {
    process::note(&self.id, &self.emit, format!("[Metta] {text}"));
  }

  fn send(&self, command: &str) {
    if let Err(e) = process::send(&self.id, command) {
      self.note(&format!("No se pudo hacer una tarea automática: {e}"));
    }
  }

  fn act(&self, action: &Action, turn: &mut usize, now: NaiveDateTime, keep: u32) -> Option<Countdown> {
    match action {
      Action::Say { lines } => {
        if let Some(line) = lines.get(*turn % lines.len().max(1)) {
          self.send(&announce(line));
        }
        *turn += 1;
      }
      Action::Commands { lines } => lines.iter().for_each(|l| self.send(l)),
      Action::Backup => match backup::create(&self.root, &self.id, &self.dir, true) {
        Ok(_) => {
          backup::prune(&self.root, &self.id, keep as usize);
          self.note("Copia automática hecha.");
        }
        Err(e) => self.note(&format!("No se pudo hacer la copia automática: {e}")),
      },
      Action::Restart { warn } | Action::Stop { warn } => {
        // Sin nadie dentro no hay a quién avisar.
        let wait = if process::state(&self.id).players.is_empty() { 0 } else { i64::from(*warn) * 60 };
        return Some(Countdown { end: now + Span::seconds(wait), left: wait + 1, restart: matches!(action, Action::Restart { .. }) });
      }
    }
    None
  }

  fn finish(&self, restart: bool) {
    self.note(if restart { "Reinicio automático." } else { "Apagado automático." });
    if let Err(e) = process::stop(&self.id, &self.emit) {
      return self.note(&e);
    }
    if restart {
      if let Err(e) = (self.launch)() {
        self.note(&format!("No se pudo encender otra vez: {e}"));
      }
    }
  }

  /// Vigila hasta que el servidor lleva un rato apagado.
  pub fn watch(self) {
    let clock = || chrono::Local::now().naive_local();
    let mut prev = clock();
    let mut last_on = prev;
    let mut ready: Option<NaiveDateTime> = None;
    let mut empty: Option<NaiveDateTime> = None;
    let mut done: HashMap<String, (NaiveDateTime, usize)> = HashMap::new();
    let mut count: Option<Countdown> = None;
    while clock() - last_on < Span::seconds(30) {
      std::thread::sleep(Duration::from_secs(1));
      let now = clock();
      let state = process::state(&self.id);
      if state.phase != process::Phase::Off {
        last_on = now;
      }
      if state.phase != process::Phase::Running {
        // Si alguien lo apaga a mano, la cuenta atrás ya no pinta nada.
        (ready, empty, count, prev) = (None, None, None, now);
        continue;
      }
      let just_ready = ready.is_none();
      let since = *ready.get_or_insert(now);
      empty = if state.players.is_empty() { empty.or(Some(now)) } else { None };
      if let Some(c) = &mut count {
        let left = (c.end - now).num_seconds();
        if let Some(text) = warning(c.left, left, c.restart).filter(|_| left > 0) {
          self.send(&announce(&text));
        }
        c.left = left;
        if left <= 0 {
          let restart = c.restart;
          self.finish(restart);
          // Encendido de nuevo: vuelve a contar todo desde el principio.
          (ready, empty, count) = (None, None, None);
        }
        prev = now;
        continue;
      }
      let Ok(config) = read_config(&self.dir) else { break };
      let tick = Tick { prev, now, ready: since, just_ready, empty };
      let mut wanted = Vec::new();
      asked().retain(|(id, task)| {
        let mine = *id == self.id;
        if mine {
          wanted.push(task.clone());
        }
        !mine
      });
      for task in &config.tasks {
        let (last, mut turn) = done.get(&task.id).map_or((None, 0), |(l, t)| (Some(*l), *t));
        if !wanted.contains(&task.id) && !due(task, last, &tick) {
          continue;
        }
        let next = self.act(&task.action, &mut turn, now, config.backup_keep);
        done.insert(task.id.clone(), (now, turn));
        if next.is_some() {
          count = next;
          break;
        }
      }
      prev = now;
    }
  }
}

pub fn read_png(dir: &Path) -> Option<Vec<u8>> {
  std::fs::read(dir.join("server-icon.png")).ok().filter(|b| b.len() < 1_000_000)
}

/// El juego solo acepta un PNG de 64×64; con otra cosa, el servidor lo ignora.
pub fn good_icon(png: &[u8]) -> bool {
  let side = |at: usize| png.get(at..at + 4).map(|b| u32::from_be_bytes([b[0], b[1], b[2], b[3]]));
  png.starts_with(b"\x89PNG\r\n\x1a\n") && side(16) == Some(64) && side(20) == Some(64)
}

#[cfg(test)]
mod tests {
  use super::*;

  fn task(when: When, action: Action) -> Task {
    Task { id: "t".into(), enabled: true, when, action, only_with_players: false }
  }
  fn at(text: &str) -> NaiveDateTime {
    NaiveDateTime::parse_from_str(text, "%Y-%m-%d %H:%M:%S").unwrap()
  }
  fn tick(prev: &str, now: &str) -> Tick {
    Tick { prev: at(prev), now: at(now), ready: at("2026-01-05 00:00:00"), just_ready: false, empty: None }
  }
  fn say() -> Action {
    Action::Say { lines: vec!["hola".into()] }
  }

  #[test]
  fn daily_tasks_happen_once_at_their_time() {
    let t = task(When::Daily { at: "04:30".into(), days: vec![] }, say());
    assert!(due(&t, None, &tick("2026-01-05 04:29:59", "2026-01-05 04:30:00")));
    assert!(!due(&t, None, &tick("2026-01-05 04:30:00", "2026-01-05 04:30:01")));
    assert!(!due(&t, None, &tick("2026-01-05 02:00:00", "2026-01-05 08:00:00")), "tras suspender el equipo no se hace tarde");
    let monday = task(When::Daily { at: "04:30".into(), days: vec![0] }, say());
    assert!(due(&monday, None, &tick("2026-01-05 04:29:59", "2026-01-05 04:30:00")), "el 5 es lunes");
    assert!(!due(&monday, None, &tick("2026-01-06 04:29:59", "2026-01-06 04:30:00")));
  }

  #[test]
  fn restarts_start_warning_early() {
    let t = task(When::Daily { at: "00:02".into(), days: vec![1] }, Action::Restart { warn: 5 });
    assert!(due(&t, None, &tick("2026-01-05 23:56:59", "2026-01-05 23:57:00")), "el aviso cae en el día anterior");
    let every = task(When::Every { minutes: 60 }, Action::Restart { warn: 5 });
    assert!(!due(&every, None, &tick("2026-01-05 00:54:58", "2026-01-05 00:54:59")));
    assert!(due(&every, None, &tick("2026-01-05 00:54:59", "2026-01-05 00:55:00")));
  }

  #[test]
  fn intervals_and_empty_servers() {
    let t = task(When::Every { minutes: 10 }, say());
    let now = tick("2026-01-05 01:00:00", "2026-01-05 01:00:01");
    assert!(due(&t, Some(at("2026-01-05 00:50:00")), &now) && !due(&t, Some(at("2026-01-05 00:55:00")), &now));
    let quiet = task(When::Empty { minutes: 15 }, Action::Stop { warn: 0 });
    let alone = Tick { empty: Some(at("2026-01-05 00:40:00")), ..tick("2026-01-05 01:00:00", "2026-01-05 01:00:01") };
    assert!(due(&quiet, None, &alone) && !due(&quiet, None, &now));
    assert!(!due(&quiet, Some(at("2026-01-05 00:55:00")), &alone), "una sola vez");
    let company = Task { only_with_players: true, ..t };
    assert!(!due(&company, None, &alone));
  }

  #[test]
  fn countdown_says_each_mark_once() {
    let said: Vec<_> = (0..=301).rev().filter_map(|s| warning(s + 1, s, true)).collect();
    assert_eq!(said.len(), 5);
    assert!(said[0].contains("5 minutos") && said[1].contains("1 minuto.") && said[4].contains("5 segundos"));
    assert_eq!(announce("di \"hola\""), r#"tellraw @a {"color":"gold","text":"di \"hola\""}"#);
  }

  #[test]
  fn nonsense_is_rejected() {
    let ok = |w, a| check(&[task(w, a)]).is_ok();
    assert!(ok(When::Every { minutes: 5 }, say()) && ok(When::Ready, say()));
    assert!(!ok(When::Every { minutes: 5 }, Action::Restart { warn: 0 }));
    assert!(!ok(When::Ready, Action::Stop { warn: 1 }));
    assert!(!ok(When::Daily { at: "25:00".into(), days: vec![] }, say()));
    assert!(!ok(When::Ready, Action::Commands { lines: vec!["a\nstop".into()] }));
    assert!(!ok(When::Ready, Action::Say { lines: vec![] }));
  }

  #[test]
  fn only_the_right_icons() {
    let mut png = b"\x89PNG\r\n\x1a\n\0\0\0\rIHDR".to_vec();
    png.extend([0, 0, 0, 64, 0, 0, 0, 64]);
    assert!(good_icon(&png));
    png[19] = 32;
    assert!(!good_icon(&png) && !good_icon(b"GIF89a"));
  }
}
