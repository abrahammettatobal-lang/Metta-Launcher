//! De un informe de error al archivo del mod que lo provocó.
//!
//! Las trazas hablan de clases (`fi.dy.masa.litematica…`), no de archivos: se
//! busca qué `.jar` de la carpeta contiene cada una.

use crate::modmeta::{self, ModMetadata};
use crate::{resolve_under_launcher_root, AppState};
use serde::Serialize;
use std::collections::HashMap;
use std::io::{Cursor, Read};
use std::path::Path;
use tauri::State;

const MAX_FOUND: usize = 4;
const MAX_CLASSES: usize = 400;
const MAX_NESTED: u64 = 16 * 1024 * 1024;

#[derive(Debug, Clone, Serialize, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct Culprit {
  pub file_name: String,
  pub name: String,
  pub mod_id: Option<String>,
  /// El propio juego lo señala; si no, solo aparece en la traza.
  pub sure: bool,
}

/// Lo que se puede seguir hasta un archivo.
#[derive(Debug, Clone, PartialEq)]
enum Clue {
  File(String),
  Id(String),
  Class(String),
}

/// El juego, Java y las bibliotecas que salen en todas las trazas.
const COMMON: [&str; 24] = [
  "java.", "javax.", "jdk.", "sun.", "com.sun.", "net.minecraft.", "com.mojang.", "net.fabricmc.", "net.minecraftforge.",
  "net.neoforged.", "cpw.mods.", "org.spongepowered.", "org.lwjgl.", "io.netty.", "com.google.", "org.apache.",
  "it.unimi.", "kotlin.", "com.llamalad7.", "org.quiltmc.", "oshi.", "org.objectweb.", "org.slf4j.", "org.openjdk.",
];

const COMMON_IDS: [&str; 8] = ["minecraft", "forge", "neoforge", "fabricloader", "fabric-api", "java", "mixinextras", "quilt_loader"];

fn between<'a>(line: &'a str, from: &str, to: char) -> Option<&'a str> {
  let rest = &line[line.find(from)? + from.len()..];
  rest.split(to).next().map(str::trim).filter(|s| !s.is_empty())
}

/// `knot//a.b.Clase$1.metodo` → `a/b/Clase`.
fn class_of(symbol: &str) -> Option<String> {
  let (path, whole) = match symbol.split_once("$$Lambda") {
    Some((class, _)) => (class, true),
    None => (symbol, false),
  };
  let path = path.rsplit('/').next()?;
  let class = if whole { path } else { path.rsplit_once('.')?.0 };
  let class = class.split('$').next()?;
  let fine = class.contains('.') && class.chars().all(|c| c.is_alphanumeric() || c == '.' || c == '_');
  (fine && !COMMON.iter().any(|p| class.starts_with(p))).then(|| class.replace('.', "/"))
}

fn stack_clues(line: &str, out: &mut Vec<Clue>) {
  let line = line.trim_start();
  let symbol = if let Some(rest) = line.strip_prefix("at ") {
    if let Some(id) = between(rest, "TRANSFORMER/", '@') {
      out.push(Clue::Id(id.into()));
    }
    rest.split('(').next()
  } else if line.starts_with("J ") || line.starts_with("j ") {
    // Marcos de Java en un `hs_err_pid`.
    line.split_whitespace().find(|w| w.contains('.') && w.contains('(')).and_then(|w| w.split('(').next())
  } else {
    None
  };
  let Some(symbol) = symbol else { return };
  // Los cambios de un mod sobre el juego llevan su nombre: `handler$zza000$litematica$onRunStop`.
  let parts: Vec<&str> = symbol.rsplit('.').next().unwrap_or("").split('$').collect();
  if let [kind, _, id, _, ..] = parts[..] {
    const KINDS: [&str; 8] = ["handler", "redirect", "modify", "wrapOperation", "wrapWithCondition", "localvar", "constant", "args"];
    if KINDS.iter().any(|k| kind.ends_with(k) || kind.starts_with(k)) && !id.is_empty() {
      out.push(Clue::Id(id.into()));
    }
  }
  out.extend(class_of(symbol).map(Clue::Class));
}

