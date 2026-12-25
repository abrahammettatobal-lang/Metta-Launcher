//! Textos propios: cambiar cualquier frase del juego y las de la pantalla de título.

use crate::respack::{from_jar, place, Game, Pack};
use crate::{options, paths, resolve_under_launcher_root, AppState};
use serde::{Deserialize, Serialize};
use serde_json::{json, Map, Value};
use std::path::Path;
use tauri::State;

type Result<T> = std::result::Result<T, String>;
type App<'a> = State<'a, AppState>;

const PACK: Pack = Pack { folder: "metta-textos", what: "Textos propios, hechos con Metta Launcher" };
const SPLASHES: &str = "assets/minecraft/texts/splashes.txt";
const OWN_SPLASHES: &str = "metta.json";

#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Text {
  pub key: String,
  pub original: String,
  pub own: Option<String>,
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct TextList {
  /// `es_es`: el idioma con el que se abre esta instancia.
  pub lang: String,
  /// Cómo se llama el idioma.
  pub language: String,
  pub texts: Vec<Text>,
  pub splashes: Splashes,
  /// Las frases de fábrica de la pantalla de título.
  pub factory: Vec<String>,
  pub active: bool,
}

#[derive(Debug, Clone, Default, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", default)]
pub struct Splashes {
  pub own: Vec<String>,
  /// Sin las de fábrica.
  pub only: bool,
}

/// El idioma elegido en el juego, si esa versión lo tiene; si no, inglés.
fn language(instance: &Path, game: &Game) -> Result<(String, Map<String, Value>)> {
  let chosen = options::read(instance).get("lang").map(|l| l.trim_matches('"').to_lowercase());
  let valid = |l: &String| !l.is_empty() && l.chars().all(|c| c.is_ascii_lowercase() || c.is_ascii_digit() || c == '_');
  if let Some(l) = chosen.filter(valid) {
    if let Some(texts) = game.texts(&l) {
      return Ok((l, texts));
    }
  }
  let texts = game.texts("en_us").ok_or("Esta versión es demasiado antigua: los textos se pueden cambiar desde la 1.14.")?;
  Ok(("en_us".into(), texts))
}

fn file(lang: &str) -> String {
  format!("assets/minecraft/lang/{lang}.json")
}

fn read<T: serde::de::DeserializeOwned + Default>(instance: &Path, rel: &str) -> T {
  std::fs::read(PACK.dir(instance).join(rel)).ok().and_then(|raw| serde_json::from_slice(&raw).ok()).unwrap_or_default()
}

fn factory(game: &Game) -> Vec<String> {
  let raw = from_jar(&game.jar, SPLASHES).unwrap_or_default();
  String::from_utf8_lossy(&raw).lines().map(str::trim).filter(|l| !l.is_empty()).map(String::from).collect()
}

fn list(instance: &Path, game: &Game) -> Result<TextList> {
  let (lang, all) = language(instance, game)?;
  let own: Map<String, Value> = read(instance, &file(&lang));
  let texts = all
    .iter()
    .filter_map(|(key, v)| {
      let own = own.get(key).and_then(Value::as_str).map(String::from);
      Some(Text { key: key.clone(), original: v.as_str()?.into(), own })
    })
    .collect();
  let name = |k: &str| all.get(k).and_then(Value::as_str).unwrap_or_default().to_string();
  Ok(TextList {
    language: format!("{} ({})", name("language.name"), name("language.region")),
    lang,
    texts,
    splashes: read(instance, OWN_SPLASHES),
    factory: factory(game),
    active: PACK.active(instance),
  })
}

/// Cuántos huecos rellena el juego en un texto; `None` si están mal escritos.
fn slots(text: &str) -> Option<usize> {
  let (mut most, mut plain) = (0, 0);
  let mut rest = text;
  while let Some(at) = rest.find('%') {
    rest = &rest[at + 1..];
    if let Some(next) = rest.strip_prefix('%') {
      rest = next;
      continue;
    }
    let digits = rest.bytes().take_while(u8::is_ascii_digit).count();
    let (n, tail) = match rest[digits..].strip_prefix('$') {
      Some(tail) if digits > 0 => (rest[..digits].parse().ok().filter(|n| *n > 0)?, tail),
      _ if digits == 0 => {
        plain += 1;
        (plain, rest)
      }
      _ => return None,
    };
    rest = tail.strip_prefix(['s', 'd'])?;
    most = most.max(n);
  }
  Some(most)
}

