//! Sonidos propios: bajar el volumen, cambiar el tono, poner otro sonido o un archivo.
//!
//! No se toca ningún sonido del juego: un paquete de recursos vuelve a describir los
//! que se cambian. Lo elegido se guarda aparte y el paquete se rehace entero cada vez.

use crate::proc_util::NoConsole;
use crate::respack::{place, Game, Pack};
use crate::{paths, resolve_under_launcher_root, AppState};
use base64::{engine::general_purpose::STANDARD, Engine as _};
use serde::{Deserialize, Serialize};
use serde_json::{json, Map, Value};
use std::collections::BTreeMap;
use std::path::{Path, PathBuf};
use tauri::State;

type Result<T> = std::result::Result<T, String>;
type App<'a> = State<'a, AppState>;

const PACK: Pack = Pack { folder: "metta-sonidos", what: "Sonidos propios, hechos con Metta Launcher" };
const CHOICES: &str = "metta.json";
const OWN: &str = "assets/metta/sounds";
const MAX_FILE: u64 = 30 * 1024 * 1024;
/// El juego no admite un volumen de cero.
const SILENCE: f64 = 0.0001;

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct OwnFile {
  /// Nombre dentro del paquete, sin extensión.
  pub id: String,
  /// Cómo se llamaba el archivo elegido.
  pub name: String,
}

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct Change {
  /// En tanto por ciento del original.
  pub volume: u32,
  pub pitch: u32,
  /// Suena otro del juego en su lugar.
  #[serde(default)]
  pub from: Option<String>,
  #[serde(default)]
  pub file: Option<OwnFile>,
}

impl Change {
  fn nothing(&self) -> bool {
    self.volume == 100 && self.pitch == 100 && self.from.is_none() && self.file.is_none()
  }
}

#[derive(Default, Serialize, Deserialize)]
struct Choices {
  version: String,
  sounds: BTreeMap<String, Change>,
}

