//! Reparación de una instancia: compara los archivos del juego con las huellas
//! que publica Mojang y aparta los dañados para que se descarguen de nuevo.
//! No toca mundos, mods ni configuración.

use crate::system::{RepairCheck, RepairReport};
use serde_json::Value;
use std::collections::{BTreeMap, HashSet};
use std::path::{Path, PathBuf};
use std::sync::atomic::{AtomicUsize, Ordering};
use std::sync::Mutex;

#[derive(Debug, Clone, Copy, PartialEq)]
enum State {
  Good,
  Missing,
  Damaged,
}

struct Item {
  path: PathBuf,
  sha1: Option<String>,
  size: Option<u64>,
}

fn state(item: &Item) -> State {
  let Ok(meta) = std::fs::metadata(&item.path) else { return State::Missing };
  if item.size.is_some_and(|s| s != meta.len()) {
    return State::Damaged;
  }
  let good = match &item.sha1 {
    Some(want) => crate::download::sha1_file_hex(&item.path).is_ok_and(|h| h.eq_ignore_ascii_case(want)),
    // Sin huella conocida (librerías de los loaders) al menos tiene que abrirse.
    None => std::fs::File::open(&item.path).is_ok_and(|f| zip::ZipArchive::new(std::io::BufReader::new(f)).is_ok()),
  };
  if good {
    State::Good
  } else {
    State::Damaged
  }
}

/// Leer miles de archivos en un solo hilo tardaría minutos en un disco lento.
fn inspect(items: &[Item]) -> Vec<State> {
  let next = AtomicUsize::new(0);
  let out = Mutex::new(vec![State::Good; items.len()]);
  let threads = std::thread::available_parallelism().map_or(2, |n| n.get().clamp(1, 6));
  std::thread::scope(|s| {
    for _ in 0..threads {
      s.spawn(|| loop {
        let i = next.fetch_add(1, Ordering::Relaxed);
        let Some(item) = items.get(i) else { return };
        let result = state(item);
        if let Ok(mut all) = out.lock() {
          all[i] = result;
        }
      });
    }
  });
  out.into_inner().unwrap_or_default()
}

struct Report {
  checks: Vec<RepairCheck>,
  fixed: u64,
  errors: Vec<String>,
}

impl Report {
  fn check(&mut self, name: &str, ok: bool, detail: impl Into<String>) {
    self.checks.push(RepairCheck { name: name.into(), ok, detail: detail.into() });
  }

  /// Quita los dañados y resume el grupo. Devuelve si hay que descargar algo.
  fn group(&mut self, name: &str, items: &[Item]) -> bool {
    let states = inspect(items);
    let missing = states.iter().filter(|s| **s == State::Missing).count();
    let mut damaged = 0;
    let mut stuck = 0;
    for (item, _) in items.iter().zip(&states).filter(|(_, s)| **s == State::Damaged) {
      match std::fs::remove_file(&item.path) {
        Ok(()) => damaged += 1,
        Err(e) => {
          stuck += 1;
          let file = item.path.file_name().unwrap_or_default().to_string_lossy();
          self.errors.push(format!("{file} está dañado y no se pudo quitar: {e}"));
        }
      }
    }
    self.fixed += damaged;
    let mut parts = Vec::new();
    if damaged > 0 {
      parts.push(if damaged == 1 { "1 dañado, retirado".into() } else { format!("{damaged} dañados, retirados") });
    }
    if missing > 0 {
      parts.push(if missing == 1 { "falta 1".to_string() } else { format!("faltan {missing}") });
    }
    if stuck > 0 {
      parts.push(format!("{stuck} sin poder quitar"));
    }
    let detail = match (parts.is_empty(), items.len()) {
      (true, 0) => "Nada que revisar".into(),
      (true, 1) => "Correcto".into(),
      (true, n) => format!("{n} archivos correctos"),
      (false, _) => format!("{}. Se descargan al volver a jugar.", capital(&parts.join(", "))),
    };
    self.check(name, stuck == 0 && missing == 0 && damaged == 0, detail);
    missing > 0 || damaged > 0
  }
}

