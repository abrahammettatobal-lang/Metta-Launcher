//! Diario: lo que pasó en cada partida, contado por los registros del juego.
//!
//! Minecraft apunta en `logs/` todo lo que sale en el chat, también las muertes, los logros y
//! las capturas. Están en el idioma de quien juega, así que se reconocen comparando con los
//! textos del propio juego y no con frases fijas.

use crate::{paths, AppState};
use chrono::{Duration, NaiveDate, NaiveDateTime, NaiveTime};
use serde::Serialize;
use serde_json::Value;
use std::collections::BTreeSet;
use std::io::{BufRead, BufReader, Read};
use std::path::{Path, PathBuf};
use tauri::State;

#[derive(Debug, Clone, Copy, PartialEq, Serialize)]
#[serde(rename_all = "camelCase")]
pub enum Kind {
  World,
  Server,
  Advancement,
  Death,
  Join,
  Leave,
  Screenshot,
  /// Lo que escribió alguien.
  Chat,
  /// Lo que dijo el juego o un servidor.
  Message,
}

#[derive(Debug, Clone, PartialEq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Event {
  pub at: NaiveDateTime,
  pub kind: Kind,
  /// Quién lo dijo o a quién le pasó.
  pub who: Option<String>,
  pub text: String,
  /// Es de quien estaba jugando.
  pub mine: bool,
}

#[derive(Debug, Clone, PartialEq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Session {
  /// Registro del que sale.
  pub id: String,
  pub start: NaiveDateTime,
  pub end: NaiveDateTime,
  pub user: Option<String>,
  pub events: Vec<Event>,
}

#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Diary {
  /// De la más nueva a la más antigua.
  pub sessions: Vec<Session>,
  /// Hay más, pero eran demasiadas para enseñarlas.
  pub cut: bool,
}

const MAX_EVENTS: usize = 40_000;
const MAX_FILES: usize = 400;
/// Un registro normal no llega a 20 MB; más es un mod repitiendo un error.
const MAX_LOG: u64 = 256 * 1024 * 1024;

// ─── Textos del juego ────────────────────────────────────────────────────────

/// Una frase del juego con huecos: «%1$s cayó al vacío».
#[derive(Debug, Clone)]
struct Phrase {
  kind: Kind,
  parts: Vec<String>,
}

fn kind_of(key: &str) -> Option<Kind> {
  Some(match key {
    "chat.type.advancement.task" | "chat.type.advancement.goal" | "chat.type.advancement.challenge" | "chat.type.achievement" => Kind::Advancement,
    "multiplayer.player.joined" | "multiplayer.player.joined.renamed" => Kind::Join,
    "multiplayer.player.left" => Kind::Leave,
    "screenshot.success" => Kind::Screenshot,
    _ if key.starts_with("death.") => Kind::Death,
    _ => return None,
  })
}

impl Phrase {
  fn new(kind: Kind, text: &str) -> Option<Self> {
    let mut parts = vec![String::new()];
    let mut rest = text;
    while let Some(at) = rest.find('%') {
      let (before, after) = rest.split_at(at);
      parts.last_mut()?.push_str(before);
      let digits = after[1..].chars().take_while(char::is_ascii_digit).count();
      let hole = if after[1..].starts_with('s') {
        2
      } else if digits > 0 && after[1 + digits..].starts_with("$s") {
        3 + digits
      } else {
        // `%%` es un signo de porcentaje de verdad.
        parts.last_mut()?.push('%');
        rest = &after[if after[1..].starts_with('%') { 2 } else { 1 }..];
        continue;
      };
      parts.push(String::new());
      rest = &after[hole..];
    }
    parts.last_mut()?.push_str(rest);
    // Sin palabras propias encajaría con cualquier cosa.
    (parts.len() > 1 && parts.iter().any(|p| p.chars().filter(|c| c.is_alphabetic()).count() > 2)).then_some(Phrase { kind, parts })
  }

  fn weight(&self) -> usize {
    self.parts.iter().map(String::len).sum()
  }