/// Parte del informe que habla del error; lo demás nombra a todos los mods.
fn relevant(text: &str) -> &str {
  const ENDS: [&str; 5] = ["-- Thread Dump --", "-- System Details --", "\nDynamic libraries:", "\n---------------  P R O C E S S", "\nMod List:"];
  let end = ENDS.iter().filter_map(|e| text.find(e)).min().unwrap_or(text.len());
  &text[..end]
}

/// Pistas por orden de confianza: primero (y con `true`) lo que el juego acusa.
fn clues(text: &str) -> Vec<(Clue, bool)> {
  let text = relevant(text);
  let mut sure = Vec::new();
  for line in text.lines() {
    if let Some(file) = line.trim_start().strip_prefix("Mod File:") {
      if let Some(jar) = file.trim().rsplit(['/', '\\']).next().filter(|f| f.to_lowercase().ends_with(".jar")) {
        sure.push(Clue::File(jar.into()));
      }
    }
    for (from, to) in [("provided by '", '\''), ("Mixin apply for mod ", ' '), (".json from mod ", ' '), ("-- MOD ", ' ')] {
      sure.extend(between(line, from, to).map(|id| Clue::Id(id.into())));
    }
  }
  // La última causa es la de verdad: se mira antes que las que la envuelven.
  let mut stack = Vec::new();
  let mut sections: Vec<Vec<&str>> = vec![Vec::new()];
  for line in text.lines() {
    if line.trim_start().starts_with("Caused by:") {
      sections.push(Vec::new());
    }
    sections.last_mut().expect("hay una").push(line);
  }
  for line in sections.iter().rev().flatten() {
    stack_clues(line, &mut stack);
  }
  stack.truncate(MAX_CLASSES);
  let mut out: Vec<(Clue, bool)> = Vec::new();
  for (clue, is_sure) in sure.into_iter().map(|c| (c, true)).chain(stack.into_iter().map(|c| (c, false))) {
    let common = matches!(&clue, Clue::Id(id) if COMMON_IDS.contains(&id.as_str()));
    if !common && !out.iter().any(|(c, _)| *c == clue) {
      out.push((clue, is_sure));
    }
  }
  out
}

/// Qué clases de la lista contiene un `.jar`; las de los mods que lleva dentro cuentan aparte.
fn owned(jar: &Path, wanted: &[&str]) -> Vec<(String, bool)> {
  let Ok(file) = std::fs::File::open(jar) else { return Vec::new() };
  let Ok(mut zip) = zip::ZipArchive::new(std::io::BufReader::new(file)) else { return Vec::new() };
  let has = |names: &dyn Fn(&str) -> bool| wanted.iter().filter(|w| names(&format!("{w}.class"))).map(|w| w.to_string()).collect::<Vec<_>>();
  let mut out: Vec<(String, bool)> = has(&|n| zip.index_for_name(n).is_some()).into_iter().map(|c| (c, true)).collect();
  let inner: Vec<String> = zip.file_names().filter(|n| n.starts_with("META-INF/jar") && n.ends_with(".jar")).map(String::from).collect();
  for name in inner {
    let mut raw = Vec::new();
    let read = zip.by_name(&name).ok().and_then(|e| e.take(MAX_NESTED).read_to_end(&mut raw).ok());
    if let Some(nested) = read.and_then(|_| zip::ZipArchive::new(Cursor::new(raw)).ok()) {
      out.extend(has(&|n| nested.index_for_name(n).is_some()).into_iter().map(|c| (c, false)));
    }
  }
  out
}

