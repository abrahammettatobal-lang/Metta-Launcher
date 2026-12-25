//! Editor de datos del mundo: `level.dat`, jugadores, mapas…
//!
//! No guarda nada a medias: la pantalla envía la lista de cambios, aquí se
//! aplican sobre el archivo y solo se escribe al guardar, con copia de lo anterior.

use crate::nbt::{Compound, Document, Tag};
use crate::{launcher_root_path, paths, players, resolve_under_launcher_root, AppState};
use serde::{Deserialize, Serialize};
use std::path::{Path, PathBuf};
use tauri::State;

type Result<T> = std::result::Result<T, String>;

const MAX_ROWS: usize = 2000;
const MAX_HITS: usize = 200;
const MAX_FILE: u64 = 32 * 1024 * 1024;
const KEEP_COPIES: usize = 15;
/// Las listas de números más largas se enseñan solo por su tamaño.
const MAX_ARRAY: usize = 512;

/// Un paso dentro del archivo: nombre de un dato o número en una lista.
#[derive(Debug, Clone, Serialize, Deserialize, PartialEq)]
#[serde(untagged)]
pub enum Step {
  At(usize),
  Key(String),
}

#[derive(Debug, Clone, Deserialize)]
#[serde(rename_all = "camelCase", tag = "op")]
pub enum Edit {
  Set { path: Vec<Step>, value: String },
  Rename { path: Vec<Step>, name: String },
  Add { path: Vec<Step>, name: String, kind: String, value: String },
  Duplicate { path: Vec<Step> },
  Remove { path: Vec<Step> },
}

#[derive(Debug, Serialize, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct Row {
  pub key: Step,
  pub kind: &'static str,
  /// Texto exacto; `None` en grupos, listas y series largas de números.
  pub value: Option<String>,
  /// Cuántas cosas lleva dentro.
  pub size: Option<usize>,
}

#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct View {
  pub kind: &'static str,
  pub rows: Vec<Row>,
  pub total: usize,
}

#[derive(Debug, Serialize, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct Hit {
  pub path: Vec<Step>,
  pub kind: &'static str,
  pub value: Option<String>,
}

#[derive(Debug, Serialize, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct DataFile {
  /// Ruta dentro del mundo, con `/`.
  pub path: String,
  pub size: u64,
  /// Nombre del jugador, si es de uno conocido.
  pub player: Option<String>,
}

#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Copy {
  pub name: String,
  pub created_at: String,
}

fn kind(tag: &Tag) -> &'static str {
  match tag {
    Tag::Byte(_) => "byte",
    Tag::Short(_) => "short",
    Tag::Int(_) => "int",
    Tag::Long(_) => "long",
    Tag::Float(_) => "float",
    Tag::Double(_) => "double",
    Tag::String(_) => "string",
    Tag::List(_) => "list",
    Tag::Compound(_) => "compound",
    Tag::ByteArray(_) => "byteArray",
    Tag::IntArray(_) => "intArray",
    Tag::LongArray(_) => "longArray",
  }
}

fn joined<T: ToString>(list: &[T]) -> Option<String> {
  (list.len() <= MAX_ARRAY).then(|| list.iter().map(T::to_string).collect::<Vec<_>>().join(", "))
}

fn value(tag: &Tag) -> Option<String> {
  Some(match tag {
    Tag::Byte(v) => v.to_string(),
    Tag::Short(v) => v.to_string(),
    Tag::Int(v) => v.to_string(),
    Tag::Long(v) => v.to_string(),
    Tag::Float(v) => v.to_string(),
    Tag::Double(v) => v.to_string(),
    Tag::String(v) => v.clone(),
    Tag::ByteArray(v) => return joined(v),
    Tag::IntArray(v) => return joined(v),
    Tag::LongArray(v) => return joined(v),
    Tag::List(_) | Tag::Compound(_) => return None,
  })
}

fn size(tag: &Tag) -> Option<usize> {
  match tag {
    Tag::List(v) => Some(v.len()),
    Tag::Compound(c) => Some(c.len()),
    Tag::ByteArray(v) => Some(v.len()),
    Tag::IntArray(v) => Some(v.len()),
    Tag::LongArray(v) => Some(v.len()),
    _ => None,
  }
}