/// Con los huecos mal puestos, el juego enseña el texto crudo o un error de formato.
fn check(original: &str, own: &str) -> Result<()> {
  if own.chars().count() > 5000 {
    return Err("Ese texto es demasiado largo.".into());
  }
  let given = slots(original);
  // Si el original no tiene huecos, un «%» suelto no significa nada.
  if given == Some(0) || given.is_none() {
    return match slots(own) {
      Some(n) if n > 0 => Err("Este texto no tiene huecos que rellenar: quita los «%s».".into()),
      _ => Ok(()),
    };
  }
  let most = given.unwrap_or(0);
  match slots(own) {
    None => Err("Hay un «%» suelto. Escribe «%%» para que se vea un tanto por ciento.".into()),
    Some(n) if n > most => Err(if most == 1 { "El juego solo rellena un hueco en este texto.".into() } else { format!("El juego solo rellena {most} huecos en este texto.") }),
    _ => Ok(()),
  }
}

/// Deja puesto el paquete, o lo quita si ya no cambia nada.
fn finish(instance: &Path, meta: &Value) -> Result<()> {
  let dir = PACK.dir(instance);
  let langs = std::fs::read_dir(dir.join("assets/minecraft/lang")).is_ok_and(|mut d| d.next().is_some());
  if langs || dir.join(SPLASHES).is_file() {
    PACK.activate(instance, meta)
  } else {
    PACK.clear(instance)
  }
}

fn save(instance: &Path, game: &Game, key: &str, own: Option<String>) -> Result<()> {
  let meta = PACK.meta_for(&game.jar)?;
  let (lang, all) = language(instance, game)?;
  let original = all.get(key).and_then(Value::as_str).ok_or("Ese texto no existe en esta versión.")?;
  let mut texts: Map<String, Value> = read(instance, &file(&lang));
  match own.filter(|t| t != original) {
    Some(t) => {
      check(original, &t)?;
      texts.insert(key.into(), json!(t));
    }
    None => {
      texts.remove(key);
    }
  }
  let path = PACK.dir(instance).join(file(&lang));
  if !texts.is_empty() {
    paths::write_atomic(&path, &serde_json::to_vec_pretty(&texts).unwrap_or_default())?;
  } else if path.is_file() {
    std::fs::remove_file(&path).map_err(|e| e.to_string())?;
  }
  finish(instance, &meta)
}

fn save_splashes(instance: &Path, game: &Game, mut wanted: Splashes) -> Result<()> {
  let meta = PACK.meta_for(&game.jar)?;
  // Cada línea del archivo es una frase.
  wanted.own = wanted.own.iter().map(|l| l.split_whitespace().collect::<Vec<_>>().join(" ")).filter(|l| !l.is_empty()).take(500).collect();
  let dir = PACK.dir(instance);
  if wanted.own.is_empty() {
    for rel in [SPLASHES, OWN_SPLASHES] {
      let path = dir.join(rel);
      if path.is_file() {
        std::fs::remove_file(path).map_err(|e| e.to_string())?;
      }
    }
    return finish(instance, &meta);
  }
  let lines: Vec<String> = if wanted.only { Vec::new() } else { factory(game) }.into_iter().chain(wanted.own.clone()).collect();
  paths::write_atomic(&dir.join(SPLASHES), (lines.join("\n") + "\n").as_bytes())?;
  paths::write_atomic(&dir.join(OWN_SPLASHES), &serde_json::to_vec_pretty(&wanted).unwrap_or_default())?;
  finish(instance, &meta)
}

#[tauri::command(async)]
pub fn text_list(state: App<'_>, instance_path: String, version: String) -> Result<TextList> {
  let (dir, game) = place(&state, &instance_path, &version)?;
  list(&dir, &game)
}

#[tauri::command(async)]
pub fn text_save(state: App<'_>, instance_path: String, version: String, key: String, own: Option<String>) -> Result<()> {
  let (dir, game) = place(&state, &instance_path, &version)?;
  save(&dir, &game, &key, own)
}

#[tauri::command(async)]
pub fn text_splashes(state: App<'_>, instance_path: String, version: String, splashes: Splashes) -> Result<()> {
  let (dir, game) = place(&state, &instance_path, &version)?;
  save_splashes(&dir, &game, splashes)
}

#[tauri::command(async)]
pub fn text_reset_all(state: App<'_>, instance_path: String) -> Result<()> {
  PACK.clear(&resolve_under_launcher_root(&state.db, &instance_path)?)
}

#[tauri::command(async)]
pub fn text_pack_export(state: App<'_>, instance_path: String, dest: String) -> Result<()> {
  PACK.export(&resolve_under_launcher_root(&state.db, &instance_path)?, Path::new(&dest))
}

#[cfg(test)]
mod tests {
  use super::*;
  use crate::respack::fixture;
  use std::path::PathBuf;

