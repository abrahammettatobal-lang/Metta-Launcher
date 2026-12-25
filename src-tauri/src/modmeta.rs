//! Metadatos de mods (Fabric, Quilt, Forge y NeoForge) y revisión de compatibilidad.

use crate::modver;
use base64::{engine::general_purpose::STANDARD, Engine as _};
use serde::Serialize;
use std::collections::{HashMap, HashSet};
use std::io::{Cursor, Read, Seek};
use std::path::{Path, PathBuf};

const MAX_TEXT: u64 = 2 * 1024 * 1024;
const MAX_ICON: u64 = 256 * 1024;
const MAX_NESTED: u64 = 48 * 1024 * 1024;

#[derive(Debug, Clone, Serialize, Default, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct ModDependency {
  pub mod_id: String,
  /// Rango tal como lo escribe el mod; `None` = cualquiera.
  pub range: Option<String>,
  /// `required`, `optional` o `breaks`.
  pub kind: String,
}

#[derive(Debug, Clone, Serialize, Default)]
#[serde(rename_all = "camelCase")]
pub struct ModMetadata {
  pub mod_id: Option<String>,
  pub name: Option<String>,
  pub version: Option<String>,
  pub loader: Option<String>,
  pub description: Option<String>,
  pub authors: Vec<String>,
  pub homepage: Option<String>,
  pub license: Option<String>,
  pub icon: Option<String>,
  pub dependencies: Vec<ModDependency>,
  /// Otros identificadores que aporta: alias y mods incluidos dentro del jar.
  pub provides: Vec<String>,
  /// Solo funciona en servidores o solo en clientes: `client`, `server` o `None`.
  pub side: Option<String>,
}

pub type Zip<R> = zip::ZipArchive<R>;

fn read_entry<R: Read + Seek>(zip: &mut Zip<R>, name: &str, limit: u64) -> Option<Vec<u8>> {
  let entry = zip.by_name(name).ok()?;
  let mut out = Vec::new();
  entry.take(limit + 1).read_to_end(&mut out).ok()?;
  (out.len() as u64 <= limit).then_some(out)
}

fn read_text<R: Read + Seek>(zip: &mut Zip<R>, name: &str) -> Option<String> {
  let raw = read_entry(zip, name, MAX_TEXT)?;
  Some(String::from_utf8_lossy(&raw).trim_start_matches('\u{feff}').to_string())
}

/// Algunos mods publican JSON con saltos de línea sin escapar dentro de los textos.
pub fn lenient_json(text: &str) -> Option<serde_json::Value> {
  let text = text.trim_start_matches('\u{feff}');
  serde_json::from_str(text).ok().or_else(|| {
    let mut out = String::with_capacity(text.len());
    let (mut inside, mut escaped) = (false, false);
    for c in text.chars() {
      match c {
        '\n' if inside => out.push_str("\\n"),
        c if inside && c.is_control() => out.push(' '),
        c => out.push(c),
      }
      if c == '"' && !escaped {
        inside = !inside;
      }
      escaped = c == '\\' && !escaped;
    }
    serde_json::from_str(&out).ok()
  })
}

fn text_of(v: &serde_json::Value) -> Option<String> {
  v.as_str().map(str::trim).filter(|s| !s.is_empty()).map(String::from)
}

/// Los autores llegan como texto o como `{ "name": … }`.
fn people(v: &serde_json::Value) -> Vec<String> {
  match v {
    serde_json::Value::Array(a) => a.iter().filter_map(|p| text_of(p).or_else(|| text_of(&p["name"]))).collect(),
    serde_json::Value::Object(o) => o.keys().cloned().collect(),
    v => text_of(v).into_iter().collect(),
  }
}

fn split_authors(raw: &str) -> Vec<String> {
  raw.split([',', ';']).map(|s| s.trim().to_string()).filter(|s| !s.is_empty()).collect()
}

/// En Fabric un rango puede ser una lista: basta con que se cumpla uno.
fn range_text(v: &serde_json::Value) -> Option<String> {
  match v {
    serde_json::Value::Array(a) => {
      let all: Vec<&str> = a.iter().filter_map(|x| x.as_str()).collect();
      (!all.is_empty()).then(|| all.join(" || "))
    }
    v => text_of(v),
  }
  .filter(|s| s != "*")
}