/// Lee un valor escrito por una persona. El tipo no cambia nunca solo.
fn parse(kind: &str, text: &str) -> Result<Tag> {
  let t = text.trim();
  fn whole<T: std::str::FromStr>(t: &str, from: &str, to: &str) -> Result<T> {
    t.parse().map_err(|_| format!("«{t}» no vale aquí: tiene que ser un número entero entre {from} y {to}."))
  }
  // Coma o punto: en español se escriben los dos.
  let decimal = || t.replace(',', ".").parse::<f64>().ok().filter(|n| n.is_finite()).ok_or_else(|| format!("«{t}» no es un número."));
  let parts = || t.split([',', ' ', '\n']).filter(|p| !p.is_empty());
  Ok(match kind {
    "byte" => Tag::Byte(match t {
      "true" => 1,
      "false" => 0,
      _ => whole(t, "-128", "127")?,
    }),
    "short" => Tag::Short(whole(t, "-32768", "32767")?),
    "int" => Tag::Int(whole(t, "-2147483648", "2147483647")?),
    "long" => Tag::Long(whole(t, "-9223372036854775808", "9223372036854775807")?),
    "float" => Tag::Float(decimal()? as f32),
    "double" => Tag::Double(decimal()?),
    "string" => Tag::String(text.to_string()),
    "byteArray" => Tag::ByteArray(parts().map(|p| whole(p, "-128", "127")).collect::<Result<_>>()?),
    "intArray" => Tag::IntArray(parts().map(|p| whole(p, "-2147483648", "2147483647")).collect::<Result<_>>()?),
    "longArray" => Tag::LongArray(parts().map(|p| whole(p, "-9223372036854775808", "9223372036854775807")).collect::<Result<_>>()?),
    "list" => Tag::List(Vec::new()),
    "compound" => Tag::Compound(Compound::new()),
    _ => return Err("Ese tipo de dato no existe.".into()),
  })
}

const GONE: &str = "Ese dato ya no está en el archivo.";

fn step<'a>(tag: &'a Tag, s: &Step) -> Option<&'a Tag> {
  match (tag, s) {
    (Tag::Compound(c), Step::Key(k)) => c.get(k),
    (Tag::List(l), Step::At(i)) => l.get(*i),
    _ => None,
  }
}

fn find<'a>(root: &'a Tag, path: &[Step]) -> Result<&'a Tag> {
  path.iter().try_fold(root, step).ok_or_else(|| GONE.into())
}

fn find_mut<'a>(root: &'a mut Tag, path: &[Step]) -> Result<&'a mut Tag> {
  let mut cur = root;
  for s in path {
    cur = match (cur, s) {
      (Tag::Compound(c), Step::Key(k)) => c.get_mut(k),
      (Tag::List(l), Step::At(i)) => l.get_mut(*i),
      _ => None,
    }
    .ok_or(GONE)?;
  }
  Ok(cur)
}

fn free_name(c: &Compound, name: &str) -> String {
  (2..).map(|n| format!("{name}_{n}")).find(|n| c.get(n).is_none()).unwrap_or_default()
}

fn check_name(c: &Compound, name: &str) -> Result<()> {
  if name.trim().is_empty() || name.len() > 200 {
    return Err("Escribe un nombre.".into());
  }
  if c.get(name).is_some() {
    return Err(format!("Ya hay un dato llamado «{name}»."));
  }
  Ok(())
}

