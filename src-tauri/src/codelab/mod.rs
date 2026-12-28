//! Laboratorio: cambios sobre el código de Minecraft.
//!
//! El juego original nunca se toca. Los cambios se guardan como una receta en la
//! instancia (`.metta-code.json`) y, al jugar, se aplican sobre una copia. Quitar
//! la receta deja el juego como estaba.

pub mod catalogue;
pub mod classfile;
pub mod mappings;
pub mod readable;

use classfile::{ClassFile, Value};
use mappings::{simple, Mappings};
use readable::{Line, Names};
use serde::{Deserialize, Serialize};
use sha1::{Digest, Sha1};
use std::collections::{BTreeMap, HashMap, HashSet, VecDeque};
use std::io::{BufReader, Read, Write};
use std::path::{Path, PathBuf};
use std::sync::{Arc, Mutex};

type Res<T> = Result<T, String>;
type Jar = zip::ZipArchive<BufReader<std::fs::File>>;

pub const RECIPE_FILE: &str = ".metta-code.json";
const MAX_LINES: usize = 3000;

// ─── Receta ──────────────────────────────────────────────────────────────────

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq)]
#[serde(tag = "kind", rename_all = "camelCase")]
pub enum Change {
  /// Cambia el valor número `index` que escribe el método.
  Constant { index: usize, original: Value, value: Value },
  /// El método devuelve siempre lo mismo; sin valor, no hace nada.
  Result { value: Option<Value> },
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct Edit {
  /// Ajuste del que procede, o `manual`.
  pub source: String,
  pub class: String,
  pub method: String,
  pub signature: String,
  /// Nombre para enseñarlo, si viene de una lista: «Piedra: dureza».
  #[serde(default, skip_serializing_if = "Option::is_none")]
  pub label: Option<String>,
  pub change: Change,
}

#[derive(Debug, Clone, Serialize, Deserialize, Default)]
#[serde(rename_all = "camelCase", default)]
pub struct Recipe {
  pub enabled: bool,
  pub version: String,
  /// Valores elegidos en los ajustes listos, para volver a mostrarlos.
  pub tweaks: BTreeMap<String, serde_json::Value>,
  pub edits: Vec<Edit>,
}

pub fn read_recipe(instance: &Path) -> Res<Recipe> {
  match std::fs::read(instance.join(RECIPE_FILE)) {
    Ok(raw) => serde_json::from_slice(&raw).map_err(|_| "La receta de cambios de esta instancia está dañada.".into()),
    Err(e) if e.kind() == std::io::ErrorKind::NotFound => Ok(Recipe { enabled: true, ..Default::default() }),
    Err(e) => Err(e.to_string()),
  }
}

pub fn write_recipe(instance: &Path, recipe: &Recipe) -> Res<()> {
  let raw = serde_json::to_vec_pretty(recipe).map_err(|e| e.to_string())?;
  crate::paths::write_atomic(&instance.join(RECIPE_FILE), &raw)
}

// ─── Consulta del código ─────────────────────────────────────────────────────

pub struct Lab {
  jar: Mutex<Jar>,
  map: Mappings,
  parents: Mutex<HashMap<String, Vec<String>>>,
}

#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct ClassHit {
  pub name: String,
  /// Métodos que coinciden con la búsqueda.
  pub methods: Vec<String>,
}

#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct MethodSummary {
  pub name: String,
  pub signature: String,
  /// `int`, `boolean`, `void`… para saber qué resultado fijo admite.
  pub returns: String,
  pub constants: usize,
  pub has_code: bool,
}

#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct ClassView {
  pub name: String,
  pub parent: Option<String>,
  pub fields: Vec<String>,
  pub methods: Vec<MethodSummary>,
}

#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct MethodView {
  pub lines: Vec<Line>,
  pub constants: Vec<Value>,
  pub truncated: bool,
}