fn from_fabric(v: &serde_json::Value) -> ModMetadata {
  let mut dependencies = Vec::new();
  for (key, kind) in [("depends", "required"), ("recommends", "optional"), ("breaks", "breaks")] {
    for (id, range) in v[key].as_object().into_iter().flatten() {
      dependencies.push(ModDependency { mod_id: id.clone(), range: range_text(range), kind: kind.into() });
    }
  }
  let mod_id = text_of(&v["id"]);
  ModMetadata {
    name: text_of(&v["name"]).or_else(|| mod_id.clone()),
    mod_id,
    version: text_of(&v["version"]),
    loader: Some("fabric".into()),
    description: text_of(&v["description"]),
    authors: people(&v["authors"]),
    homepage: text_of(&v["contact"]["homepage"]).or_else(|| text_of(&v["contact"]["sources"])),
    license: text_of(&v["license"]).or_else(|| text_of(&v["license"][0])),
    dependencies,
    provides: v["provides"].as_array().into_iter().flatten().filter_map(text_of).collect(),
    side: text_of(&v["environment"]).filter(|s| s == "client" || s == "server"),
    icon: None,
  }
}

fn from_quilt(v: &serde_json::Value) -> ModMetadata {
  let q = &v["quilt_loader"];
  let meta = &q["metadata"];
  let mod_id = text_of(&q["id"]);
  let mut dependencies = Vec::new();
  for (key, kind) in [("depends", "required"), ("breaks", "breaks")] {
    for d in q[key].as_array().into_iter().flatten() {
      let id = text_of(d).or_else(|| text_of(&d["id"]));
      let Some(id) = id else { continue };
      let optional = d["optional"].as_bool() == Some(true) && kind == "required";
      dependencies.push(ModDependency {
        // Quilt permite `grupo:mod`.
        mod_id: id.rsplit(':').next().unwrap_or(&id).to_string(),
        range: range_text(&d["versions"]),
        kind: if optional { "optional" } else { kind }.into(),
      });
    }
  }
  ModMetadata {
    name: text_of(&meta["name"]).or_else(|| mod_id.clone()),
    mod_id,
    version: text_of(&q["version"]),
    loader: Some("quilt".into()),
    description: text_of(&meta["description"]),
    authors: people(&meta["contributors"]),
    homepage: text_of(&meta["contact"]["homepage"]),
    license: text_of(&meta["license"]),
    dependencies,
    provides: q["provides"]
      .as_array()
      .into_iter()
      .flatten()
      .filter_map(|p| text_of(p).or_else(|| text_of(&p["id"])))
      .collect(),
    side: text_of(&v["minecraft"]["environment"]).filter(|s| s == "client" || s == "server"),
    icon: None,
  }
}

fn from_forge(doc: &toml::Table, loader: &str, jar_version: Option<String>) -> Option<ModMetadata> {
  let mods = doc.get("mods")?.as_array()?;
  let first = mods.first()?.as_table()?;
  let text = |t: &toml::Table, k: &str| {
    t.get(k).and_then(|v| v.as_str()).map(|s| s.trim().to_string()).filter(|s| !s.is_empty())
  };
  let mod_id = text(first, "modId");
  // `${file.jarVersion}` lo rellena Forge al cargar con la versión del manifiesto.
  let version = text(first, "version").and_then(|v| if v.contains("${") { jar_version.clone() } else { Some(v) });
  let mut dependencies = Vec::new();
  if let Some(id) = &mod_id {
    let own = doc.get("dependencies").and_then(|d| d.as_table()).and_then(|d| d.get(id)).and_then(|d| d.as_array());
    for d in own.into_iter().flatten().filter_map(|d| d.as_table()) {
      let Some(dep) = text(d, "modId") else { continue };
      // Lo que solo pide en un servidor no hace falta para jugar.
      if text(d, "side").is_some_and(|s| s.eq_ignore_ascii_case("server")) {
        continue;
      }
      let kind = match (text(d, "type").as_deref(), d.get("mandatory").and_then(|m| m.as_bool())) {
        (Some("required"), _) => "required",
        (Some("incompatible"), _) => "breaks",
        (Some(_), _) | (None, Some(false)) => "optional",
        (None, _) => "required",
      };
      dependencies.push(ModDependency {
        mod_id: dep,
        range: text(d, "versionRange").filter(|r| r != "*"),
        kind: kind.into(),
      });
    }
  }
  Some(ModMetadata {
    name: text(first, "displayName").or_else(|| mod_id.clone()),
    mod_id,
    version,
    loader: Some(loader.into()),
    description: text(first, "description"),
    authors: text(first, "authors").or_else(|| text(doc, "authors")).map(|a| split_authors(&a)).unwrap_or_default(),
    homepage: text(first, "displayURL").or_else(|| text(doc, "displayURL")),
    license: text(doc, "license"),
    dependencies,
    provides: mods.iter().skip(1).filter_map(|m| text(m.as_table()?, "modId")).collect(),
    side: (doc.get("clientSideOnly").and_then(|v| v.as_bool()) == Some(true)).then(|| "client".into()),
    icon: None,
  })
}