fn apply(root: &mut Tag, edit: &Edit) -> Result<()> {
  let split = |path: &[Step]| -> Result<(Vec<Step>, Step)> {
    let (last, parent) = path.split_last().ok_or("Eso es el archivo entero.")?;
    Ok((parent.to_vec(), last.clone()))
  };
  match edit {
    Edit::Set { path, value } => {
      let tag = find_mut(root, path)?;
      if matches!(tag, Tag::List(_) | Tag::Compound(_)) {
        return Err("Entra dentro para cambiar lo que lleva.".into());
      }
      *tag = parse(kind(tag), value)?;
    }
    Edit::Rename { path, name } => {
      let (parent, last) = split(path)?;
      let (Tag::Compound(c), Step::Key(old)) = (find_mut(root, &parent)?, last) else {
        return Err("Las cosas de una lista no tienen nombre.".into());
      };
      check_name(c, name)?;
      c.rename(&old, name).then_some(()).ok_or(GONE)?;
    }
    Edit::Add { path, name, kind: k, value } => match find_mut(root, path)? {
      Tag::Compound(c) => {
        check_name(c, name)?;
        c.set(name, parse(k, value)?);
      }
      Tag::List(l) => {
        // Una lista solo admite cosas del mismo tipo.
        let k = match l.first() {
          Some(first) => kind(first),
          None => k.as_str(),
        };
        l.push(parse(k, value)?);
      }
      _ => return Err("Ahí no se puede añadir nada.".into()),
    },
    Edit::Duplicate { path } => {
      let (parent, last) = split(path)?;
      match (find_mut(root, &parent)?, last) {
        (Tag::Compound(c), Step::Key(k)) => {
          let copy = c.get(&k).cloned().ok_or(GONE)?;
          c.set(&free_name(c, &k), copy);
        }
        (Tag::List(l), Step::At(i)) if i < l.len() => l.insert(i + 1, l[i].clone()),
        _ => return Err(GONE.into()),
      }
    }
    Edit::Remove { path } => {
      let (parent, last) = split(path)?;
      match (find_mut(root, &parent)?, last) {
        (Tag::Compound(c), Step::Key(k)) => {
          c.remove(&k).ok_or(GONE)?;
        }
        (Tag::List(l), Step::At(i)) if i < l.len() => {
          l.remove(i);
        }
        _ => return Err(GONE.into()),
      }
    }
  }
  Ok(())
}

fn view(tag: &Tag) -> View {
  let row = |key: Step, t: &Tag| Row { key, kind: kind(t), value: value(t), size: size(t) };
  let (rows, total) = match tag {
    Tag::Compound(c) => {
      let mut rows: Vec<Row> = c.entries().map(|(k, t)| row(Step::Key(k.to_string()), t)).collect();
      // Primero los valores y luego los grupos, por orden alfabético.
      rows.sort_by_cached_key(|r| (matches!(r.kind, "compound" | "list"), matches!(&r.key, Step::Key(k) if !k.is_empty()).then(|| format!("{:?}", r.key).to_lowercase())));
      rows.truncate(MAX_ROWS);
      (rows, c.len())
    }
    Tag::List(l) => (l.iter().take(MAX_ROWS).enumerate().map(|(i, t)| row(Step::At(i), t)).collect(), l.len()),
    _ => (Vec::new(), 0),
  };
  View { kind: kind(tag), rows, total }
}

fn search(tag: &Tag, text: &str, path: &mut Vec<Step>, out: &mut Vec<Hit>) {
  let mut look = |key: Step, name: &str, t: &Tag| {
    if out.len() >= MAX_HITS {
      return;
    }
    path.push(key);
    let v = value(t);
    let in_value = matches!(t, Tag::String(_) | Tag::Int(_) | Tag::Long(_) | Tag::Short(_) | Tag::Byte(_)) && v.as_ref().is_some_and(|v| if matches!(t, Tag::String(_)) { v.to_lowercase().contains(text) } else { v == text });
    if name.to_lowercase().contains(text) || in_value {
      out.push(Hit { path: path.clone(), kind: kind(t), value: v });
    }
    search(t, text, path, out);
    path.pop();
  };
  match tag {
    Tag::Compound(c) => c.entries().for_each(|(k, t)| look(Step::Key(k.to_string()), k, t)),
    Tag::List(l) => l.iter().enumerate().for_each(|(i, t)| look(Step::At(i), "", t)),
    _ => {}
  }
}

fn open(path: &Path, edits: &[Edit]) -> Result<(String, Tag)> {
  if path.metadata().map_err(|_| "Ese archivo ya no existe.")?.len() > MAX_FILE {
    return Err("Ese archivo es demasiado grande para abrirlo aquí.".into());
  }
  let doc = Document::read_file(path)?;
  let mut root = Tag::Compound(doc.root);
  edits.iter().try_for_each(|e| apply(&mut root, e))?;
  Ok((doc.name, root))
}

/// Solo archivos de datos del mundo: nada de `..` ni de otros formatos.
fn file_at(world: &Path, file: &str) -> Result<PathBuf> {
  if !file.ends_with(".dat") && !file.ends_with(".dat_old") && !file.ends_with(".nbt") {
    return Err("Ese archivo no se puede abrir aquí.".into());
  }
  paths::safe_relative(world, file)
}