  fn setup() -> (PathBuf, PathBuf, Game) {
    let root = fixture::temp("textos");
    let game = fixture::game(
      &root,
      "1.20.1",
      &[
        ("version.json", br#"{"pack_version":{"resource":15,"data":15}}"#),
        ("assets/minecraft/lang/en_us.json", br#"{"language.name":"English","language.region":"US","death.fell":"%1$s fell"}"#),
        (SPLASHES, b"Uno!\n\nDos!\n"),
      ],
      &[("minecraft/lang/es_es.json", r#"{"language.name":"Español","language.region":"España","death.fell":"%1$s se cayó","menu.quit":"Salir"}"#.as_bytes())],
    );
    let instance = root.join("instancia");
    (root, instance, game)
  }

  #[test]
  fn uses_the_language_of_the_instance() {
    let (root, instance, game) = setup();
    assert_eq!(list(&instance, &game).unwrap().lang, "en_us");
    std::fs::write(instance.join("options.txt"), "version:3465\nlang:es_es\n").unwrap();
    let l = list(&instance, &game).unwrap();
    assert_eq!((l.lang.as_str(), l.language.as_str(), l.texts.len()), ("es_es", "Español (España)", 4));
    assert_eq!(l.factory, ["Uno!", "Dos!"]);
    std::fs::write(instance.join("options.txt"), "lang:xx_xx\n").unwrap();
    assert_eq!(list(&instance, &game).unwrap().lang, "en_us");
    std::fs::remove_dir_all(root).unwrap();
  }

  #[test]
  fn writes_only_what_changes_and_goes_back() {
    let (root, instance, game) = setup();
    std::fs::write(instance.join("options.txt"), "lang:es_es\n").unwrap();
    save(&instance, &game, "menu.quit", Some("§cHasta \"luego\"".into())).unwrap();
    save(&instance, &game, "death.fell", Some("%s aprendió a volar".into())).unwrap();
    let written: Value = read::<Value>(&instance, &file("es_es"));
    assert_eq!(written, json!({"menu.quit": "§cHasta \"luego\"", "death.fell": "%s aprendió a volar"}));
    let l = list(&instance, &game).unwrap();
    assert!(l.active && l.texts.iter().filter(|t| t.own.is_some()).count() == 2);
    save(&instance, &game, "menu.quit", None).unwrap();
    // Escribir el original también es deshacerlo.
    save(&instance, &game, "death.fell", Some("%1$s se cayó".into())).unwrap();
    assert!(!PACK.dir(&instance).exists() && !PACK.active(&instance));
    assert!(save(&instance, &game, "no.existe", Some("x".into())).is_err());
    std::fs::remove_dir_all(root).unwrap();
  }

  #[test]
  fn splashes_are_added_or_replace_the_old_ones() {
    let (root, instance, game) = setup();
    let own = Splashes { own: vec![" Hola\n mundo ".into(), " ".into()], only: false };
    save_splashes(&instance, &game, own).unwrap();
    let text = || std::fs::read_to_string(PACK.dir(&instance).join(SPLASHES)).unwrap();
    assert_eq!(text(), "Uno!\nDos!\nHola mundo\n");
    assert_eq!(list(&instance, &game).unwrap().splashes.own, ["Hola mundo"]);
    save_splashes(&instance, &game, Splashes { own: vec!["Solo esta".into()], only: true }).unwrap();
    assert_eq!(text(), "Solo esta\n");
    // Los textos y las frases comparten paquete: quitar unas no quita los otros.
    save(&instance, &game, "death.fell", Some("%s cayó".into())).unwrap();
    save_splashes(&instance, &game, Splashes::default()).unwrap();
    assert!(PACK.active(&instance) && !PACK.dir(&instance).join(SPLASHES).exists());
    std::fs::remove_dir_all(root).unwrap();
  }

  #[test]
  fn counts_the_slots_the_game_fills() {
    for (text, n) in [("Hola", 0), ("%s y %s", 2), ("%1$s", 1), ("%2$s de %1$s", 2), ("100%%", 0), ("%s al 5%%", 1), ("%d", 1)] {
      assert_eq!(slots(text), Some(n), "{text}");
    }
    for bad in ["%", "50% más", "%x", "%1s", "%0$s", "%1$", "%99999999999999999999$s"] {
      assert_eq!(slots(bad), None, "{bad}");
    }
    assert!(check("%s murió", "Adiós").is_ok());
    assert!(check("%s murió", "%s y %s").unwrap_err().contains("un hueco"));
    assert!(check("%s murió", "%s al 50%").unwrap_err().contains("«%%»"));
    assert!(check("Salir", "Salir al 100%").is_ok());
    assert!(check("Salir", "Salir %s").is_err());
  }
}