/// Dónde está lo que cambia un ajuste listo.
#[derive(Debug, Clone, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct Target {
  pub class: String,
  pub method: String,
  /// Solo hace falta si hay varios métodos con el mismo nombre.
  pub signature: Option<String>,
  /// Valor original que se busca; sin él, se cambia el resultado del método.
  pub find: Option<Value>,
  /// Si el valor se repite, cuál de ellos (empezando en 0).
  #[serde(default)]
  pub nth: usize,
}

#[derive(Debug, Serialize, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct Found {
  /// Dónde está de verdad: entre versiones, las clases cambian de carpeta.
  pub class: String,
  pub signature: String,
  pub index: Option<usize>,
}

impl Names for Lab {
  fn class(&self, obf: &str) -> String {
    self.map.class(obf)
  }
  fn method(&self, class: &str, name: &str, desc: &str) -> String {
    self.inherited(class, |c| self.map.method(c, name, desc).map(String::from)).unwrap_or_else(|| name.into())
  }
  fn field(&self, class: &str, name: &str) -> String {
    self.inherited(class, |c| self.map.by_obf(c)?.fields.get(name).cloned()).unwrap_or_else(|| name.into())
  }
}

fn open_jar(path: &Path) -> Res<Jar> {
  let file = std::fs::File::open(path).map_err(|e| format!("No se puede abrir el juego: {e}"))?;
  zip::ZipArchive::new(BufReader::new(file)).map_err(|e| format!("El archivo del juego está dañado: {e}"))
}

impl Lab {
  pub fn open(jar: &Path, names: Option<&Path>) -> Res<Self> {
    let jar = open_jar(jar)?;
    let map = match names {
      Some(path) => Mappings::parse(&std::fs::read_to_string(path).map_err(|e| format!("No se pueden leer los nombres: {e}"))?),
      None => Mappings::plain(jar.file_names().filter_map(|n| n.strip_suffix(".class")).map(String::from)),
    };
    if map.by_name("net.minecraft.client.Minecraft").is_none() {
      return Err("No se reconoce el código de esta versión de Minecraft.".into());
    }
    Ok(Self { jar: Mutex::new(jar), map, parents: Mutex::default() })
  }

  fn load(&self, obf: &str) -> Res<ClassFile> {
    let mut jar = self.jar.lock().map_err(|e| e.to_string())?;
    let mut entry = jar.by_name(&format!("{obf}.class")).map_err(|_| "Esa clase no está en esta versión.".to_string())?;
    let mut raw = Vec::new();
    entry.read_to_end(&mut raw).map_err(|e| e.to_string())?;
    ClassFile::parse(&raw)
  }

  fn load_named(&self, name: &str) -> Res<ClassFile> {
    self.load(&self.map.by_name(name).ok_or("Esa clase no está en esta versión.")?.obf)
  }

  /// Busca en la clase y en las que hereda: el código cita a veces a la hija.
  fn inherited<T>(&self, class: &str, look: impl Fn(&str) -> Option<T>) -> Option<T> {
    let mut queue = VecDeque::from([class.to_string()]);
    let mut seen = HashSet::new();
    while let Some(c) = queue.pop_front() {
      if self.map.by_obf(&c).is_none() || !seen.insert(c.clone()) {
        continue;
      }
      if let Some(found) = look(&c) {
        return Some(found);
      }
      let known = self.parents.lock().ok()?.get(&c).cloned();
      let parents = known.unwrap_or_else(|| {
        let list = self.load(&c).map(|f| f.parents()).unwrap_or_default();
        if let Ok(mut cache) = self.parents.lock() {
          cache.insert(c.clone(), list.clone());
        }
        list
      });
      queue.extend(parents);
    }
    None
  }