  /// Lo que hay en los huecos, si la frase encaja entera.
  fn holes<'a>(&self, text: &'a str) -> Option<Vec<&'a str>> {
    let mut rest = text.strip_prefix(self.parts.first()?.as_str())?;
    let mut out = Vec::new();
    let last = self.parts.len() - 1;
    for (i, part) in self.parts.iter().enumerate().skip(1) {
      let at = if i == last { rest.len().checked_sub(part.len()).filter(|n| rest.is_char_boundary(*n) && rest[*n..] == **part)? } else { rest.find(part.as_str())? };
      if at == 0 {
        return None;
      }
      out.push(&rest[..at]);
      rest = &rest[at + part.len()..];
    }
    Some(out)
  }
}

/// Las frases de un archivo de idioma, tanto en JSON como en el `.lang` de antes.
fn phrases_in(raw: &[u8], into: &mut BTreeSet<(String, String)>) {
  if let Ok(Value::Object(all)) = serde_json::from_slice::<Value>(raw) {
    into.extend(all.into_iter().filter(|(k, _)| kind_of(k).is_some()).filter_map(|(k, v)| Some((k, v.as_str()?.to_string()))));
    return;
  }
  let text = String::from_utf8_lossy(raw);
  into.extend(text.lines().filter_map(|l| l.trim_end().split_once('=')).filter(|(k, _)| kind_of(k).is_some()).map(|(k, v)| (k.to_string(), v.to_string())));
}

/// Frases en esos idiomas de todas las versiones descargadas: han ido cambiando.
fn phrases(root: &Path, languages: &[&str]) -> Vec<Phrase> {
  let mut found = BTreeSet::new();
  let listing = |dir: PathBuf| std::fs::read_dir(dir).into_iter().flatten().flatten().map(|e| e.path());
  for index in listing(root.join("shared/assets/indexes")).filter(|p| p.extension().is_some_and(|e| e == "json")) {
    let Some(Value::Object(objects)) = std::fs::read(&index).ok().and_then(|raw| serde_json::from_slice::<Value>(&raw).ok()).map(|mut v| v["objects"].take()) else { continue };
    for (name, entry) in &objects {
      let Some(lang) = name.strip_prefix("minecraft/lang/").and_then(|n| n.split('.').next()) else { continue };
      if !languages.iter().any(|l| l.eq_ignore_ascii_case(lang)) {
        continue;
      }
      let Some(hash) = entry["hash"].as_str().filter(|h| h.len() == 40 && h.bytes().all(|b| b.is_ascii_hexdigit())) else { continue };
      if let Ok(raw) = std::fs::read(root.join("shared/assets/objects").join(&hash[..2]).join(hash)) {
        phrases_in(&raw, &mut found);
      }
    }
  }
  // El inglés va dentro del juego.
  for version in listing(root.join("shared/versions")) {
    let Some(name) = version.file_name().map(|n| n.to_string_lossy().to_string()) else { continue };
    let Some(mut jar) = crate::gamefiles::open_jar(&version.join(format!("{name}.jar"))) else { continue };
    for file in ["assets/minecraft/lang/en_us.json", "assets/minecraft/lang/en_us.lang", "assets/minecraft/lang/en_US.lang"] {
      let mut raw = Vec::new();
      if jar.by_name(file).is_ok_and(|f| f.take(8 << 20).read_to_end(&mut raw).is_ok()) {
        phrases_in(&raw, &mut found);
        break;
      }
    }
  }
  let mut out: Vec<Phrase> = found.iter().filter_map(|(key, text)| Phrase::new(kind_of(key)?, text)).collect();
  // Primero las más concretas: «murió» encaja con casi todas.
  out.sort_by_key(|p| std::cmp::Reverse(p.weight()));
  out
}

/// El idioma con el que se juega en la instancia.
fn language_of(instance: &Path) -> Option<String> {
  let options = std::fs::read_to_string(instance.join("options.txt")).ok()?;
  options.lines().find_map(|l| l.strip_prefix("lang:")).map(|l| l.trim().to_lowercase()).filter(|l| !l.is_empty())
}

// ─── Lectura de los registros ────────────────────────────────────────────────