/// Forge hasta 1.12.2: `mcmod.info` es una lista o `{ "modList": [...] }`.
fn from_mcmod_info(v: &serde_json::Value) -> Option<ModMetadata> {
  let list = v.as_array().or_else(|| v["modList"].as_array())?;
  let m = list.first()?;
  let mod_id = text_of(&m["modid"]);
  Some(ModMetadata {
    name: text_of(&m["name"]).or_else(|| mod_id.clone()),
    mod_id,
    version: text_of(&m["version"]).filter(|s| !s.contains('$') && !s.contains('@')),
    loader: Some("forge".into()),
    description: text_of(&m["description"]),
    authors: people(&m["authorList"]),
    homepage: text_of(&m["url"]),
    provides: list.iter().skip(1).filter_map(|m| text_of(&m["modid"])).collect(),
    ..Default::default()
  })
}

fn manifest_version<R: Read + Seek>(zip: &mut Zip<R>) -> Option<String> {
  let text = read_text(zip, "META-INF/MANIFEST.MF")?;
  text
    .lines()
    .find_map(|l| l.strip_prefix("Implementation-Version:"))
    .map(|v| v.trim().to_string())
    .filter(|v| !v.is_empty())
}

fn png_data_url(raw: Vec<u8>) -> Option<String> {
  raw.starts_with(b"\x89PNG").then(|| format!("data:image/png;base64,{}", STANDARD.encode(raw)))
}

/// Lee un jar abierto. `depth` limita los jars incluidos dentro de otros.
pub fn parse_zip<R: Read + Seek>(zip: &mut Zip<R>, with_icon: bool, depth: u8) -> ModMetadata {
  let mut icon_path = None;
  let mut nested: Vec<String> = Vec::new();
  let mut meta = None;

  if let Some(v) = read_text(zip, "fabric.mod.json").and_then(|t| lenient_json(&t)) {
    icon_path = text_of(&v["icon"]).or_else(|| v["icon"].as_object().and_then(|o| o.values().last()).and_then(text_of));
    nested.extend(v["jars"].as_array().into_iter().flatten().filter_map(|j| text_of(&j["file"])));
    meta = Some(from_fabric(&v));
  }
  if meta.is_none() {
    if let Some(v) = read_text(zip, "quilt.mod.json").and_then(|t| lenient_json(&t)) {
      let icon = &v["quilt_loader"]["metadata"]["icon"];
      icon_path = text_of(icon).or_else(|| icon.as_object().and_then(|o| o.values().last()).and_then(text_of));
      nested.extend(v["quilt_loader"]["jars"].as_array().into_iter().flatten().filter_map(text_of));
      meta = Some(from_quilt(&v));
    }
  }
  for (entry, loader) in [("META-INF/neoforge.mods.toml", "neoforge"), ("META-INF/mods.toml", "forge")] {
    if meta.is_some() {
      break;
    }
    let Some(doc) = read_text(zip, entry).and_then(|t| t.parse::<toml::Table>().ok()) else { continue };
    let jar_version = manifest_version(zip);
    meta = from_forge(&doc, loader, jar_version);
    icon_path = doc
      .get("mods")
      .and_then(|m| m.get(0))
      .and_then(|m| m.get("logoFile"))
      .or_else(|| doc.get("logoFile"))
      .and_then(|l| l.as_str())
      .map(String::from);
  }
  if meta.is_none() {
    if let Some(v) = read_text(zip, "mcmod.info").and_then(|t| lenient_json(&t)) {
      meta = from_mcmod_info(&v);
    }
  }
  if let Some(v) = read_text(zip, "META-INF/jarjar/metadata.json").and_then(|t| lenient_json(&t)) {
    nested.extend(v["jars"].as_array().into_iter().flatten().filter_map(|j| text_of(&j["path"])));
  }

  let mut meta = meta.unwrap_or_default();
  if depth > 0 {
    for path in nested {
      let Some(raw) = read_entry(zip, &path, MAX_NESTED) else { continue };
      let Ok(mut inner) = zip::ZipArchive::new(Cursor::new(raw)) else { continue };
      let inner = parse_zip(&mut inner, false, depth - 1);
      meta.provides.extend(inner.mod_id);
      meta.provides.extend(inner.provides);
    }
  }
  meta.provides.sort();
  meta.provides.dedup();
  if with_icon {
    meta.icon = icon_path
      .and_then(|p| read_entry(zip, p.trim_start_matches(['.', '/']), MAX_ICON))
      .and_then(png_data_url);
  }
  meta
}