  /// Clases por nombre, y las que tienen un método que se llame así.
  pub fn search(&self, query: &str, limit: usize) -> Vec<ClassHit> {
    let q = query.trim().to_lowercase();
    if q.len() < 2 {
      return Vec::new();
    }
    let mut hits: Vec<(u32, ClassHit)> = Vec::new();
    for c in &self.map.classes {
      if !c.name.starts_with("net.minecraft.") && !c.name.starts_with("com.mojang.") {
        continue;
      }
      let own = simple(&c.name).to_lowercase();
      let mut methods: Vec<String> =
        c.methods.iter().filter(|m| m.name.to_lowercase().contains(&q) && !m.name.contains('$')).map(|m| m.name.clone()).collect();
      methods.sort();
      methods.dedup();
      let rank = if own == q {
        0
      } else if own.starts_with(&q) {
        10
      } else if own.contains(&q) {
        20
      } else if methods.iter().any(|m| m.to_lowercase() == q) {
        30
      } else if !methods.is_empty() {
        40
      } else {
        continue;
      };
      methods.truncate(6);
      hits.push((rank * 1000 + c.name.len() as u32, ClassHit { name: c.name.clone(), methods }));
    }
    hits.sort_by(|a, b| a.0.cmp(&b.0).then_with(|| a.1.name.cmp(&b.1.name)));
    hits.into_iter().take(limit).map(|(_, h)| h).collect()
  }

  fn describe(&self, class: &ClassFile, at: usize) -> (String, String, String) {
    let m = &class.methods[at];
    let (name, desc) = (class.utf8(m.name), class.utf8(m.desc));
    let (args, returns) = self.map.signature(&desc);
    let real = match name.as_str() {
      "<init>" | "<clinit>" => name.clone(),
      _ => self.method(&class.name(), &name, &desc),
    };
    (real, args.join(", "), returns)
  }

  pub fn class_view(&self, name: &str) -> Res<ClassView> {
    let class = self.load_named(name)?;
    let own = class.name();
    let fields = class.fields.iter().map(|f| self.field(&own, &class.utf8(f.name))).collect();
    let methods = (0..class.methods.len())
      // Los puentes que genera el compilador solo llaman al método de verdad.
      .filter(|i| class.methods[*i].access & 0x1040 == 0)
      .map(|i| {
        let (name, signature, returns) = self.describe(&class, i);
        let code = class.code(i);
        MethodSummary {
          name,
          signature,
          returns,
          constants: code.as_ref().map_or(0, |c| class.constants(c).len()),
          has_code: code.is_some(),
        }
      })
      .collect();
    let parent = class.parents().first().map(|p| self.map.class(p)).filter(|p| p != "java.lang.Object");
    Ok(ClassView { name: name.into(), parent, fields, methods })
  }

  fn find_method(&self, class: &ClassFile, name: &str, signature: Option<&str>) -> Option<usize> {
    (0..class.methods.len()).find(|i| {
      let (n, s, _) = self.describe(class, *i);
      n == name && signature.is_none_or(|want| want == s) && class.methods[*i].access & 0x1040 == 0
    })
  }

  pub fn method_view(&self, class: &str, method: &str, signature: &str) -> Res<MethodView> {
    let class = self.load_named(class)?;
    let at = self.find_method(&class, method, Some(signature)).ok_or("Ese método no está en esta versión.")?;
    let code = class.code(at).ok_or("Ese método no tiene código propio.")?;
    let mut lines = readable::lines(&class, at, &code, self);
    let truncated = lines.len() > MAX_LINES;
    lines.truncate(MAX_LINES);
    Ok(MethodView { lines, constants: class.constants(&code).into_iter().map(|(_, v)| v).collect(), truncated })
  }

  fn probe_one(&self, class: &ClassFile, t: &Target) -> Option<Found> {
    // Con nombres repetidos vale el primero que contenga el valor.
    (0..class.methods.len()).filter(|i| class.methods[*i].access & 0x1040 == 0).find_map(|i| {
      let (name, signature, _) = self.describe(class, i);
      if name != t.method || t.signature.as_ref().is_some_and(|s| *s != signature) {
        return None;
      }
      let code = class.code(i)?;
      let index = match &t.find {
        None => None,
        Some(v) => {
          let same = class.constants(&code).into_iter().enumerate().filter(|(_, (_, c))| c == v);
          Some(same.map(|(n, _)| n).nth(t.nth)?)
        }
      };
      Some(Found { class: self.class(&class.name()), signature, index })
    })
  }