pub fn find(mods_dir: &Path, text: &str) -> Vec<Culprit> {
  let clues = clues(text);
  if clues.is_empty() {
    return Vec::new();
  }
  let mods: Vec<(String, ModMetadata)> = modmeta::scan(mods_dir).into_iter().map(|(f, m)| (f, m.unwrap_or_default())).collect();
  let wanted: Vec<&str> = clues.iter().filter_map(|(c, _)| if let Clue::Class(c) = c { Some(c.as_str()) } else { None }).collect();
  // Clase → mod que la trae. Si va dentro de otro mod, solo vale cuando nadie la tiene suya.
  let mut owner: HashMap<String, (usize, bool)> = HashMap::new();
  if !wanted.is_empty() {
    let workers = std::thread::available_parallelism().map_or(2, |n| n.get()).clamp(1, 8);
    let all: Vec<usize> = (0..mods.len()).collect();
    let found: Vec<(usize, Vec<(String, bool)>)> = std::thread::scope(|s| {
      let jobs: Vec<_> = all
        .chunks(mods.len().div_ceil(workers).max(1))
        .map(|part| s.spawn(|| part.iter().map(|&i| (i, owned(&mods_dir.join(&mods[i].0), &wanted))).collect::<Vec<_>>()))
        .collect();
      jobs.into_iter().flat_map(|j| j.join().unwrap_or_default()).collect()
    });
    for (i, classes) in found {
      for (class, own) in classes {
        match owner.get(&class) {
          Some((_, had)) if *had || !own => {}
          _ => {
            owner.insert(class, (i, own));
          }
        }
      }
    }
  }
  let which = |clue: &Clue| match clue {
    Clue::File(f) => mods.iter().position(|(name, _)| name.eq_ignore_ascii_case(f)),
    Clue::Id(id) => {
      let same = |s: &String| s.replace('-', "_").eq_ignore_ascii_case(&id.replace('-', "_"));
      let own = mods.iter().position(|(_, m)| m.mod_id.as_ref().is_some_and(same));
      own.or_else(|| mods.iter().position(|(_, m)| m.provides.iter().any(same)))
    }
    Clue::Class(c) => owner.get(c).map(|(i, _)| *i),
  };
  let mut out: Vec<Culprit> = Vec::new();
  for (clue, sure) in &clues {
    let Some(i) = which(clue) else { continue };
    let (file, meta) = &mods[i];
    if out.iter().any(|c| c.file_name == *file) || meta.mod_id.as_deref().is_some_and(|id| COMMON_IDS.contains(&id)) {
      continue;
    }
    out.push(Culprit { file_name: file.clone(), name: meta.name.clone().unwrap_or_else(|| file.clone()), mod_id: meta.mod_id.clone(), sure: *sure });
    if out.len() == MAX_FOUND {
      break;
    }
  }
  out
}

#[tauri::command(async)]
pub fn crash_culprits(state: State<'_, AppState>, instance_path: String, text: String) -> Result<Vec<Culprit>, String> {
  Ok(find(&resolve_under_launcher_root(&state.db, &instance_path)?.join("mods"), &text))
}

#[cfg(test)]
mod tests {
  use super::*;
  use std::io::Write;