pub fn parse(jar: &Path) -> ModMetadata {
  read(jar, true).unwrap_or_default()
}

fn read(jar: &Path, with_icon: bool) -> Option<ModMetadata> {
  let file = std::fs::File::open(jar).ok()?;
  let mut zip = zip::ZipArchive::new(std::io::BufReader::new(file)).ok()?;
  Some(parse_zip(&mut zip, with_icon, 3))
}

// ─── Revisión ────────────────────────────────────────────────────────────────

#[derive(Debug, Clone, Serialize, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct ModProblem {
  /// `error` impide arrancar; `warning` puede dar fallos.
  pub severity: String,
  /// `corrupt`, `loader`, `minecraft`, `missing`, `version`, `conflict`, `duplicate` o `server`.
  pub kind: String,
  pub file_name: String,
  pub mod_name: String,
  pub message: String,
  /// Identificador del mod que falta o con el que choca.
  pub other_id: Option<String>,
}

struct Loaded {
  file: String,
  meta: ModMetadata,
}

impl Loaded {
  fn name(&self) -> String {
    self.meta.name.clone().unwrap_or_else(|| self.file.clone())
  }
}

/// Identificadores que no son mods de la carpeta: el juego, Java y los propios loaders.
fn is_platform(id: &str) -> bool {
  matches!(
    id,
    "minecraft" | "java" | "forge" | "neoforge" | "fabricloader" | "fabric-loader" | "quilt_loader" | "fml" | "mcp"
      | "javafml" | "lowcodefml" | "mixinextras"
  )
}

fn loader_ok(mod_loader: &str, instance_loader: &str, minecraft: &str) -> bool {
  match (mod_loader, instance_loader) {
    (a, b) if a == b => true,
    // NeoForge nació compatible con Forge y dejó de serlo en 1.20.2.
    ("forge", "neoforge") => modver::compare(minecraft, "1.20.2").is_lt(),
    // Sin saber qué loader es, no se acusa a nadie.
    (_, "custom") => true,
    _ => false,
  }
}

fn loader_name(id: &str) -> &str {
  match id {
    "fabric" => "Fabric",
    "quilt" => "Quilt",
    "forge" => "Forge",
    "neoforge" => "NeoForge",
    "vanilla" => "Vanilla",
    other => other,
  }
}

/// Lee muchos `.jar` a la vez; `None` si el archivo está dañado.
pub fn read_all(files: &[PathBuf]) -> Vec<(PathBuf, Option<ModMetadata>)> {
  let workers = std::thread::available_parallelism().map(|n| n.get()).unwrap_or(2).clamp(1, 8);
  let size = files.len().div_ceil(workers).max(1);
  std::thread::scope(|s| {
    let jobs: Vec<_> = files.chunks(size).map(|part| s.spawn(move || part.iter().map(|p| (p.clone(), read(p, false))).collect::<Vec<_>>())).collect();
    jobs.into_iter().flat_map(|j| j.join().unwrap_or_default()).collect()
  })
}