fn files(world: &Path) -> Vec<DataFile> {
  fn walk(dir: &Path, world: &Path, depth: u8, out: &mut Vec<(String, u64)>) {
    for e in std::fs::read_dir(dir).into_iter().flatten().flatten() {
      let path = e.path();
      let Ok(meta) = e.metadata() else { continue };
      if meta.is_dir() && depth > 0 {
        walk(&path, world, depth - 1, out);
      } else if meta.is_file() && path.extension().is_some_and(|x| x == "dat" || x == "nbt") {
        if let Ok(rel) = path.strip_prefix(world) {
          out.push((rel.to_string_lossy().replace('\\', "/"), meta.len()));
        }
      }
    }
  }
  let mut found = Vec::new();
  if let Ok(meta) = world.join("level.dat").metadata() {
    found.push(("level.dat".to_string(), meta.len()));
  }
  for folder in ["playerdata", "players", "data", "dimensions", "DIM-1/data", "DIM1/data", "generated"] {
    walk(&world.join(folder), world, 5, &mut found);
  }
  found.sort_by(|a, b| (a.0 != "level.dat", &a.0).cmp(&(b.0 != "level.dat", &b.0)));
  let names = players::known_names(world);
  let player = |path: &str| {
    let stem = path.rsplit('/').next()?.strip_suffix(".dat")?;
    names.get(stem).cloned()
  };
  found.into_iter().map(|(path, size)| DataFile { player: player(&path), path, size }).collect()
}

/// Carpeta de las copias de un archivo.
fn copies_dir(root: &Path, world: &Path, file: &str) -> PathBuf {
  let flat = |s: &str| s.chars().map(|c| if c.is_alphanumeric() || "-_. ".contains(c) { c } else { '_' }).collect::<String>();
  let world = world.strip_prefix(root).unwrap_or(world).to_string_lossy().to_string();
  root.join("backups/datos").join(flat(&world)).join(flat(file))
}

fn copies(dir: &Path) -> Vec<Copy> {
  let mut names: Vec<String> = std::fs::read_dir(dir).into_iter().flatten().flatten().map(|e| e.file_name().to_string_lossy().into_owned()).collect();
  names.sort();
  names.reverse();
  let date = |n: &str| chrono::DateTime::from_timestamp_millis(n.strip_suffix(".dat")?.parse().ok()?).map(|d| d.to_rfc3339());
  names.into_iter().filter_map(|name| Some(Copy { created_at: date(&name)?, name })).collect()
}

fn keep_copy(path: &Path, dir: &Path) -> Result<()> {
  let fail = |e: std::io::Error| format!("No se guardó nada: no se pudo hacer antes una copia ({e}).");
  std::fs::create_dir_all(dir).map_err(fail)?;
  // Dos cambios en el mismo milisegundo no se pueden pisar.
  let mut at = chrono::Utc::now().timestamp_millis();
  while dir.join(format!("{at}.dat")).exists() {
    at += 1;
  }
  std::fs::copy(path, dir.join(format!("{at}.dat"))).map_err(fail)?;
  for old in copies(dir).into_iter().skip(KEEP_COPIES) {
    let _ = std::fs::remove_file(dir.join(old.name));
  }
  Ok(())
}

fn save(path: &Path, dir: &Path, edits: &[Edit]) -> Result<()> {
  let packed = std::fs::read(path).map_err(|e| e.to_string())?.starts_with(&[0x1f, 0x8b]);
  let (name, root) = open(path, edits)?;
  let Tag::Compound(root) = root else { return Err(GONE.into()) };
  let doc = Document { name, root };
  // Antes de tocar nada: lo escrito se tiene que poder volver a leer igual.
  if Document::parse(&doc.to_bytes()?)?.root != doc.root {
    return Err("Esos cambios darían un archivo que el juego no entiende.".into());
  }
  keep_copy(path, dir)?;
  doc.write_file(path, packed)
}

type App<'a> = State<'a, AppState>;

fn world_at(state: &AppState, world: &str) -> Result<PathBuf> {
  resolve_under_launcher_root(&state.db, world)
}