fn capital(s: &str) -> String {
  let mut c = s.chars();
  c.next().map_or(String::new(), |f| f.to_uppercase().collect::<String>() + c.as_str())
}

fn read_json(path: &Path) -> Option<Value> {
  serde_json::from_slice(&std::fs::read(path).ok()?).ok()
}

fn hash(v: &Value) -> Option<String> {
  v["sha1"].as_str().filter(|s| s.len() == 40).map(String::from)
}

/// Huellas de librerías de todos los perfiles instalados: ruta relativa → sha1.
fn library_hashes(root: &Path) -> BTreeMap<String, String> {
  let mut out = BTreeMap::new();
  for base in ["shared/versions", "shared/version_profiles"] {
    for file in walk(&root.join(base), "json") {
      let Some(json) = read_json(&file) else { continue };
      for lib in json["libraries"].as_array().into_iter().flatten() {
        let downloads = &lib["downloads"];
        let classifiers = downloads["classifiers"].as_object().into_iter().flat_map(|m| m.values());
        for artifact in classifiers.chain([&downloads["artifact"]]) {
          if let (Some(path), Some(sha1)) = (artifact["path"].as_str(), hash(artifact)) {
            out.insert(path.to_string(), sha1);
          }
        }
      }
    }
  }
  out
}

fn walk(dir: &Path, extension: &str) -> Vec<PathBuf> {
  let mut out = Vec::new();
  let mut queue = vec![dir.to_path_buf()];
  while let Some(d) = queue.pop() {
    for entry in std::fs::read_dir(d).into_iter().flatten().flatten() {
      match entry.file_type() {
        Ok(t) if t.is_dir() => queue.push(entry.path()),
        Ok(t) if t.is_file() && entry.path().extension().is_some_and(|x| x == extension) => out.push(entry.path()),
        _ => {}
      }
    }
  }
  out
}

pub fn run(root: &Path, instance: &Path, version: &str) -> RepairReport {
  let mut r = Report { checks: Vec::new(), fixed: 0, errors: Vec::new() };
  let dir = root.join("shared/versions").join(version);
  let json_path = dir.join(format!("{version}.json"));
  let json = read_json(&json_path);
  if json.is_none() && json_path.is_file() {
    // Un JSON a medias impide arrancar: sin él, el launcher lo pide otra vez.
    match std::fs::remove_file(&json_path) {
      Ok(()) => r.fixed += 1,
      Err(e) => r.errors.push(e.to_string()),
    }
  }
  r.check(
    "Ficha de la versión",
    json.is_some(),
    if json.is_some() { "Correcta" } else { "Se descarga al volver a jugar." },
  );
  let json = json.unwrap_or(Value::Null);

  let client = &json["downloads"]["client"];
  r.group(
    "Minecraft",
    &[Item { path: dir.join(format!("{version}.jar")), sha1: hash(client), size: client["size"].as_u64() }],
  );

  let known = library_hashes(root);
  let libraries: Vec<Item> = ["shared/libraries", "libraries"]
    .iter()
    .flat_map(|base| {
      let base = root.join(base);
      walk(&base, "jar").into_iter().map(move |path| (base.clone(), path))
    })
    .map(|(base, path)| {
      let relative = path.strip_prefix(&base).map(|p| p.to_string_lossy().replace('\\', "/")).unwrap_or_default();
      Item { sha1: known.get(&relative).cloned(), path, size: None }
    })
    .collect();
  let present: Vec<&PathBuf> = libraries.iter().map(|i| &i.path).filter(|p| p.starts_with(root.join("libraries"))).collect();
  if r.group("Librerías", &libraries) {
    if present.iter().any(|p| !p.exists()) {
      // Forge y NeoForge generan estos archivos al instalarse: no hay de dónde descargarlos.
      for base in ["shared/forge_runs", "shared/neoforge_runs"] {
        for run in std::fs::read_dir(root.join(base)).into_iter().flatten().flatten() {
          let _ = std::fs::write(run.path().join(".installing"), "");
        }
      }
    }
  }

  if let Some(id) = json["assetIndex"]["id"].as_str().filter(|s| !s.contains(['/', '\\'])) {
    let indexes = root.join("shared/assets/indexes");
    let index_path = indexes.join(format!("{id}.json"));
    let index = Item { path: index_path.clone(), sha1: hash(&json["assetIndex"]), size: None };
    let mut again = r.group("Lista de sonidos y texturas", &[index]);
    let mut seen = HashSet::new();
    let objects: Vec<Item> = read_json(&index_path)
      .as_ref()
      .and_then(|i| i["objects"].as_object())
      .into_iter()
      .flat_map(|m| m.values())
      .filter_map(|o| {
        let hash = o["hash"].as_str().filter(|h| h.len() == 40 && h.bytes().all(|b| b.is_ascii_hexdigit()))?;
        seen.insert(hash.to_string()).then(|| Item {
          path: root.join("shared/assets/objects").join(&hash[..2]).join(hash),
          sha1: Some(hash.to_string()),
          size: o["size"].as_u64(),
        })
      })
      .collect();
    again |= r.group("Sonidos y texturas", &objects);
    if again {
      // La marca dice «ya está todo comprobado» y evitaría la descarga.
      let _ = std::fs::remove_file(indexes.join(format!("{id}.validated")));
    }
  }

  for (name, label) in [("mods", "Carpeta de mods"), ("config", "Carpeta de configuración"), ("saves", "Carpeta de mundos")] {
    let path = instance.join(name);
    if path.is_dir() {
      r.check(label, true, "Correcta");
    } else {
      match std::fs::create_dir_all(&path) {
        Ok(()) => {
          r.fixed += 1;
          r.check(label, true, "Creada de nuevo");
        }
        Err(e) => {
          r.errors.push(format!("{label}: {e}"));
          r.check(label, false, "No se pudo crear");
        }
      }
    }
  }
  RepairReport { checks: r.checks, fixed: r.fixed, errors: r.errors }
}