#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Sound {
  pub id: String,
  /// El subtítulo del juego, en español.
  pub text: Option<String>,
  /// Cuántas variantes tiene.
  pub variants: usize,
  /// Hasta dónde se puede subir el volumen, en tanto por ciento.
  pub loudest: u32,
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct SoundList {
  pub sounds: Vec<Sound>,
  pub changes: BTreeMap<String, Change>,
  pub active: bool,
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Clip {
  /// OGG en base64.
  pub data: String,
  pub volume: f64,
  pub pitch: f64,
}

/// Las variantes de un sonido, con las de otros sonidos a los que remite ya dentro.
fn variants(all: &Value, id: &str, depth: u8) -> Vec<Map<String, Value>> {
  let mut out = Vec::new();
  for one in all[id]["sounds"].as_array().into_iter().flatten() {
    let one = match one {
      Value::String(name) => Map::from_iter([("name".to_string(), json!(name))]),
      Value::Object(o) => o.clone(),
      _ => continue,
    };
    let Some(name) = one.get("name").and_then(Value::as_str) else { continue };
    if one.get("type").and_then(Value::as_str) != Some("event") {
      out.push(one);
    } else if depth > 0 {
      for mut inner in variants(all, name.trim_start_matches("minecraft:"), depth - 1) {
        for key in ["volume", "pitch"] {
          let v = number(&inner, key) * number(&one, key);
          inner.insert(key.into(), json!(v));
        }
        out.push(inner);
      }
    }
  }
  out
}

fn number(o: &Map<String, Value>, key: &str) -> f64 {
  o.get(key).and_then(Value::as_f64).unwrap_or(1.0)
}

fn round(v: f64) -> f64 {
  (v * 10_000.0).round() / 10_000.0
}

/// Lo que tiene que sonar con ese cambio.
fn changed(all: &Value, id: &str, change: &Change) -> Vec<Map<String, Value>> {
  let mut list = match &change.file {
    Some(file) => {
      let mut one = Map::from_iter([("name".to_string(), json!(format!("metta:{}", file.id)))]);
      // La música se lee sobre la marcha: entera ocuparía mucha memoria.
      if is_music(id) {
        one.insert("stream".into(), json!(true));
      }
      vec![one]
    }
    None => variants(all, change.from.as_deref().unwrap_or(id), 4),
  };
  for one in &mut list {
    let loud = number(one, "volume");
    // Por encima de 1 no suena más fuerte, solo se oye desde más lejos.
    let volume = (loud * f64::from(change.volume) / 100.0).clamp(SILENCE, loud.max(1.0));
    let pitch = (number(one, "pitch") * f64::from(change.pitch) / 100.0).clamp(0.5, 2.0);
    one.insert("volume".into(), json!(round(volume)));
    one.insert("pitch".into(), json!(round(pitch)));
  }
  list
}

fn is_music(id: &str) -> bool {
  id.starts_with("music") || id.starts_with("ambient")
}

fn index(game: &Game) -> Result<Value> {
  game.json("minecraft/sounds.json").ok_or_else(|| "No se encuentran los sonidos de esta versión. Abre el juego una vez para descargarlos.".into())
}

fn choices(instance: &Path) -> Choices {
  std::fs::read(PACK.dir(instance).join(CHOICES)).ok().and_then(|raw| serde_json::from_slice(&raw).ok()).unwrap_or_default()
}

/// Rehace el paquete con lo elegido.
fn build(instance: &Path, game: &Game, version: &str, all: &Value, sounds: BTreeMap<String, Change>) -> Result<()> {
  if sounds.is_empty() {
    return PACK.clear(instance);
  }
  let meta = PACK.meta_for(&game.jar)?;
  let mut out = Map::new();
  for (id, change) in &sounds {
    // Los que no existen en esta versión se guardan por si se vuelve a la otra.
    if all.get(id).is_none() || change.from.as_ref().is_some_and(|f| all.get(f).is_none()) {
      continue;
    }
    let mut one = json!({"replace": true, "sounds": changed(all, id, change)});
    if let Some(text) = all[id].get("subtitle") {
      one["subtitle"] = text.clone();
    }
    out.insert(id.clone(), one);
  }
  let dir = PACK.dir(instance);
  let write = |rel: &str, v: &Value| paths::write_atomic(&dir.join(rel), &serde_json::to_vec_pretty(v).unwrap_or_default());
  write("assets/minecraft/sounds.json", &Value::Object(out))?;
  let used: Vec<String> = sounds.values().filter_map(|c| Some(format!("{}.ogg", c.file.as_ref()?.id))).collect();
  write(CHOICES, &json!(Choices { version: version.into(), sounds }))?;
  for e in std::fs::read_dir(dir.join(OWN)).into_iter().flatten().flatten() {
    if !used.iter().any(|u| e.file_name() == u.as_str()) {
      let _ = std::fs::remove_file(e.path());
    }
  }
  PACK.activate(instance, &meta)
}

fn list(instance: &Path, game: &Game, version: &str) -> Result<SoundList> {
  let all = index(game)?;
  let mut own = choices(instance);
  if !own.sounds.is_empty() && own.version != version {
    // La instancia ha cambiado de versión: cada una describe los sonidos a su manera.
    build(instance, game, version, &all, own.sounds)?;
    own = choices(instance);
  }
  let texts = game.texts(&crate::gamefiles::chosen_language()).or_else(|| game.texts("en_us")).unwrap_or_default();
  let sounds = all
    .as_object()
    .into_iter()
    .flatten()
    .filter_map(|(id, v)| {
      let list = variants(&all, id, 4);
      let loud = list.iter().map(|s| number(s, "volume")).fold(0.0, f64::max);
      (!list.is_empty()).then(|| Sound {
        id: id.clone(),
        text: v["subtitle"].as_str().and_then(|k| texts.get(k)?.as_str()).map(String::from),
        variants: list.len(),
        loudest: if loud > 0.0 { ((100.0 / loud).floor() as u32).clamp(100, 400) } else { 100 },
      })
    })
    .collect();
  Ok(SoundList { sounds, changes: own.sounds, active: PACK.active(instance) })
}

fn valid_file(id: &str) -> bool {
  !id.is_empty() && id.len() < 60 && id.chars().all(|c| c.is_ascii_lowercase() || c.is_ascii_digit() || c == '_')
}

fn clip(instance: &Path, game: &Game, id: &str, change: &Change, pick: usize) -> Result<Clip> {
  let list = changed(&index(game)?, id, change);
  let one = list.get(pick % list.len().max(1)).ok_or("Ese sonido no existe en esta versión.")?;
  let raw = match &change.file {
    Some(f) if valid_file(&f.id) => std::fs::read(PACK.dir(instance).join(OWN).join(format!("{}.ogg", f.id))).ok(),
    Some(_) => None,
    None => {
      let name = one["name"].as_str().unwrap_or("").trim_start_matches("minecraft:");
      game.asset(&format!("minecraft/sounds/{name}.ogg"))
    }
  };
  let raw = raw.ok_or("Falta el archivo de ese sonido. Abre el juego una vez para descargarlo.")?;
  Ok(Clip { data: STANDARD.encode(raw), volume: number(one, "volume"), pitch: number(one, "pitch") })
}

/// El juego solo entiende OGG con Vorbis dentro (no Opus ni FLAC).
fn is_vorbis(raw: &[u8]) -> bool {
  raw.starts_with(b"OggS") && raw.get(..200.min(raw.len())).is_some_and(|h| h.windows(7).any(|w| w == b"\x01vorbis"))
}

/// Copia el archivo elegido dentro del paquete, convertido si hace falta.
fn add_file(instance: &Path, id: &str, source: &Path) -> Result<OwnFile> {
  let size = std::fs::metadata(source).map_err(|e| format!("No se pudo leer el archivo: {e}"))?.len();
  if size > MAX_FILE {
    return Err("El archivo pesa demasiado: el máximo son 30 MB.".into());
  }
  let own = OwnFile { id: format!("s{}", uuid::Uuid::new_v4().simple()), name: source.file_name().unwrap_or_default().to_string_lossy().into() };
  let dest = PACK.dir(instance).join(OWN).join(format!("{}.ogg", own.id));
  let raw = std::fs::read(source).map_err(|e| format!("No se pudo leer el archivo: {e}"))?;
  if is_vorbis(&raw) {
    paths::write_atomic(&dest, &raw)?;
    return Ok(own);
  }
  std::fs::create_dir_all(dest.parent().unwrap_or(instance)).map_err(|e| e.to_string())?;
  convert(source, &dest, !is_music(id)).inspect_err(|_| {
    let _ = std::fs::remove_file(&dest);
  })?;
  Ok(own)
}

/// En mono, el juego sabe de qué lado viene; en estéreo suena igual en todas partes.
fn convert(source: &Path, dest: &Path, mono: bool) -> Result<()> {
  let mut cmd = std::process::Command::new("ffmpeg");
  cmd.no_console().args(["-nostdin", "-v", "error", "-y", "-i"]).arg(source);
  cmd.args(["-vn", "-map_metadata", "-1", "-c:a", "libvorbis", "-q:a", "5", "-ar", "44100", "-ac", if mono { "1" } else { "2" }]).arg(dest);
  let out = cmd.output().map_err(|_| "Ese archivo no es un OGG. Para usar MP3, WAV y otros hace falta tener instalado ffmpeg.")?;
  let good = out.status.success() && std::fs::read(dest).is_ok_and(|raw| is_vorbis(&raw));
  good.then_some(()).ok_or_else(|| "No se pudo leer ese archivo como sonido.".into())
}

/// Guarda varios cambios de una vez; `None` devuelve ese sonido a como era.
fn save(instance: &Path, game: &Game, version: &str, changes: BTreeMap<String, Option<Change>>) -> Result<()> {
  let all = index(game)?;
  let mut own = choices(instance).sounds;
  for (id, change) in changes {
    let Some(c) = change.filter(|c| !c.nothing()) else {
      own.remove(&id);
      continue;
    };
    if all.get(&id).is_none() || c.from.as_ref().is_some_and(|f| all.get(f).is_none()) {
      return Err("Ese sonido no existe en esta versión.".into());
    }
    if c.volume > 400 || !(50..=200).contains(&c.pitch) || c.file.as_ref().is_some_and(|f| !valid_file(&f.id)) {
      return Err("Ese cambio no es válido.".into());
    }
    own.insert(id, c);
  }
  build(instance, game, version, &all, own)
}

#[tauri::command(async)]
pub fn sound_list(state: App<'_>, instance_path: String, version: String) -> Result<SoundList> {
  let (dir, game) = place(&state, &instance_path, &version)?;
  list(&dir, &game, &version)
}

/// Una de sus variantes, tal como sonará con ese cambio.
#[tauri::command(async)]
pub fn sound_clip(state: App<'_>, instance_path: String, version: String, id: String, change: Change, pick: usize) -> Result<Clip> {
  let (dir, game) = place(&state, &instance_path, &version)?;
  clip(&dir, &game, &id, &change, pick)
}

/// Prepara un archivo para usarlo; no cambia nada hasta que se guarda.
#[tauri::command(async)]
pub fn sound_file(state: App<'_>, instance_path: String, id: String, source: String) -> Result<OwnFile> {
  add_file(&resolve_under_launcher_root(&state.db, &instance_path)?, &id, &PathBuf::from(source))
}

#[tauri::command(async)]
pub fn sound_save(state: App<'_>, instance_path: String, version: String, changes: BTreeMap<String, Option<Change>>) -> Result<()> {
  let (dir, game) = place(&state, &instance_path, &version)?;
  save(&dir, &game, &version, changes)
}

#[tauri::command(async)]
pub fn sound_reset_all(state: App<'_>, instance_path: String) -> Result<()> {
  PACK.clear(&resolve_under_launcher_root(&state.db, &instance_path)?)
}

#[tauri::command(async)]
pub fn sound_export(state: App<'_>, instance_path: String, dest: String) -> Result<()> {
  PACK.export(&resolve_under_launcher_root(&state.db, &instance_path)?, Path::new(&dest))
}

#[cfg(test)]
mod tests {
  use super::*;
  use crate::respack::fixture;

  const VERSION: &[u8] = br#"{"pack_version":{"resource_major":75,"data_major":94}}"#;
  const SOUNDS: &str = r#"{
    "entity.cat.ambient": {"sounds": [{"name": "mob/cat/meow1", "volume": 0.5}, "mob/cat/meow2"], "subtitle": "s.cat"},
    "entity.cow.ambient": {"sounds": ["mob/cow/say1"]},
    "block.note.cat": {"sounds": [{"name": "entity.cat.ambient", "type": "event", "volume": 0.5, "pitch": 1.5}]},
    "music.game": {"sounds": [{"name": "music/a", "stream": true}]},
    "loop": {"sounds": [{"name": "loop", "type": "event"}]},
    "nada": {"sounds": []}
  }"#;

  fn put(instance: &Path, game: &Game, version: &str, id: &str, change: Option<Change>) -> Result<()> {
    save(instance, game, version, BTreeMap::from([(id.to_string(), change)]))
  }

  fn change(volume: u32, pitch: u32) -> Change {
    Change { volume, pitch, from: None, file: None }
  }

  fn setup() -> (PathBuf, PathBuf, Game) {
    let root = fixture::temp("sonidos");
    let game = fixture::game(
      &root,
      "1.21.11",
      &[("version.json", VERSION)],
      &[
        ("minecraft/sounds.json", SOUNDS.as_bytes()),
        ("minecraft/lang/es_es.json", r#"{"s.cat":"Un gato maúlla"}"#.as_bytes()),
        ("minecraft/sounds/mob/cat/meow1.ogg", b"miau1"),
        ("minecraft/sounds/mob/cow/say1.ogg", b"muu"),
      ],
    );
    let instance = root.join("instancia");
    (root, instance, game)
  }

  fn written(instance: &Path) -> Value {
    serde_json::from_slice(&std::fs::read(PACK.dir(instance).join("assets/minecraft/sounds.json")).unwrap()).unwrap()
  }

  #[test]
  fn lists_sounds_with_their_subtitles() {
    let (root, instance, game) = setup();
    let l = list(&instance, &game, "1.21.11").unwrap();
    let ids: Vec<_> = l.sounds.iter().map(|s| s.id.as_str()).collect();
    assert_eq!(ids, ["block.note.cat", "entity.cat.ambient", "entity.cow.ambient", "music.game"]);
    let cat = &l.sounds[1];
    assert_eq!((cat.text.as_deref(), cat.variants, cat.loudest), (Some("Un gato maúlla"), 2, 100));
    assert_eq!(l.sounds[0].loudest, 200);
    assert!(!l.active && l.changes.is_empty());
    std::fs::remove_dir_all(root).unwrap();
  }

  #[test]
  fn a_change_keeps_the_subtitle_and_can_be_undone() {
    let (root, instance, game) = setup();
    put(&instance, &game, "1.21.11", "entity.cat.ambient", Some(change(50, 120))).unwrap();
    let cat = &written(&instance)["entity.cat.ambient"];
    assert_eq!(cat["replace"], true);
    assert_eq!(cat["subtitle"], "s.cat");
    assert_eq!(cat["sounds"][0], json!({"name": "mob/cat/meow1", "volume": 0.25, "pitch": 1.2}));
    assert_eq!(cat["sounds"][1]["volume"], 0.5);
    let l = list(&instance, &game, "1.21.11").unwrap();
    assert!(l.active);
    assert_eq!(l.changes["entity.cat.ambient"], change(50, 120));
    // Dejarlo como estaba es lo mismo que quitarlo.
    put(&instance, &game, "1.21.11", "entity.cat.ambient", Some(change(100, 100))).unwrap();
    assert!(!PACK.dir(&instance).exists() && !PACK.active(&instance));
    std::fs::remove_dir_all(root).unwrap();
  }

  #[test]
  fn silence_swaps_and_references() {
    let (root, instance, game) = setup();
    let all = index(&game).unwrap();
    // El juego rechaza un volumen de cero.
    assert_eq!(changed(&all, "entity.cow.ambient", &change(0, 100))[0]["volume"], 0.0001);
    let swap = Change { from: Some("block.note.cat".into()), ..change(100, 100) };
    let list = changed(&all, "entity.cow.ambient", &swap);
    assert_eq!(list[0], json!({"name": "mob/cat/meow1", "volume": 0.25, "pitch": 1.5}).as_object().unwrap().clone());
    let got = clip(&instance, &game, "entity.cow.ambient", &swap, 0).unwrap();
    assert_eq!((got.data, got.volume), (STANDARD.encode("miau1"), 0.25));
    assert!(clip(&instance, &game, "entity.cow.ambient", &swap, 1).is_err());
    let bad = Change { from: Some("no.existe".into()), ..change(100, 100) };
    assert!(put(&instance, &game, "1.21.11", "entity.cow.ambient", Some(bad)).is_err());
    assert!(put(&instance, &game, "1.21.11", "entity.cow.ambient", Some(change(100, 10))).is_err());
    assert!(variants(&all, "loop", 4).is_empty());
    std::fs::remove_dir_all(root).unwrap();
  }

  #[test]
  fn own_files_live_in_the_pack_only_while_used() {
    let (root, instance, game) = setup();
    let source = root.join("Mi sonido.ogg");
    std::fs::write(&source, b"OggS\0\0\0\0\x01vorbis....").unwrap();
    let file = add_file(&instance, "entity.cow.ambient", &source).unwrap();
    assert_eq!(file.name, "Mi sonido.ogg");
    let own = Change { file: Some(file.clone()), ..change(80, 100) };
    put(&instance, &game, "1.21.11", "entity.cow.ambient", Some(own.clone())).unwrap();
    let path = PACK.dir(&instance).join(OWN).join(format!("{}.ogg", file.id));
    assert!(path.is_file());
    assert_eq!(written(&instance)["entity.cow.ambient"]["sounds"][0], json!({"name": format!("metta:{}", file.id), "volume": 0.8, "pitch": 1.0}));
    assert_eq!(changed(&index(&game).unwrap(), "music.game", &own)[0]["stream"], true);
    put(&instance, &game, "1.21.11", "entity.cat.ambient", Some(change(10, 100))).unwrap();
    put(&instance, &game, "1.21.11", "entity.cow.ambient", None).unwrap();
    assert!(!path.exists() && PACK.active(&instance));
    let evil = Change { file: Some(OwnFile { id: "../../x".into(), name: "x".into() }), ..change(100, 100) };
    assert!(put(&instance, &game, "1.21.11", "entity.cow.ambient", Some(evil.clone())).is_err());
    assert!(clip(&instance, &game, "entity.cow.ambient", &evil, 0).is_err());
    std::fs::remove_dir_all(root).unwrap();
  }

  #[test]
  fn changing_version_rebuilds_the_pack() {
    let (root, instance, game) = setup();
    put(&instance, &game, "1.21.11", "entity.cat.ambient", Some(change(50, 100))).unwrap();
    put(&instance, &game, "1.21.11", "entity.cow.ambient", Some(change(50, 100))).unwrap();
    let old = fixture::game(
      &root,
      "1.16.5",
      &[("version.json", br#"{"pack_version":6}"#)],
      &[("minecraft/sounds.json", br#"{"entity.cow.ambient":{"sounds":["mob/cow/viejo"]}}"#)],
    );
    let l = list(&instance, &old, "1.16.5").unwrap();
    assert_eq!(l.changes.len(), 2);
    assert_eq!(written(&instance).as_object().unwrap().len(), 1);
    assert_eq!(written(&instance)["entity.cow.ambient"]["sounds"][0]["name"], "mob/cow/viejo");
    let meta: Value = serde_json::from_slice(&std::fs::read(PACK.dir(&instance).join("pack.mcmeta")).unwrap()).unwrap();
    assert_eq!(meta["pack"]["pack_format"], 6);
    std::fs::remove_dir_all(root).unwrap();
  }

  #[test]
  fn only_vorbis_counts_as_ogg() {
    assert!(is_vorbis(b"OggS\0\0\0\0\x01vorbis"));
    assert!(!is_vorbis(b"OggS\0\0\0\0OpusHead"));
    assert!(!is_vorbis(b"ID3"));
    assert!(!is_vorbis(b""));
  }

  /// Con el ffmpeg del equipo: un WAV de un segundo.
  #[test]
  #[ignore]
  fn live_convert() {
    let root = fixture::temp("ffmpeg");
    let rate = 8000u32;
    let mut wav = b"RIFF".to_vec();
    wav.extend((36 + rate * 2).to_le_bytes());
    wav.extend(b"WAVEfmt \x10\0\0\0\x01\0\x01\0");
    wav.extend(rate.to_le_bytes());
    wav.extend((rate * 2).to_le_bytes());
    wav.extend(b"\x02\0\x10\0data");
    wav.extend((rate * 2).to_le_bytes());
    wav.extend((0..rate).flat_map(|i| (((f64::from(i) * 0.3).sin() * 9000.0) as i16).to_le_bytes()));
    let source = root.join("-raro ñ.wav");
    std::fs::write(&source, wav).unwrap();
    let file = add_file(&root.join("instancia"), "entity.cow.ambient", &source).unwrap();
    println!("{file:?}");
    std::fs::write(root.join("x.mp3"), b"no es un sonido").unwrap();
    println!("{}", add_file(&root.join("instancia"), "entity.cow.ambient", &root.join("x.mp3")).unwrap_err());
    std::fs::remove_dir_all(root).unwrap();
  }
}