#[tauri::command(async)]
pub fn nbt_files(state: App<'_>, world: String) -> Result<Vec<DataFile>> {
  Ok(files(&world_at(&state, &world)?))
}

#[tauri::command(async)]
pub fn nbt_view(state: App<'_>, world: String, file: String, edits: Vec<Edit>, path: Vec<Step>) -> Result<View> {
  let (_, root) = open(&file_at(&world_at(&state, &world)?, &file)?, &edits)?;
  Ok(view(find(&root, &path)?))
}

#[tauri::command(async)]
pub fn nbt_find(state: App<'_>, world: String, file: String, edits: Vec<Edit>, text: String) -> Result<Vec<Hit>> {
  let (_, root) = open(&file_at(&world_at(&state, &world)?, &file)?, &edits)?;
  let mut out = Vec::new();
  let text = text.trim().to_lowercase();
  if !text.is_empty() {
    search(&root, &text, &mut Vec::new(), &mut out);
  }
  Ok(out)
}

#[tauri::command(async)]
pub fn nbt_save(state: App<'_>, world: String, file: String, edits: Vec<Edit>) -> Result<()> {
  let world = world_at(&state, &world)?;
  let path = file_at(&world, &file)?;
  players::ensure_unused(&state, &world)?;
  save(&path, &copies_dir(&launcher_root_path(&state.db), &world, &file), &edits)
}

#[tauri::command(async)]
pub fn nbt_copies(state: App<'_>, world: String, file: String) -> Result<Vec<Copy>> {
  let world = world_at(&state, &world)?;
  Ok(copies(&copies_dir(&launcher_root_path(&state.db), &world, &file)))
}

/// Vuelve a como estaba en esa copia. Lo de ahora también se guarda, por si acaso.
#[tauri::command(async)]
pub fn nbt_restore(state: App<'_>, world: String, file: String, copy: String) -> Result<()> {
  let world = world_at(&state, &world)?;
  let path = file_at(&world, &file)?;
  players::ensure_unused(&state, &world)?;
  let dir = copies_dir(&launcher_root_path(&state.db), &world, &file);
  let found = copies(&dir).into_iter().find(|c| c.name == copy).ok_or("Esa copia ya no existe.")?;
  let raw = std::fs::read(dir.join(found.name)).map_err(|e| e.to_string())?;
  Document::parse_any(&raw)?;
  keep_copy(&path, &dir)?;
  paths::write_atomic(&path, &raw)
}

#[cfg(test)]
mod tests {
  use super::*;

  fn key(s: &str) -> Step {
    Step::Key(s.into())
  }

  fn level() -> Tag {
    let mut data = Compound::new();
    data.set("raining", Tag::Byte(1));
    data.set("RandomSeed", Tag::Long(i64::MAX));
    data.set("LevelName", Tag::String("Casa".into()));
    data.set("Pos", Tag::List(vec![Tag::Double(1.5), Tag::Double(2.0)]));
    let mut root = Compound::new();
    root.set("Data", Tag::Compound(data));
    Tag::Compound(root)
  }

  fn with(edits: &[Edit]) -> Result<Tag> {
    let mut t = level();
    edits.iter().try_for_each(|e| apply(&mut t, e))?;
    Ok(t)
  }

  fn set(path: &[&str], value: &str) -> Edit {
    Edit::Set { path: path.iter().map(|p| key(p)).collect(), value: value.into() }
  }

  #[test]
  fn values_keep_their_type() {
    let t = with(&[set(&["Data", "raining"], "false"), set(&["Data", "RandomSeed"], "-5")]).unwrap();
    assert_eq!(find(&t, &[key("Data"), key("raining")]).unwrap(), &Tag::Byte(0));
    assert_eq!(find(&t, &[key("Data"), key("RandomSeed")]).unwrap(), &Tag::Long(-5));
    let pos = Edit::Set { path: vec![key("Data"), key("Pos"), Step::At(1)], value: "3,25".into() };
    assert_eq!(find(&with(&[pos]).unwrap(), &[key("Data"), key("Pos"), Step::At(1)]).unwrap(), &Tag::Double(3.25));
    assert!(with(&[set(&["Data", "raining"], "500")]).unwrap_err().contains("127"));
    assert!(with(&[set(&["Data", "RandomSeed"], "1.5")]).is_err() && with(&[set(&["Data", "nada"], "1")]).is_err());
    assert!(with(&[set(&["Data"], "1")]).is_err());
  }