  /// Comprueba qué ajustes encajan con esta versión.
  pub fn probe(&self, targets: &[Target]) -> Vec<Option<Found>> {
    let mut cache: HashMap<&str, Option<ClassFile>> = HashMap::new();
    targets
      .iter()
      .map(|t| {
        let class = cache.entry(&t.class).or_insert_with(|| self.load(&self.map.by_name_anywhere(&t.class)?.obf).ok());
        self.probe_one(class.as_ref()?, t)
      })
      .collect()
  }

  /// Clases ya modificadas: archivo dentro del juego → contenido nuevo.
  pub fn patch(&self, edits: &[Edit]) -> Res<BTreeMap<String, Vec<u8>>> {
    let mut by_class: BTreeMap<&str, Vec<&Edit>> = BTreeMap::new();
    for e in edits {
      by_class.entry(&e.class).or_default().push(e);
    }
    let mut out = BTreeMap::new();
    for (name, list) in by_class {
      let mut class = self.load_named(name).map_err(|e| format!("{}: {e}", simple(name)))?;
      let mut constants: BTreeMap<usize, BTreeMap<usize, Value>> = BTreeMap::new();
      let mut results: BTreeMap<usize, Option<Value>> = BTreeMap::new();
      for e in list {
        let place = format!("{}.{}", simple(name), e.method);
        let at = self
          .find_method(&class, &e.method, Some(&e.signature))
          .ok_or_else(|| format!("{place} ya no existe en esta versión. Revisa ese cambio en el Laboratorio."))?;
        match &e.change {
          Change::Result { value } => {
            // «No hacer nada» en una función que cuenta lo que ha hecho: cero.
            let counts = value.is_none() && self.describe(&class, at).2 == "int";
            results.insert(at, if counts { Some(Value::Int(0)) } else { value.clone() });
          }
          Change::Constant { index, original, value } => {
            let code = class.code(at).ok_or_else(|| format!("{place} no tiene código propio."))?;
            if class.constants(&code).get(*index).map(|(_, v)| v) != Some(original) {
              return Err(format!("{place} cambió en esta versión. Revisa ese cambio en el Laboratorio."));
            }
            constants.entry(at).or_default().insert(*index, value.clone());
          }
        }
      }
      let fail = |e: String| format!("{}: {e}", simple(name));
      for (at, changes) in constants {
        // Un resultado fijo manda: el resto del método ya no se ejecuta.
        if !results.contains_key(&at) {
          class.set_constants(at, &changes).map_err(fail)?;
        }
      }
      for (at, value) in results {
        class.set_return(at, value.as_ref()).map_err(fail)?;
      }
      out.insert(format!("{}.class", class.name()), class.write());
    }
    Ok(out)
  }
}

// ─── Copia del juego con los cambios ─────────────────────────────────────────

fn is_signature(name: &str) -> bool {
  name.strip_prefix("META-INF/").is_some_and(|n| [".SF", ".RSA", ".DSA", ".EC"].iter().any(|x| n.to_uppercase().ends_with(x)))
}