/// Mods activos de una carpeta, por orden alfabético.
pub fn scan(mods_dir: &Path) -> Vec<(String, Option<ModMetadata>)> {
  let mut files: Vec<PathBuf> = std::fs::read_dir(mods_dir)
    .into_iter()
    .flatten()
    .flatten()
    .map(|e| e.path())
    .filter(|p| p.is_file() && p.extension().is_some_and(|e| e.eq_ignore_ascii_case("jar")))
    .collect();
  files.sort();
  read_all(&files).into_iter().map(|(p, m)| (p.file_name().unwrap_or_default().to_string_lossy().to_string(), m)).collect()
}

/// Revisa los mods activos de una carpeta.
pub fn check(mods_dir: &Path, loader: &str, minecraft: &str) -> Vec<ModProblem> {
  let mut problems = Vec::new();
  let mut loaded = Vec::new();
  for (file, meta) in scan(mods_dir) {
    match meta {
      Some(meta) => loaded.push(Loaded { file, meta }),
      None => problems.push(ModProblem {
        severity: "error".into(),
        kind: "corrupt".into(),
        mod_name: file.clone(),
        file_name: file,
        message: "El archivo está dañado o incompleto. Descárgalo de nuevo.".into(),
        other_id: None,
      }),
    }
  }
  problems.extend(check_loaded(&loaded, loader, minecraft));
  problems.sort_by(|a, b| (&a.severity, a.mod_name.to_lowercase()).cmp(&(&b.severity, b.mod_name.to_lowercase())));
  problems
}

fn check_loaded(mods: &[Loaded], loader: &str, minecraft: &str) -> Vec<ModProblem> {
  let mut out = Vec::new();
  let mut by_id: HashMap<&str, &Loaded> = HashMap::new();
  let mut present: HashSet<&str> = HashSet::new();
  let mut add = |severity: &str, kind: &str, m: &Loaded, message: String, other: Option<&str>| {
    out.push(ModProblem {
      severity: severity.into(),
      kind: kind.into(),
      file_name: m.file.clone(),
      mod_name: m.name(),
      message,
      other_id: other.map(String::from),
    });
  };
  for m in mods {
    present.extend(m.meta.provides.iter().map(String::as_str));
    if let Some(id) = &m.meta.mod_id {
      present.insert(id);
      if let Some(first) = by_id.get(id.as_str()) {
        // Fabric carga el más nuevo y sigue; Forge y NeoForge no arrancan.
        let severity = if matches!(loader, "fabric" | "quilt") { "warning" } else { "error" };
        let text = format!("Está repetido: también tienes «{}». Deja solo uno.", first.file);
        add(severity, "duplicate", m, text, Some(id));
      } else {
        by_id.insert(id, m);
      }
    }
  }
  for m in mods {
    let Some(mod_loader) = m.meta.loader.as_deref() else { continue };
    if !loader_ok(mod_loader, loader, minecraft) {
      let text = format!("Es para {} y esta instancia usa {}.", loader_name(mod_loader), loader_name(loader));
      add("error", "loader", m, text, None);
      // Sus dependencias son de otro loader: avisar de ellas solo confundiría.
      continue;
    }
    if m.meta.side.as_deref() == Some("server") {
      add("warning", "server", m, "Es solo para servidores: aquí no hace nada.".into(), None);
    }
    for d in &m.meta.dependencies {
      let id = d.mod_id.as_str();
      let matches = |version: &str| match &d.range {
        Some(r) => modver::matches(r, version),
        None => true,
      };
      let range = d.range.as_deref().map(modver::describe).unwrap_or_default();
      if id == "minecraft" {
        if d.kind == "required" && !matches(minecraft) {
          let text = format!("Pide Minecraft {range} y esta instancia es {minecraft}.");
          add("error", "minecraft", m, text, None);
        }
        continue;
      }
      if is_platform(id) {
        continue;
      }
      let other = by_id.get(id);
      let version = other.and_then(|o| o.meta.version.as_deref());
      match d.kind.as_str() {
        "required" if !present.contains(id) => {
          let suffix = if range.is_empty() { String::new() } else { format!(" ({range})") };
          add("error", "missing", m, format!("Le falta «{id}»{suffix}."), Some(id));
        }
        "required" => {
          if let Some(v) = version.filter(|v| !matches(v)) {
            add("warning", "version", m, format!("Pide «{id}» {range} y tienes la {v}."), Some(id));
          }
        }
        "breaks" => {
          if let (Some(o), Some(v)) = (other, version) {
            if matches(v) {
              add("error", "conflict", m, format!("Es incompatible con «{}» {v}.", o.name()), Some(id));
            }
          }
        }
        _ => {}
      }
    }
  }
  out
}