  fn jar(path: &Path, id: &str, files: &[(&str, &[u8])]) {
    let mut z = zip::ZipWriter::new(std::fs::File::create(path).unwrap());
    let o = zip::write::SimpleFileOptions::default();
    z.start_file("fabric.mod.json", o).unwrap();
    write!(z, r#"{{"schemaVersion":1,"id":"{id}","version":"1","name":"Mod {id}"}}"#).unwrap();
    for (name, raw) in files {
      z.start_file(*name, o).unwrap();
      z.write_all(raw).unwrap();
    }
    z.finish().unwrap();
  }

  #[test]
  fn reads_classes_from_every_kind_of_trace() {
    let class = |line: &str| {
      let mut out = Vec::new();
      stack_clues(line, &mut out);
      out
    };
    let lite = Clue::Class("fi/dy/masa/litematica/Handler".into());
    assert_eq!(class("\tat knot//fi.dy.masa.litematica.Handler.endAll(Handler.java:611)"), [lite.clone()]);
    assert_eq!(class("\tat knot//fi.dy.masa.litematica.Handler$$Lambda/0x01b1.run(Unknown Source)"), [lite.clone()]);
    assert_eq!(class("j  fi.dy.masa.litematica.Handler$2.endAll()V+12"), [lite.clone()]);
    assert_eq!(class("J 1234 c2 fi.dy.masa.litematica.Handler.endAll()V (12 bytes) @ 0x00"), [lite]);
    assert_eq!(class("\tat knot//net.minecraft.class_310.handler$bke000$litematica$onRunStop(class_310.java:9634)"), [Clue::Id("litematica".into())]);
    assert_eq!(class("\tat TRANSFORMER/create@6.0.6/com.simibubi.create.Create.tick(Create.java:1)"), [Clue::Id("create".into()), Clue::Class("com/simibubi/create/Create".into())]);
    assert!(class("\tat java.base/java.lang.Thread.run(Thread.java:1474)").is_empty());
  }

  #[test]
  fn finds_the_file_behind_a_crash() {
    let dir = std::env::temp_dir().join(format!("metta-culprits-{}", uuid::Uuid::new_v4()));
    std::fs::create_dir_all(&dir).unwrap();
    let mut inner = Cursor::new(Vec::new());
    let mut z = zip::ZipWriter::new(&mut inner);
    z.start_file("lib/Shared.class", zip::write::SimpleFileOptions::default()).unwrap();
    z.finish().unwrap();
    let inner = inner.into_inner();
    jar(&dir.join("a-1.jar"), "alpha", &[("alpha/Main.class", b"x"), ("META-INF/jars/lib.jar", &inner)]);
    jar(&dir.join("b-1.jar"), "beta", &[("beta/Main.class", b"x"), ("lib/Shared.class", b"x")]);
    jar(&dir.join("c-1.jar"), "gamma-mod", &[]);
    let files = |text: &str| find(&dir, text).into_iter().map(|c| (c.file_name, c.sure)).collect::<Vec<_>>();
    let own = |f: &str, sure: bool| (f.to_string(), sure);
    let trace = "x.Error: uno\n\tat alpha.Main.a(M.java:1)\nCaused by: y.Error: dos\n\tat lib.Shared.b(S.java:1)\n-- System Details --\n\tat gamma.X.y(z)\n";
    assert_eq!(files(trace), [own("b-1.jar", false), own("a-1.jar", false)], "primero la causa, y la clase es de quien la tiene suya");
    assert_eq!(files("\tMod File: /C:/Users/yo/mods/A-1.jar\n\tat beta.Main.x(M.java:1)"), [own("a-1.jar", true), own("b-1.jar", false)]);
    assert_eq!(files("Mixin apply for mod gamma_mod failed"), [own("c-1.jar", true)]);
    assert!(files("nada que ver").is_empty());
    std::fs::remove_dir_all(dir).unwrap();
  }

  /// `METTA_ROOT=… cargo test culprits_of_real -- --ignored --nocapture`: solo lee.
  #[test]
  #[ignore]
  fn culprits_of_real_reports() {
    let root = std::path::PathBuf::from(std::env::var("METTA_ROOT").unwrap()).join("instances");
    for i in std::fs::read_dir(root).unwrap().flatten() {
      for f in crate::crash::list(&i.path()).into_iter().filter(|f| f.kind != "log") {
        let text = crate::crash::read(&i.path(), &f.kind, &f.file_name).unwrap();
        let t = std::time::Instant::now();
        println!("{} → {:?} ({:?})", f.file_name, find(&i.path().join("mods"), &text), t.elapsed());
      }
    }
  }
}