/// La hora de una línea: `[12:00:01]`, `[24dic2026 12:00:01.123]`, `2013-12-24 12:00:01`.
fn time_of(line: &str) -> Option<NaiveTime> {
  let raw = line.as_bytes();
  let end = raw.len().min(36);
  (0..end.saturating_sub(7)).find_map(|i| {
    let w = &raw[i..i + 8];
    let shape = w.iter().enumerate().all(|(n, b)| if n == 2 || n == 5 { *b == b':' } else { b.is_ascii_digit() });
    let n = |a: usize| u32::from(w[a] - b'0') * 10 + u32::from(w[a + 1] - b'0');
    if shape { NaiveTime::from_hms_opt(n(0), n(3), n(6)) } else { None }
  })
}

fn plain(text: &str) -> String {
  let mut out = String::with_capacity(text.len());
  let mut chars = text.chars();
  while let Some(c) = chars.next() {
    if c == '§' {
      chars.next();
    } else if !c.is_control() {
      out.push(c);
    }
  }
  out.trim().to_string()
}

/// Nombre del mundo en «Saving chunks for level 'ServerLevel[Casa]'/minecraft:overworld».
fn saved_world(line: &str) -> Option<&str> {
  let rest = line.split_once("Saving chunks for level '")?.1;
  let name = rest.rsplit_once("'/")?.0;
  Some(name.strip_prefix("ServerLevel[").and_then(|n| n.strip_suffix(']')).unwrap_or(name)).filter(|n| !n.is_empty())
}

fn chat_event(text: &str, user: Option<&str>, phrases: &[Phrase]) -> Option<(Kind, Option<String>, String)> {
  let text = plain(text);
  if text.is_empty() {
    return None;
  }
  if let Some((who, said)) = text.strip_prefix('<').and_then(|t| t.split_once("> ")) {
    return Some((Kind::Chat, Some(who.to_string()), said.to_string()));
  }
  for phrase in phrases {
    let Some(holes) = phrase.holes(&text) else { continue };
    if phrase.kind == Kind::Screenshot {
      return Some((Kind::Screenshot, user.map(str::to_string), holes[0].to_string()));
    }
    let who = holes[0];
    if who.chars().count() > 40 || who.contains(['<', '>', ':', '[']) {
      continue;
    }
    return Some((phrase.kind, Some(who.to_string()), text));
  }
  Some((Kind::Message, None, text))
}

/// Una línea leída: segundos desde la medianoche del primer día del registro.
struct Reader<'a> {
  phrases: &'a [Phrase],
  days: i64,
  last: Option<NaiveTime>,
  first: Option<NaiveTime>,
  user: Option<String>,
  /// `(día, hora, tipo, quién, texto)`: la fecha se sabe al acabar.
  events: Vec<(i64, NaiveTime, Kind, Option<String>, String)>,
  unnamed: Option<usize>,
}

impl<'a> Reader<'a> {
  fn new(phrases: &'a [Phrase]) -> Self {
    Reader { phrases, days: 0, last: None, first: None, user: None, events: Vec::new(), unnamed: None }
  }

  fn line(&mut self, line: &str) {
    let Some(time) = time_of(line) else { return };
    // Pasada la medianoche la hora vuelve a cero. Un salto pequeño son hilos que escriben a la vez.
    if self.last.is_some_and(|l| l - time > Duration::hours(12)) {
      self.days += 1;
    }
    self.last = Some(time);
    self.first.get_or_insert(time);
    let mut add = |kind, who, text| self.events.push((self.days, time, kind, who, text));
    if let Some((_, said)) = line.split_once("[CHAT] ") {
      if let Some((kind, who, text)) = chat_event(said, self.user.as_deref(), self.phrases) {
        add(kind, who, text);
      }
    } else if let Some((_, name)) = line.split_once("Setting user: ") {
      self.user = Some(name.trim().to_string());
    } else if line.contains("Starting integrated minecraft server") {
      self.unnamed = Some(self.events.len());
      self.events.push((self.days, time, Kind::World, None, String::new()));
    } else if let Some(name) = self.unnamed.and_then(|_| saved_world(line)) {
      // El nombre no sale hasta que el juego guarda.
      if let Some(world) = self.unnamed.take().and_then(|i| self.events.get_mut(i)) {
        world.4 = name.to_string();
      }
    } else if let Some((host, port)) = line.split_once(": Connecting to ").and_then(|(_, to)| to.trim().rsplit_once(", ")) {
      if port.bytes().all(|b| b.is_ascii_digit()) {
        let host = host.trim_end_matches('.');
        add(Kind::Server, None, if port == "25565" { host.to_string() } else { format!("{host}:{port}") });
      }
    }
  }