#[cfg(test)]
mod tests {
  use super::*;
  use std::io::Write;

  fn jar(files: &[(&str, &[u8])]) -> Vec<u8> {
    let mut w = zip::ZipWriter::new(Cursor::new(Vec::new()));
    for (name, data) in files {
      w.start_file(*name, zip::write::SimpleFileOptions::default()).unwrap();
      w.write_all(data).unwrap();
    }
    w.finish().unwrap().into_inner()
  }

  fn parse_bytes(raw: Vec<u8>) -> ModMetadata {
    parse_zip(&mut zip::ZipArchive::new(Cursor::new(raw)).unwrap(), true, 3)
  }

  #[test]
  fn fabric_with_nested_jars_and_icon() {
    let inner = jar(&[("fabric.mod.json", br#"{"id":"fabric-api-base","version":"1"}"#)]);
    let outer = jar(&[
      (
        "fabric.mod.json",
        b"{\"id\":\"sodium\",\"name\":\"Sodium\",\"version\":\"0.6\",\"description\":\"linea\nrota\",\"icon\":\"assets/i.png\",
          \"authors\":[\"Ana\",{\"name\":\"Luis\"}],\"environment\":\"client\",\"jars\":[{\"file\":\"META-INF/jars/a.jar\"}],
          \"depends\":{\"minecraft\":[\"1.21\",\"1.21.1\"],\"java\":\"*\"}}",
      ),
      ("assets/i.png", b"\x89PNG..."),
      ("META-INF/jars/a.jar", &inner),
    ]);
    let m = parse_bytes(outer);
    assert_eq!(m.name.as_deref(), Some("Sodium"));
    assert_eq!(m.description.as_deref(), Some("linea\nrota"));
    assert_eq!(m.authors, ["Ana", "Luis"]);
    assert_eq!(m.provides, ["fabric-api-base"]);
    assert_eq!(m.side.as_deref(), Some("client"));
    assert!(m.icon.unwrap().starts_with("data:image/png;base64,"));
    let mc = m.dependencies.iter().find(|d| d.mod_id == "minecraft").unwrap();
    assert_eq!(mc.range.as_deref(), Some("1.21 || 1.21.1"));
  }

  #[test]
  fn forge_version_placeholder_comes_from_manifest() {
    let m = parse_bytes(jar(&[
      (
        "META-INF/mods.toml",
        b"license=\"MIT\"\n[[mods]]\nmodId=\"jei\" #x\nversion=\"${file.jarVersion}\"\ndisplayName=\"JEI\"\nauthors=\"a, b\"\n
          [[dependencies.jei]]\nmodId=\"forge\"\nmandatory=true\nversionRange=\"[47,)\"\n
          [[dependencies.jei]]\nmodId=\"patchouli\"\nmandatory=false\n",
      ),
      ("META-INF/MANIFEST.MF", b"Manifest-Version: 1.0\r\nImplementation-Version: 15.2.0\r\n"),
    ]));
    assert_eq!(m.version.as_deref(), Some("15.2.0"));
    assert_eq!(m.authors, ["a", "b"]);
    let kinds: Vec<&str> = m.dependencies.iter().map(|d| d.kind.as_str()).collect();
    assert_eq!(kinds, ["required", "optional"]);
  }

  #[test]
  fn quilt_and_legacy_forge() {
    let q = parse_bytes(jar(&[(
      "quilt.mod.json",
      br#"{"quilt_loader":{"id":"q","version":"2","metadata":{"name":"Q","contributors":{"Eva":"Owner"}},
          "depends":["quilt_loader",{"id":"g:qsl","versions":">=3"}]}}"#,
    )]));
    assert_eq!((q.name.as_deref(), q.loader.as_deref()), (Some("Q"), Some("quilt")));
    assert_eq!(q.authors, ["Eva"]);
    assert_eq!(q.dependencies[1].mod_id, "qsl");
    let old = parse_bytes(jar(&[("mcmod.info", br#"[{"modid":"nei","name":"NEI","version":"@VERSION@"}]"#)]));
    assert_eq!(old.name.as_deref(), Some("NEI"));
    assert_eq!(old.version, None);
    assert_eq!(parse_bytes(jar(&[("a.txt", b"")])).mod_id, None);
  }

  fn loaded(id: &str, version: &str, deps: &[(&str, Option<&str>, &str)]) -> Loaded {
    Loaded {
      file: format!("{id}-{version}.jar"),
      meta: ModMetadata {
        mod_id: Some(id.into()),
        name: Some(id.into()),
        version: Some(version.into()),
        loader: Some("fabric".into()),
        dependencies: deps
          .iter()
          .map(|(id, range, kind)| ModDependency {
            mod_id: (*id).into(),
            range: range.map(String::from),
            kind: (*kind).into(),
          })
          .collect(),
        ..Default::default()
      },
    }
  }

  fn kinds(mods: &[Loaded], loader: &str, mc: &str) -> Vec<String> {
    check_loaded(mods, loader, mc).into_iter().map(|p| p.kind).collect()
  }

  #[test]
  fn healthy_folder_has_no_problems() {
    let mut api = loaded("fabric-api", "0.100.0", &[]);
    api.meta.provides = vec!["fabric-rendering-v1".into()];
    let list = [
      api,
      loaded("a", "1", &[("fabric-api", Some(">=0.90"), "required"), ("minecraft", Some("~1.21.1"), "required")]),
      loaded("b", "1", &[("fabric-rendering-v1", None, "required"), ("modmenu", None, "optional")]),
    ];
    assert!(kinds(&list, "fabric", "1.21.4").is_empty());
  }

  #[test]
  fn finds_each_problem() {
    assert_eq!(kinds(&[loaded("a", "1", &[("lib", None, "required")])], "fabric", "1.21"), ["missing"]);
    assert_eq!(kinds(&[loaded("a", "1", &[("minecraft", Some("1.20.1"), "required")])], "fabric", "1.21"), ["minecraft"]);
    assert_eq!(kinds(&[loaded("a", "1", &[]), loaded("a", "2", &[])], "fabric", "1.21"), ["duplicate"]);
    assert_eq!(kinds(&[loaded("a", "1", &[("x", None, "required")])], "forge", "1.21"), ["loader"]);
    let clash = [loaded("a", "1", &[("b", Some("<2"), "breaks")]), loaded("b", "1.5", &[])];
    assert_eq!(kinds(&clash, "fabric", "1.21"), ["conflict"]);
    let old = [loaded("a", "1", &[("b", Some(">=2"), "required")]), loaded("b", "1.5", &[])];
    assert_eq!(kinds(&old, "fabric", "1.21"), ["version"]);
  }

  #[test]
  fn old_neoforge_accepts_forge_mods() {
    assert!(loader_ok("forge", "neoforge", "1.20.1"));
    assert!(!loader_ok("forge", "neoforge", "1.21.1"));
    assert!(!loader_ok("quilt", "fabric", "1.21.1"));
    assert!(!loader_ok("fabric", "vanilla", "1.21.1"));
  }

  #[test]
  fn corrupt_files_are_reported() {
    let dir = std::env::temp_dir().join(format!("metta-doc-{}", uuid::Uuid::new_v4()));
    std::fs::create_dir_all(&dir).unwrap();
    std::fs::write(dir.join("roto.jar"), b"<html>").unwrap();
    std::fs::write(dir.join("apagado.jar.disabled"), b"x").unwrap();
    let found = check(&dir, "fabric", "1.21");
    assert_eq!(found.len(), 1);
    assert_eq!(found[0].kind, "corrupt");
    std::fs::remove_dir_all(dir).unwrap();
  }
}