  #[test]
  fn data_is_added_renamed_copied_and_removed() {
    let data = vec![key("Data")];
    let at = |k: &str| vec![key("Data"), key(k)];
    let t = with(&[
      Edit::Add { path: data.clone(), name: "nuevo".into(), kind: "intArray".into(), value: "1, 2 3".into() },
      Edit::Rename { path: at("LevelName"), name: "Nombre".into() },
      Edit::Duplicate { path: at("raining") },
      Edit::Duplicate { path: vec![key("Data"), key("Pos"), Step::At(0)] },
      Edit::Add { path: at("Pos"), name: String::new(), kind: "string".into(), value: "9".into() },
      Edit::Remove { path: vec![key("Data"), key("Pos"), Step::At(2)] },
    ])
    .unwrap();
    assert_eq!(find(&t, &at("nuevo")).unwrap(), &Tag::IntArray(vec![1, 2, 3]));
    assert_eq!(find(&t, &at("Nombre")).unwrap(), &Tag::String("Casa".into()));
    assert_eq!(find(&t, &at("raining_2")).unwrap(), &Tag::Byte(1));
    assert_eq!(find(&t, &at("Pos")).unwrap(), &Tag::List(vec![Tag::Double(1.5), Tag::Double(1.5), Tag::Double(9.0)]), "una lista no mezcla tipos");
    assert!(with(&[Edit::Rename { path: at("raining"), name: "Pos".into() }]).unwrap_err().contains("Ya hay"));
    assert!(with(&[Edit::Remove { path: vec![] }]).is_err());
  }

  #[test]
  fn views_and_searches() {
    let t = level();
    let v = view(find(&t, &[key("Data")]).unwrap());
    assert_eq!(v.rows.iter().map(|r| &r.key).collect::<Vec<_>>(), [&key("LevelName"), &key("raining"), &key("RandomSeed"), &key("Pos")]);
    assert_eq!(v.rows[2].value.as_deref(), Some("9223372036854775807"), "sin perder cifras");
    let mut hits = Vec::new();
    search(&t, "casa", &mut Vec::new(), &mut hits);
    assert_eq!(hits.len(), 1);
    assert_eq!(hits[0].path, [key("Data"), key("LevelName")]);
    let steps: Vec<Step> = serde_json::from_str(r#"["Pos", 1]"#).unwrap();
    assert_eq!(steps, [key("Pos"), Step::At(1)]);
  }

  #[test]
  fn saving_keeps_a_copy_and_the_compression() {
    let dir = std::env::temp_dir().join(format!("metta-nbt-{}", uuid::Uuid::new_v4()));
    std::fs::create_dir_all(&dir).unwrap();
    let Tag::Compound(root) = level() else { unreachable!() };
    let doc = Document { name: String::new(), root };
    for packed in [true, false] {
      let path = dir.join("level.dat");
      doc.write_file(&path, packed).unwrap();
      let before = std::fs::read(&path).unwrap();
      let kept = copies_dir(&dir, &dir.join("saves/Mi mundo"), &format!("data/{packed}.dat"));
      save(&path, &kept, &[set(&["Data", "LevelName"], "Ñandú 🏠")]).unwrap();
      assert_eq!(std::fs::read(&path).unwrap().starts_with(&[0x1f, 0x8b]), packed);
      assert_eq!(Document::read_file(&path).unwrap().root.path(&["Data", "LevelName"]).and_then(Tag::as_str), Some("Ñandú 🏠"));
      let list = copies(&kept);
      assert_eq!(list.len(), 1);
      assert_eq!(std::fs::read(kept.join(&list[0].name)).unwrap(), before);
      for _ in 0..KEEP_COPIES + 3 {
        keep_copy(&path, &kept).unwrap();
      }
      assert_eq!(copies(&kept).len(), KEEP_COPIES);
    }
    assert!(file_at(&dir, "../x.dat").is_err() && file_at(&dir, "session.lock").is_err() && file_at(&dir, "data/x.dat").is_ok());
    std::fs::remove_dir_all(dir).unwrap();
  }
}