  fn session(self, id: String, day: NaiveDate, day_is_last: bool) -> Option<Session> {
    let first = if day_is_last { day - Duration::days(self.days) } else { day };
    let user = self.user;
    let events = self
      .events
      .into_iter()
      .map(|(days, time, kind, who, text)| Event { at: (first + Duration::days(days)).and_time(time), mine: who.is_some() && who == user, kind, who, text })
      .collect();
    Some(Session { id, start: first.and_time(self.first?), end: (first + Duration::days(self.days)).and_time(self.last?), user, events })
  }
}

fn read_log(path: &Path, phrases: &[Phrase]) -> Option<Session> {
  let id = path.file_name()?.to_string_lossy().to_string();
  let file = std::fs::File::open(path).ok()?;
  // `latest.log` no lleva fecha: vale la del último cambio, que es cuando acabó.
  let named = id.get(..10).and_then(|d| NaiveDate::parse_from_str(d, "%Y-%m-%d").ok());
  let modified = || file.metadata().ok()?.modified().ok().map(|m| chrono::DateTime::<chrono::Local>::from(m).date_naive());
  let day = named.or_else(modified)?;
  let source: Box<dyn Read> = if id.ends_with(".gz") { Box::new(flate2::read::GzDecoder::new(file)) } else { Box::new(file) };
  let mut lines = BufReader::new(source.take(MAX_LOG));
  let mut reader = Reader::new(phrases);
  let mut raw = Vec::new();
  // Un registro cortado a la mitad se lee hasta donde llega.
  while lines.read_until(b'\n', &mut raw).is_ok_and(|n| n > 0) {
    reader.line(&String::from_utf8_lossy(&raw));
    raw.clear();
  }
  reader.session(id, day, named.is_none())
}

fn is_log(name: &str) -> bool {
  let dated = name.get(..10).is_some_and(|d| NaiveDate::parse_from_str(d, "%Y-%m-%d").is_ok());
  name == "latest.log" || (dated && (name.ends_with(".log.gz") || name.ends_with(".log")))
}

/// A medianoche el juego empieza otro archivo: la partida es la misma.
fn join_midnight(sessions: Vec<Session>) -> Vec<Session> {
  let mut out: Vec<Session> = Vec::new();
  for s in sessions {
    match out.last_mut() {
      Some(prev) if s.user.is_none() && prev.user.is_some() && s.start >= prev.end && s.start - prev.end < Duration::hours(1) => {
        let user = prev.user.clone();
        prev.end = s.end;
        prev.events.extend(s.events.into_iter().map(|e| Event { mine: e.who.is_some() && e.who == user, ..e }));
      }
      _ => out.push(s),
    }
  }
  out
}

pub fn read(root: &Path, instance: &Path) -> Diary {
  let own = language_of(instance);
  let phrases = phrases(root, &[own.as_deref().unwrap_or("es_es"), "es_es", "en_us"]);
  let logs = instance.join("logs");
  let mut names: Vec<String> = std::fs::read_dir(&logs).into_iter().flatten().flatten().map(|e| e.file_name().to_string_lossy().to_string()).filter(|n| is_log(n)).collect();
  // Las fechas ordenan solas menos dentro del mismo día («-10» va antes que «-2»); `latest` es la última.
  names.sort_by_key(|n| (n == "latest.log", n.get(..10).map(str::to_string), n.get(11..).and_then(|r| r.split('.').next()?.parse::<u32>().ok())));
  let mut cut = names.len() > MAX_FILES;
  names.drain(..names.len().saturating_sub(MAX_FILES));
  // Por la hora y no por el número: Forge los numera al revés.
  let mut sessions: Vec<Session> = names.iter().filter_map(|n| read_log(&logs.join(n), &phrases)).collect();
  sessions.sort_by_key(|s| s.start);
  let mut sessions = join_midnight(sessions);
  sessions.sort_by_key(|s| std::cmp::Reverse(s.start));
  let mut total = 0;
  sessions.retain(|s| {
    total += s.events.len();
    let fits = total <= MAX_EVENTS || total == s.events.len();
    cut |= !fits;
    fits
  });
  Diary { sessions, cut }
}