/// Copia el juego cambiando algunas clases. Se quitan las firmas: Java rechaza
/// una clase firmada que no coincide con su firma.
pub fn write_jar(source: &Path, dest: &Path, classes: &BTreeMap<String, Vec<u8>>) -> Res<()> {
  let mut jar = open_jar(source)?;
  let parent = dest.parent().ok_or("Ruta no válida.")?;
  std::fs::create_dir_all(parent).map_err(|e| e.to_string())?;
  let part = dest.with_extension("part");
  let build = |jar: &mut Jar| -> zip::result::ZipResult<()> {
    let mut out = zip::ZipWriter::new(std::io::BufWriter::new(std::fs::File::create(&part)?));
    let options = zip::write::SimpleFileOptions::default().compression_method(zip::CompressionMethod::Deflated);
    for i in 0..jar.len() {
      let name = jar.by_index_raw(i)?.name().to_string();
      if is_signature(&name) {
        continue;
      }
      if let Some(data) = classes.get(&name) {
        out.start_file(name, options)?;
        out.write_all(data)?;
      } else if name == "META-INF/MANIFEST.MF" {
        let mut text = String::new();
        jar.by_index(i)?.read_to_string(&mut text)?;
        // La primera sección describe el juego; las demás son las huellas de cada archivo.
        let main = text.replace("\r\n", "\n");
        let main = main.split("\n\n").next().unwrap_or("Manifest-Version: 1.0");
        out.start_file(name, options)?;
        out.write_all(format!("{}\n\n", main.trim_end()).as_bytes())?;
      } else {
        out.raw_copy_file(jar.by_index_raw(i)?)?;
      }
    }
    out.finish()?.flush()?;
    Ok(())
  };
  let done = build(&mut jar).map_err(|e| format!("No se pudo preparar el juego modificado: {e}"));
  if done.is_err() {
    let _ = std::fs::remove_file(&part);
    return done;
  }
  std::fs::rename(&part, dest).map_err(|e| e.to_string())
}

#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Prepared {
  pub path: String,
  pub changes: usize,
}

/// Copias que se guardan para no rehacerlas en cada partida.
const KEEP: usize = 6;

fn prune(dir: &Path, keep: &Path) {
  let mut files: Vec<(std::time::SystemTime, PathBuf)> = std::fs::read_dir(dir)
    .into_iter()
    .flatten()
    .flatten()
    .filter(|e| e.path().extension().is_some_and(|x| x == "jar") && e.path() != keep)
    .filter_map(|e| Some((e.metadata().ok()?.modified().ok()?, e.path())))
    .collect();
  files.sort_by(|a, b| b.0.cmp(&a.0));
  for (_, path) in files.into_iter().skip(KEEP - 1) {
    // Si otra partida la está usando en Windows, no se deja borrar: no pasa nada.
    let _ = std::fs::remove_file(path);
  }
}

/// Fabric guarda su propia copia traducida del juego y no nota que cambió.
fn refresh_fabric(instance: &Path, key: &str) -> Res<()> {
  let dir = instance.join(".fabric");
  let mark = dir.join("metta-code");
  let before = std::fs::read_to_string(&mark).unwrap_or_default();
  if before == key {
    return Ok(());
  }
  match std::fs::remove_dir_all(dir.join("remappedJars")) {
    Err(e) if e.kind() != std::io::ErrorKind::NotFound => return Err(format!("No se pudo renovar la caché de Fabric: {e}")),
    _ => {}
  }
  if key.is_empty() {
    let _ = std::fs::remove_file(mark);
    return Ok(());
  }
  std::fs::create_dir_all(&dir).map_err(|e| e.to_string())?;
  std::fs::write(mark, key).map_err(|e| e.to_string())
}

/// Se llama antes de cada partida. `None`: se juega con el original.
pub fn prepare(root: &Path, instance: &Path, version: &str, loader: &str, jar: &Path) -> Res<Option<Prepared>> {
  let recipe = read_recipe(instance)?;
  let active = recipe.enabled && !recipe.edits.is_empty() && matches!(loader, "vanilla" | "fabric");
  if !active {
    refresh_fabric(instance, "")?;
    return Ok(None);
  }
  let mut hasher = Sha1::new();
  hasher.update(version);
  hasher.update(std::fs::metadata(jar).map_err(|e| e.to_string())?.len().to_le_bytes());
  hasher.update(serde_json::to_vec(&recipe.edits).map_err(|e| e.to_string())?);
  let key = hex::encode(hasher.finalize());
  let dir = root.join("shared/cache/code");
  let dest = dir.join(format!("{version}-{key}.jar"));
  if !dest.is_file() {
    let classes = lab(root, version)?.patch(&recipe.edits)?;
    write_jar(jar, &dest, &classes)?;
    prune(&dir, &dest);
  }
  refresh_fabric(instance, &key)?;
  Ok(Some(Prepared { path: dest.to_string_lossy().to_string(), changes: recipe.edits.len() }))
}