/// Memoria del equipo en MB; `None` si el sistema no la dice.
pub fn total_memory_mb() -> Option<u64> {
  #[cfg(target_os = "linux")]
  {
    parse_meminfo(&std::fs::read_to_string("/proc/meminfo").ok()?)
  }
  #[cfg(target_os = "macos")]
  {
    let out = std::process::Command::new("sysctl").args(["-n", "hw.memsize"]).output().ok()?;
    String::from_utf8(out.stdout).ok()?.trim().parse::<u64>().ok().map(|b| b / 1_048_576)
  }
  #[cfg(target_os = "windows")]
  {
    #[repr(C)]
    #[derive(Default)]
    struct MemoryStatus {
      length: u32,
      load: u32,
      /// Memoria física total y libre, archivo de paginación, virtual…
      sizes: [u64; 7],
    }
    #[link(name = "kernel32")]
    extern "system" {
      fn GlobalMemoryStatusEx(status: *mut MemoryStatus) -> i32;
    }
    let mut status = MemoryStatus { length: std::mem::size_of::<MemoryStatus>() as u32, ..Default::default() };
    // SAFETY: la estructura tiene el tamaño y la disposición que pide la API y vive toda la llamada.
    (unsafe { GlobalMemoryStatusEx(&mut status) } != 0).then_some(status.sizes[0] / 1_048_576)
  }
  #[cfg(not(any(target_os = "linux", target_os = "macos", target_os = "windows")))]
  None
}

#[cfg(any(target_os = "linux", test))]
fn parse_meminfo(text: &str) -> Option<u64> {
  let line = text.lines().find_map(|l| l.strip_prefix("MemTotal:"))?;
  line.trim().trim_end_matches("kB").trim().parse::<u64>().ok().map(|kb| kb / 1024)
}

#[cfg(test)]
mod tests {
  use super::*;
  use sha1::{Digest, Sha1};
  use std::io::Write;

  fn put(path: &Path, data: &[u8]) -> String {
    std::fs::create_dir_all(path.parent().unwrap()).unwrap();
    std::fs::write(path, data).unwrap();
    hex::encode(Sha1::digest(data))
  }