#[tauri::command(async)]
pub fn diary_read(state: State<'_, AppState>, instance_path: String) -> Result<Diary, String> {
  let root = crate::launcher_root_path(&state.db);
  Ok(read(&root, &paths::normalize_join(&root, &instance_path)?))
}

#[cfg(test)]
mod tests {
  use super::*;
  use std::io::Write;

  const SPANISH: &str = r#"{"chat.type.advancement.task":"%s ha conseguido el progreso %s","death.attack.generic":"%1$s murió","death.attack.mob":"%1$s fue asesinado por %2$s","death.fell.accident.generic":"%1$s cayó desde muy alto","multiplayer.player.joined":"%s se unió a la partida","multiplayer.player.left":"%s abandonó la partida","screenshot.success":"Captura guardada como %s","raro":"%s","death.vacio":"%s %s"}"#;

  fn known() -> Vec<Phrase> {
    let mut found = BTreeSet::new();
    phrases_in(SPANISH.as_bytes(), &mut found);
    phrases_in(b"death.attack.mob=%1$s was slain by %2$s\nother=1\n", &mut found);
    let mut out: Vec<Phrase> = found.iter().filter_map(|(k, t)| Phrase::new(kind_of(k)?, t)).collect();
    out.sort_by_key(|p| std::cmp::Reverse(p.weight()));
    out
  }

  #[test]
  fn phrases_with_holes() {
    let p = |t: &str| Phrase::new(Kind::Death, t);
    assert!(p("%s %s").is_none() && p("sin huecos").is_none());
    assert_eq!(p("%1$s murió al %2$s%%").unwrap().holes("Ana murió al 100%").unwrap(), ["Ana", "100"]);
    assert_eq!(p("Lo mató %2$s a %1$s ya").unwrap().holes("Lo mató Eco a Ana ya").unwrap(), ["Eco", "Ana"]);
    assert!(p("%s murió").unwrap().holes(" murió").is_none() && p("%s murió").unwrap().holes("Ana murió ayer").is_none());
    assert!(p("%s murió").unwrap().holes("ñ").is_none());
  }

  #[test]
  fn understands_every_line_format() {
    for line in ["[12:34:56] [Render thread/INFO]: x", "[24dic.2026 12:34:56.789] [Render thread/INFO] [a.b/]: x", "2013-12-24 12:34:56 [CLIENT] [INFO] x"] {
      assert_eq!(time_of(line), NaiveTime::from_hms_opt(12, 34, 56), "{line}");
    }
    assert!(time_of("\tat net.minecraft.X(Y.java:10)").is_none() && time_of("99:99:99").is_none() && time_of("ñ").is_none());
    assert_eq!(saved_world("[Server thread/INFO]: Saving chunks for level 'ServerLevel[Mi 'casa']'/minecraft:overworld"), Some("Mi 'casa'"));
    assert_eq!(saved_world("Saving chunks for level 'Viejo'/Overworld"), Some("Viejo"));
  }

  #[test]
  fn tells_what_each_message_is() {
    let known = known();
    let of = |t: &str| chat_event(t, Some("Ana"), &known).unwrap();
    assert_eq!(of("<Eco> §aHola§r a todos"), (Kind::Chat, Some("Eco".into()), "Hola a todos".into()));
    assert_eq!(of("Ana ha conseguido el progreso [Edad de Piedra]").0, Kind::Advancement);
    assert_eq!((of("Ana fue asesinado por Zombi").0, of("Eco was slain by Ana").1), (Kind::Death, Some("Eco".into())));
    assert_eq!(of("Captura guardada como 2026-12-24_10.00.00.png").2, "2026-12-24_10.00.00.png");
    assert_eq!((of("[Aviso] El jefe murió").0, of("Vuelve pronto").0), (Kind::Message, Kind::Message));
    assert!(chat_event("§r ", None, &known).is_none());
  }