static OPEN: Mutex<Option<(PathBuf, Arc<Lab>)>> = Mutex::new(None);

/// Archivos de una versión: el juego y su lista de nombres.
pub fn files(root: &Path, version: &str) -> Res<(PathBuf, PathBuf)> {
  let dir = crate::paths::safe_relative(root, &format!("shared/versions/{version}"))?;
  Ok((dir.join(format!("{version}.jar")), dir.join("client_mappings.txt")))
}

/// Código de una versión, compartido entre consultas: leer los nombres tarda.
pub fn lab(root: &Path, version: &str) -> Res<Arc<Lab>> {
  let (jar, names) = files(root, version)?;
  let mut open = OPEN.lock().map_err(|e| e.to_string())?;
  if let Some((path, lab)) = open.as_ref() {
    if *path == jar {
      return Ok(lab.clone());
    }
  }
  let lab = Arc::new(Lab::open(&jar, names.is_file().then_some(names.as_path()))?);
  *open = Some((jar, lab.clone()));
  Ok(lab)
}

#[cfg(test)]
mod tests {
  use super::*;

  #[test]
  fn recipes_are_saved_per_instance() {
    let dir = std::env::temp_dir().join(format!("metta-lab-{}", uuid::Uuid::new_v4()));
    std::fs::create_dir_all(&dir).unwrap();
    assert!(read_recipe(&dir).unwrap().enabled);
    let edit = Edit {
      source: "manual".into(),
      class: "a.B".into(),
      method: "m".into(),
      signature: "int".into(),
      label: Some("Piedra: dureza".into()),
      change: Change::Constant { index: 2, original: Value::Float(0.42), value: Value::Float(0.6) },
    };
    let recipe = Recipe { enabled: true, version: "1.21".into(), edits: vec![edit], ..Default::default() };
    write_recipe(&dir, &recipe).unwrap();
    assert_eq!(read_recipe(&dir).unwrap().edits, recipe.edits);
    std::fs::write(dir.join(RECIPE_FILE), "{").unwrap();
    assert!(read_recipe(&dir).is_err());
    std::fs::remove_dir_all(dir).unwrap();
  }

  #[test]
  fn a_copy_drops_signatures_and_keeps_the_rest() {
    let dir = std::env::temp_dir().join(format!("metta-lab-{}", uuid::Uuid::new_v4()));
    std::fs::create_dir_all(&dir).unwrap();
    let source = dir.join("a.jar");
    let mut z = zip::ZipWriter::new(std::fs::File::create(&source).unwrap());
    let files = [
      ("META-INF/MANIFEST.MF", "Manifest-Version: 1.0\r\nMain-Class: M\r\n\r\nName: x.class\r\nSHA-256-Digest: abc\r\n"),
      ("META-INF/MOJANGCS.SF", "firma"),
      ("META-INF/MOJANGCS.RSA", "firma"),
      ("x.class", "viejo"),
      ("assets/y.txt", "igual"),
    ];
    for (name, body) in files {
      z.start_file(name, zip::write::SimpleFileOptions::default()).unwrap();
      z.write_all(body.as_bytes()).unwrap();
    }
    z.finish().unwrap();
    let dest = dir.join("out/b.jar");
    write_jar(&source, &dest, &BTreeMap::from([("x.class".into(), b"nuevo".to_vec())])).unwrap();
    let mut jar = open_jar(&dest).unwrap();
    assert_eq!(jar.len(), 3);
    let mut read = |n: &str| {
      let mut s = String::new();
      jar.by_name(n).unwrap().read_to_string(&mut s).unwrap();
      s
    };
    assert_eq!(read("META-INF/MANIFEST.MF"), "Manifest-Version: 1.0\nMain-Class: M\n\n");
    assert_eq!((read("x.class"), read("assets/y.txt")), ("nuevo".into(), "igual".into()));
    std::fs::remove_dir_all(dir).unwrap();
  }