  fn jar() -> Vec<u8> {
    let mut z = zip::ZipWriter::new(std::io::Cursor::new(Vec::new()));
    z.start_file("a", zip::write::SimpleFileOptions::default()).unwrap();
    z.write_all(b"a").unwrap();
    z.finish().unwrap().into_inner()
  }

  fn check<'a>(r: &'a RepairReport, name: &str) -> &'a RepairCheck {
    r.checks.iter().find(|c| c.name == name).unwrap()
  }

  #[test]
  fn damaged_files_are_removed_and_good_ones_kept() {
    let root = std::env::temp_dir().join(format!("metta-repair-{}", uuid::Uuid::new_v4()));
    let instance = root.join("instances/x");
    std::fs::create_dir_all(instance.join("saves/mundo")).unwrap();
    let dir = root.join("shared/versions/1.0");
    let client = put(&dir.join("1.0.jar"), b"cliente");
    let good = put(&root.join("shared/libraries/a/a.jar"), b"buena");
    put(&root.join("shared/libraries/b/b.jar"), b"cortad");
    put(&root.join("libraries/c/c.jar"), &jar());
    put(&root.join("libraries/d/d.jar"), b"no es un zip");
    put(&root.join("shared/forge_runs/1/forge-installer.jar"), &jar());
    let sound = hex::encode(Sha1::digest(b"sonido"));
    let object = root.join("shared/assets/objects").join(&sound[..2]).join(&sound);
    put(&object, b"sonidX");
    let index = put(
      &root.join("shared/assets/indexes/5.json"),
      format!(r#"{{"objects":{{"s":{{"hash":"{sound}","size":6}},"t":{{"hash":"{sound}","size":6}}}}}}"#).as_bytes(),
    );
    put(&root.join("shared/assets/indexes/5.validated"), b"");
    let json = serde_json::json!({
      "downloads": {"client": {"sha1": client, "size": 7}},
      "assetIndex": {"id": "5", "sha1": index},
      "libraries": [
        {"downloads": {"artifact": {"path": "a/a.jar", "sha1": good}}},
        {"downloads": {"artifact": {"path": "b/b.jar", "sha1": good}}},
      ]
    });
    put(&dir.join("1.0.json"), json.to_string().as_bytes());

    let r = run(&root, &instance, "1.0");
    assert!(r.errors.is_empty(), "{:?}", r.errors);
    assert!(check(&r, "Minecraft").ok);
    assert!(!check(&r, "Librerías").ok);
    assert!(root.join("shared/libraries/a/a.jar").exists() && root.join("libraries/c/c.jar").exists());
    assert!(!root.join("shared/libraries/b/b.jar").exists() && !root.join("libraries/d/d.jar").exists());
    assert!(!object.exists() && !root.join("shared/assets/indexes/5.validated").exists());
    assert!(instance.join("saves/mundo").is_dir() && instance.join("mods").is_dir());
    assert!(root.join("shared/forge_runs/1/.installing").exists(), "Forge debe volver a instalarse");
    // 2 librerías, 1 sonido y 2 carpetas.
    assert_eq!(r.fixed, 5);

    // Una segunda pasada solo echa en falta lo que hay que descargar.
    let again = run(&root, &instance, "1.0");
    assert_eq!(again.fixed, 0);
    assert!(check(&again, "Sonidos y texturas").detail.contains("alta 1"));
    std::fs::remove_dir_all(root).unwrap();
  }

  #[test]
  fn a_truncated_version_file_is_downloaded_again() {
    let root = std::env::temp_dir().join(format!("metta-repair-{}", uuid::Uuid::new_v4()));
    let json = root.join("shared/versions/1.0/1.0.json");
    put(&json, b"{\"down");
    let r = run(&root, &root.join("i"), "1.0");
    assert!(!check(&r, "Ficha de la versión").ok && !json.exists());
    std::fs::remove_dir_all(root).unwrap();
  }

  #[test]
  fn memory_is_read_from_the_system() {
    assert_eq!(parse_meminfo("MemTotal:       16307196 kB\nMemFree: 1 kB"), Some(15924));
    assert_eq!(parse_meminfo("nada"), None);
    assert!(total_memory_mb().is_none_or(|m| m > 256));
  }
}