  #[test]
  fn a_whole_folder_of_logs() {
    let root = std::env::temp_dir().join(format!("metta-diary-{}", uuid::Uuid::new_v4()));
    let (inst, logs) = (root.join("i"), root.join("i/logs"));
    std::fs::create_dir_all(&logs).unwrap();
    std::fs::write(inst.join("options.txt"), "version:1\nlang:es_mx\n").unwrap();
    let hash = "ab".repeat(20);
    std::fs::create_dir_all(root.join("shared/assets/indexes")).unwrap();
    std::fs::create_dir_all(root.join("shared/assets/objects/ab")).unwrap();
    std::fs::write(root.join("shared/assets/indexes/1.json"), format!(r#"{{"objects":{{"minecraft/lang/es_mx.json":{{"hash":"{hash}"}},"minecraft/lang/fr_fr.json":{{"hash":"x"}}}}}}"#)).unwrap();
    std::fs::write(root.join("shared/assets/objects/ab").join(&hash), SPANISH).unwrap();
    let gz = |name: &str, text: &str| {
      let mut out = flate2::write::GzEncoder::new(std::fs::File::create(logs.join(name)).unwrap(), flate2::Compression::fast());
      out.write_all(text.as_bytes()).unwrap();
      out.finish().unwrap();
    };
    gz("2026-12-24-2.log.gz", "[23:50:00] [a/INFO]: Setting user: Ana\n[23:51:00] [a/INFO]: Starting integrated minecraft server version 1.21.11\n[23:59:58] [a/INFO]: [System] [CHAT] Ana cayó desde muy alto\n[23:59:59] [b/INFO]: Saving chunks for level 'ServerLevel[Casa]'/minecraft:overworld\n");
    // Tras la medianoche sigue en otro archivo, sin volver a decir quién juega.
    gz("2026-12-25-1.log.gz", "[00:00:01] [a/INFO]: [CHAT] <Ana> 100 64 -200\n");
    gz("2026-12-24-1.log.gz", "[22:00:00] [a/INFO]: Setting user: Ana\n[22:10:00] [a/INFO]: Connecting to play.sitio.net., 25570\n[00:05:00] [a/INFO]: [CHAT] <Eco> hola\n");
    std::fs::write(logs.join("2026-12-23-1.log.gz"), "roto").unwrap();
    std::fs::write(logs.join("debug.log"), "[10:00:00] [a/INFO]: [CHAT] <x> repetido\n").unwrap();
    let diary = read(&root, &inst);
    assert!(!diary.cut);
    let s = &diary.sessions;
    assert_eq!(s.iter().map(|s| s.id.as_str()).collect::<Vec<_>>(), ["2026-12-24-2.log.gz", "2026-12-24-1.log.gz"]);
    assert_eq!(s[0].end.to_string(), "2026-12-25 00:00:01");
    assert_eq!(s[0].events.iter().map(|e| (e.kind, e.text.as_str(), e.mine)).collect::<Vec<_>>(), [(Kind::World, "Casa", false), (Kind::Death, "Ana cayó desde muy alto", true), (Kind::Chat, "100 64 -200", true)]);
    assert_eq!((s[1].events[0].text.as_str(), s[1].events[1].at.to_string().as_str()), ("play.sitio.net:25570", "2026-12-25 00:05:00"));
    std::fs::remove_dir_all(root).unwrap();
  }

  /// `METTA_ROOT=… METTA_INST=instances/… cargo test diary_for_real -- --ignored --nocapture`
  #[test]
  #[ignore]
  fn diary_for_real() {
    let root = PathBuf::from(std::env::var("METTA_ROOT").unwrap());
    let started = std::time::Instant::now();
    let diary = read(&root, &root.join(std::env::var("METTA_INST").unwrap()));
    for s in &diary.sessions {
      let count = |k: Kind| s.events.iter().filter(|e| e.kind == k).count();
      println!(
        "{} {} → {} mundos {} servidores {} logros {} muertes {} entradas {} capturas {} chat {} mensajes {}",
        s.id, s.start, s.end, count(Kind::World), count(Kind::Server), count(Kind::Advancement), count(Kind::Death), count(Kind::Join), count(Kind::Screenshot), count(Kind::Chat), count(Kind::Message)
      );
    }
    println!("{:?}", started.elapsed());
  }
}