  #[test]
  fn fabric_cache_is_renewed_only_when_the_recipe_changes() {
    let dir = std::env::temp_dir().join(format!("metta-lab-{}", uuid::Uuid::new_v4()));
    let cached = dir.join(".fabric/remappedJars/x");
    let make = || std::fs::create_dir_all(&cached).unwrap();
    make();
    refresh_fabric(&dir, "").unwrap();
    assert!(cached.is_dir());
    refresh_fabric(&dir, "k1").unwrap();
    assert!(!cached.exists());
    make();
    refresh_fabric(&dir, "k1").unwrap();
    assert!(cached.is_dir());
    refresh_fabric(&dir, "").unwrap();
    assert!(!cached.exists());
    std::fs::remove_dir_all(dir).unwrap();
  }

  /// Con el juego de verdad: `METTA_LAB_DIR` contiene `client.jar` y `names.txt`.
  /// `METTA_LAB_SHOW` es una lista `Clase.metodo` separada por comas.
  #[test]
  #[ignore]
  fn live_show_code() {
    let dir = PathBuf::from(std::env::var("METTA_LAB_DIR").unwrap());
    let names = dir.join("names.txt");
    let lab = Lab::open(&dir.join("client.jar"), names.is_file().then_some(names.as_path())).unwrap();
    for item in std::env::var("METTA_LAB_SHOW").unwrap().split(',') {
      let (class, method) = item.rsplit_once('.').unwrap();
      let Some(hit) = lab.search(class, 1).into_iter().next() else {
        println!("## {item}: no está");
        continue;
      };
      let view = lab.class_view(&hit.name).unwrap();
      if method == "*" {
        println!("## {} ({})", view.name, view.methods.iter().map(|m| format!("{}({})", m.name, m.signature)).collect::<Vec<_>>().join(" "));
        continue;
      }
      for m in view.methods.iter().filter(|m| m.name == method && m.has_code) {
        println!("## {}.{}({}) {}", view.name, m.name, m.signature, m.returns);
        for l in lab.method_view(&view.name, &m.name, &m.signature).unwrap().lines.iter().take(400) {
          let text: String = l.tokens.iter().map(|t| t.constant.map_or(t.text.clone(), |n| format!("⟦{n}:{}⟧", t.text))).collect();
          println!("  {:>4} {text}", l.label.as_deref().unwrap_or(""));
        }
      }
    }
  }

  /// Reescribe todo el juego sin cambiar nada y, aparte, tocando un valor en cada
  /// método, y deja los dos resultados en `METTA_LAB_DIR` para que Java los verifique.
  #[test]
  #[ignore]
  fn live_rewrite_everything() {
    let dir = PathBuf::from(std::env::var("METTA_LAB_DIR").unwrap());
    let mut jar = open_jar(&dir.join("client.jar")).unwrap();
    let names: Vec<String> = jar.file_names().filter(|n| n.ends_with(".class")).map(String::from).collect();
    let (mut same, mut changed, mut values) = (0, BTreeMap::new(), 0);
    for name in names {
      let mut raw = Vec::new();
      jar.by_name(&name).unwrap().read_to_end(&mut raw).unwrap();
      let mut class = ClassFile::parse(&raw).unwrap_or_else(|e| panic!("{name}: {e}"));
      assert!(class.write() == raw, "{name} cambia al reescribirla");
      same += 1;
      for at in 0..class.methods.len() {
        let Some(code) = class.code(at) else { continue };
        // Valores grandes: obligan a usar instrucciones más largas y mover los saltos.
        let edits: BTreeMap<usize, Value> = class
          .constants(&code)
          .into_iter()
          .enumerate()
          .filter_map(|(i, (_, v))| match v {
            Value::Float(_) => Some((i, Value::Float(123.25))),
            Value::Double(_) => Some((i, Value::Double(123.25))),
            _ => None,
          })
          .collect();
        if edits.is_empty() {
          continue;
        }
        values += edits.len();
        class.set_constants(at, &edits).unwrap_or_else(|e| panic!("{name}: {e}"));
      }
      let bytes = class.write();
      ClassFile::parse(&bytes).unwrap();
      if bytes != raw {
        changed.insert(name, bytes);
      }
    }
    println!("{same} clases idénticas; {} modificadas con {values} valores", changed.len());
    write_jar(&dir.join("client.jar"), &dir.join("patched.jar"), &changed).unwrap();
  }

  /// Aplica todo el catálogo de ajustes al juego real. Antes hay que volcarlo con
  /// `METTA_LAB_DIR=… npx vitest run tweaks`.
  #[test]
  #[ignore]
  fn live_catalogue() {
    #[derive(Deserialize)]
    struct Row {
      id: String,
      target: Target,
      values: Vec<Option<Value>>,
    }
    let dir = PathBuf::from(std::env::var("METTA_LAB_DIR").unwrap());
    let rows: Vec<Row> = serde_json::from_slice(&std::fs::read(dir.join("catalogue.json")).unwrap()).unwrap();
    let names = dir.join("names.txt");
    let lab = Lab::open(&dir.join("client.jar"), names.is_file().then_some(names.as_path())).unwrap();
    let found = lab.probe(&rows.iter().map(|r| r.target.clone()).collect::<Vec<_>>());
    let mut missing = 0;
    for (row, f) in rows.iter().zip(&found) {
      if f.is_none() {
        missing += 1;
        println!("NO ESTÁ {}: {}.{} {:?} nº {}", row.id, simple(&row.target.class), row.target.method, row.target.find, row.target.nth);
      }
    }
    for round in 0..2 {
      let edits: Vec<Edit> = rows
        .iter()
        .zip(&found)
        .filter_map(|(r, f)| {
          let f = f.as_ref()?;
          let value = r.values.get(round).or(r.values.last())?.clone();
          Some(Edit {
            source: r.id.clone(),
            class: f.class.clone(),
            method: r.target.method.clone(),
            signature: f.signature.clone(),
            label: None,
            change: match (f.index, &r.target.find) {
              (Some(index), Some(original)) => Change::Constant { index, original: original.clone(), value: value.unwrap() },
              _ => Change::Result { value },
            },
          })
        })
        .collect();
      let classes = lab.patch(&edits).unwrap_or_else(|_| {
        let bad: Vec<_> = edits.iter().filter_map(|e| lab.patch(std::slice::from_ref(e)).err().map(|x| format!("{} {:?}: {x}", e.source, e.change))).collect();
        panic!("no se pueden aplicar {bad:?}")
      });
      println!("{} cambios en {} clases", edits.len(), classes.len());
      write_jar(&dir.join("client.jar"), &dir.join(format!("catalogue{round}.jar")), &classes).unwrap();
    }
    // Solo los límites al máximo y los atributos sin tope: se juega con esta copia
    // en `scripts/lab-live.mjs`.
    let limits = ["cramming", "worldLimit", "heightLimit", "giveLimit", "renameLimit"];
    let mut edits: Vec<Edit> = rows
      .iter()
      .zip(&found)
      .filter(|(r, _)| limits.contains(&r.id.as_str()))
      .filter_map(|(r, f)| {
        let (f, original, value) = (f.as_ref()?, r.target.find.clone()?, r.values.last()?.clone()?);
        let change = Change::Constant { index: f.index?, original, value };
        Some(Edit { source: r.id.clone(), class: f.class.clone(), method: r.target.method.clone(), signature: f.signature.clone(), label: None, change })
      })
      .collect();
    edits.extend(lab.catalogue("attributes").into_iter().filter(|d| d.role == "max").map(|d| {
      let change = Change::Constant { index: d.index, original: d.value, value: Value::Double(1e12) };
      Edit { source: "manual".into(), class: d.class, method: d.method, signature: d.signature, label: None, change }
    }));
    println!("limites: {} cambios", edits.len());
    write_jar(&dir.join("client.jar"), &dir.join("limits.jar"), &lab.patch(&edits).unwrap()).unwrap();
    // Cada versión tiene los suyos: al preparar una se exige que estén todos.
    if std::env::var("METTA_LAB_STRICT").is_ok() {
      assert_eq!(missing, 0);
    }
  }
}
