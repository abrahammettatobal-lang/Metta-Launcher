use std::path::{Component, Path, PathBuf};

/// Quita los prefijos de ruta larga de Windows para que la JVM y el classpath encuentren los jar.
pub fn strip_extended_path_prefix(raw: &str) -> String {
  let s = raw.trim();
  if let Some(rest) = s.strip_prefix(r"\\?\UNC\") {
    return format!(r"\\{rest}");
  }
  if let Some(rest) = s.strip_prefix(r"\\?\") {
    return rest.to_string();
  }
  if let Some(rest) = s.strip_prefix("//?/UNC/") {
    return format!("//{rest}");
  }
  if let Some(rest) = s.strip_prefix("//?/") {
    return rest.to_string();
  }
  s.to_string()
}

/// Canonicaliza si se puede y devuelve una ruta normal (sin el prefijo `\\?\`).
pub fn normalize_launcher_root(raw: &Path) -> PathBuf {
  if raw.exists() {
    if let Ok(canon) = dunce::canonicalize(raw) {
      return dunce::simplified(&canon).to_path_buf();
    }
  }
  PathBuf::from(strip_extended_path_prefix(&raw.to_string_lossy()))
}

pub fn sanitize_instance_name(name: &str) -> Result<String, String> {
  let trimmed = name.trim();
  if trimmed.is_empty() {
    return Err("El nombre no puede estar vacío.".into());
  }
  if trimmed.chars().count() > 64 {
    return Err("El nombre es demasiado largo.".into());
  }
  let mut out = String::new();
  for ch in trimmed.chars() {
    match ch {
      '<' | '>' | ':' | '"' | '/' | '\\' | '|' | '?' | '*' => {
        return Err("El nombre contiene caracteres no permitidos.".into());
      }
      '\u{0000}'..='\u{001f}' => {
        return Err("El nombre contiene caracteres de control.".into());
      }
      _ => out.push(ch),
    }
  }
  Ok(out)
}

pub fn normalize_join(root: &Path, relative: &str) -> Result<PathBuf, String> {
  let rel = Path::new(relative);
  if rel.is_absolute() {
    return Err("La ruta relativa no puede ser absoluta.".into());
  }
  for c in rel.components() {
    if matches!(c, Component::ParentDir) {
      return Err("La ruta no puede ascender con '..'.".into());
    }
  }
  Ok(root.join(rel))
}

/// Comprueba que `candidate` (ruta absoluta bajo el launcher) quede dentro de `root`,
/// sin fallar en Windows por mezclar `\\?\...\` y `C:\...` al usar `canonicalize` solo en parte del camino.
pub fn ensure_path_under_root(root: &Path, candidate: &Path) -> Result<PathBuf, String> {
  let root_canon = dunce::canonicalize(root).map_err(|e| {
    format!("No se pudo resolver el directorio del launcher: {e}")
  })?;
  let root_cmp = dunce::simplified(&root_canon);

  let resolved = if candidate.exists() {
    dunce::canonicalize(candidate).map_err(|e| format!("No se pudo resolver la ruta: {e}"))?
  } else {
    let mut stack: Vec<std::ffi::OsString> = Vec::new();
    let mut cur = candidate;
    while !cur.exists() {
      stack.push(
        cur.file_name()
          .ok_or_else(|| "Ruta inválida.".to_string())?
          .to_os_string(),
      );
      cur = cur
        .parent()
        .ok_or_else(|| "Ruta inválida.".to_string())?;
    }
    let mut base = dunce::canonicalize(cur).map_err(|e| format!("No se pudo resolver la ruta: {e}"))?;
    while let Some(name) = stack.pop() {
      base.push(name);
    }
    base
  };

  let cand_cmp = dunce::simplified(&resolved);
  if !cand_cmp.starts_with(root_cmp) {
    return Err("La ruta queda fuera del directorio permitido.".into());
  }

  Ok(candidate.to_path_buf())
}

/// Raíz de perfil opcional, para una segunda instalación o una unidad extraíble.
pub fn profile_dir() -> Option<PathBuf> {
  std::env::var_os("METTA_PROFILE_DIR").map(PathBuf::from).filter(|p| p.is_absolute())
}

pub fn default_launcher_root() -> PathBuf {
  if let Some(dir) = profile_dir() { return dir.join("game"); }
  dirs::data_dir()
    .or_else(dirs::home_dir)
    .unwrap_or_else(|| PathBuf::from("."))
    .join("MettaLauncher")
}

/// Escribe en un temporal y renombra, para no dejar archivos a medias.
pub fn write_atomic(path: &Path, data: &[u8]) -> Result<(), String> {
  if let Some(parent) = path.parent() {
    std::fs::create_dir_all(parent).map_err(|e| e.to_string())?;
  }
  let mut name = path.file_name().ok_or("Ruta no válida.")?.to_os_string();
  name.push(format!(".{}.tmp", uuid::Uuid::new_v4().as_simple()));
  let tmp = path.with_file_name(name);
  let result = std::fs::write(&tmp, data).and_then(|_| std::fs::rename(&tmp, path));
  if result.is_err() {
    let _ = std::fs::remove_file(&tmp);
  }
  result.map_err(|e| format!("No se pudo guardar {}: {e}", path.display()))
}

/// Tamaño en disco. No sigue enlaces y se salta lo que no pueda leer.
pub fn dir_size(path: &Path) -> u64 {
  let Ok(meta) = path.symlink_metadata() else {
    return 0;
  };
  if !meta.is_dir() {
    return if meta.is_file() { meta.len() } else { 0 };
  }
  std::fs::read_dir(path)
    .into_iter()
    .flatten()
    .flatten()
    .map(|e| dir_size(&e.path()))
    .sum()
}

pub fn copy_tree(src: &Path, dest: &Path) -> Result<(), String> {
  std::fs::create_dir_all(dest).map_err(|e| e.to_string())?;
  for entry in std::fs::read_dir(src).map_err(|e| e.to_string())? {
    let entry = entry.map_err(|e| e.to_string())?;
    let (from, to) = (entry.path(), dest.join(entry.file_name()));
    let kind = entry.file_type().map_err(|e| e.to_string())?;
    if kind.is_dir() {
      copy_tree(&from, &to)?;
    } else if kind.is_file() {
      std::fs::copy(&from, &to).map_err(|e| format!("No se pudo copiar {}: {e}", from.display()))?;
    }
  }
  Ok(())
}

/// Comprime `src` en `dest`, con `prefix` como carpeta raíz (vacío = sin carpeta).
pub fn zip_tree(src: &Path, dest: &Path, prefix: &str, skip: &[&str]) -> Result<(), String> {
  let tmp = dest.with_file_name(format!(
    "{}.part",
    dest.file_name().unwrap_or_default().to_string_lossy()
  ));
  let result = (|| {
    let file = std::fs::File::create(&tmp).map_err(|e| e.to_string())?;
    let mut zip = zip::ZipWriter::new(std::io::BufWriter::new(file));
    let root = if prefix.is_empty() { String::new() } else { format!("{prefix}/") };
    zip_dir(&mut zip, src, &root, skip)?;
    let mut inner = zip.finish().map_err(|e| e.to_string())?;
    std::io::Write::flush(&mut inner).map_err(|e| e.to_string())?;
    drop(inner);
    std::fs::rename(&tmp, dest).map_err(|e| e.to_string())
  })();
  if result.is_err() {
    let _ = std::fs::remove_file(&tmp);
  }
  result
}

pub fn zip_dir<W: std::io::Write + std::io::Seek>(
  zip: &mut zip::ZipWriter<W>,
  dir: &Path,
  prefix: &str,
  skip: &[&str],
) -> Result<(), String> {
  let mut entries: Vec<_> = std::fs::read_dir(dir)
    .map_err(|e| e.to_string())?
    .flatten()
    .collect();
  entries.sort_by_key(|e| e.file_name());
  for entry in entries {
    let name = entry.file_name().to_string_lossy().to_string();
    if skip.contains(&name.as_str()) {
      continue;
    }
    let rel = format!("{prefix}{name}");
    let mut kind = entry.file_type().map_err(|e| e.to_string())?;
    if kind.is_symlink() {
      // Hay quien tiene los mundos enlazados desde otro disco: también van en la copia.
      let Some(real) = linked(dir, &entry.path()) else { continue };
      kind = real;
    }
    if kind.is_dir() {
      zip
        .add_directory(format!("{rel}/"), zip::write::SimpleFileOptions::default())
        .map_err(|e| e.to_string())?;
      zip_dir(zip, &entry.path(), &format!("{rel}/"), skip)?;
    } else if kind.is_file() {
      zip_file(zip, &entry.path(), &rel)?;
    }
  }
  Ok(())
}

/// A qué apunta un enlace de `dir`; `None` si está roto o apunta a una carpeta que lo contiene.
fn linked(dir: &Path, link: &Path) -> Option<std::fs::FileType> {
  let real = dunce::canonicalize(link).ok()?;
  let inside = dunce::canonicalize(dir).ok()?.starts_with(&real);
  (!inside).then(|| real.metadata().ok().map(|m| m.file_type())).flatten()
}

pub fn zip_file<W: std::io::Write + std::io::Seek>(
  zip: &mut zip::ZipWriter<W>,
  path: &Path,
  name: &str,
) -> Result<(), String> {
  let options = zip::write::SimpleFileOptions::default()
    .compression_method(zip::CompressionMethod::Deflated)
    .large_file(path.metadata().map(|m| m.len() > 0xf000_0000).unwrap_or(false));
  let mut file = std::fs::File::open(path).map_err(|e| format!("{}: {e}", path.display()))?;
  zip.start_file(name, options).map_err(|e| e.to_string())?;
  std::io::copy(&mut file, zip).map_err(|e| e.to_string())?;
  Ok(())
}

/// Extrae lo que cuelga de `prefix`, ignorando rutas que se salgan del destino.
pub fn unzip_prefix<R: std::io::Read + std::io::Seek>(
  archive: &mut zip::ZipArchive<R>,
  prefix: &str,
  dest: &Path,
) -> Result<u32, String> {
  std::fs::create_dir_all(dest).map_err(|e| e.to_string())?;
  let mut count = 0;
  for i in 0..archive.len() {
    let mut file = archive.by_index(i).map_err(|e| e.to_string())?;
    let name = file.name().replace('\\', "/");
    let Some(rel) = name.strip_prefix(prefix).filter(|r| !r.is_empty()) else {
      continue;
    };
    let Ok(out) = safe_relative(dest, rel) else {
      continue;
    };
    if rel.ends_with('/') {
      std::fs::create_dir_all(&out).map_err(|e| e.to_string())?;
      continue;
    }
    if let Some(parent) = out.parent() {
      std::fs::create_dir_all(parent).map_err(|e| e.to_string())?;
    }
    let mut target = std::fs::File::create(&out).map_err(|e| format!("{}: {e}", out.display()))?;
    std::io::copy(&mut file, &mut target).map_err(|e| format!("{rel}: {e}"))?;
    count += 1;
  }
  Ok(count)
}

/// Une una ruta que viene de internet o de un ZIP: solo componentes normales.
pub fn safe_relative(root: &Path, relative: &str) -> Result<PathBuf, String> {
  let normalized = relative.replace('\\', "/");
  let mut out = root.to_path_buf();
  let mut any = false;
  for part in normalized.split('/').filter(|p| !p.is_empty()) {
    if part == "." || part == ".." || part.contains([':', '\0']) {
      return Err(format!("Ruta no permitida: {relative}"));
    }
    out.push(part);
    any = true;
  }
  if normalized.starts_with('/') || !any {
    return Err(format!("Ruta no permitida: {relative}"));
  }
  Ok(out)
}

#[cfg(test)]
mod tests {
  use super::*;

  fn tmp() -> PathBuf {
    let p = std::env::temp_dir().join(format!("metta-paths-{}", uuid::Uuid::new_v4()));
    std::fs::create_dir_all(&p).unwrap();
    p
  }

  #[test]
  fn relative_paths_cannot_escape() {
    let root = Path::new("/r");
    for bad in ["../x", "a/../../x", "/etc/passwd", "C:\\x", "a/..", "", "..\\x"] {
      assert!(safe_relative(root, bad).is_err(), "{bad}");
    }
    assert_eq!(safe_relative(root, "mods/a.jar").unwrap(), Path::new("/r/mods/a.jar"));
    assert_eq!(safe_relative(root, "config\\b.toml").unwrap(), Path::new("/r/config/b.toml"));
  }

  #[test]
  fn zip_round_trip_with_prefix() {
    let root = tmp();
    let src = root.join("src");
    std::fs::create_dir_all(src.join("a/vacía")).unwrap();
    std::fs::write(src.join("a/uno.txt"), b"1").unwrap();
    std::fs::write(src.join("lock"), b"x").unwrap();
    let zip_path = root.join("out.zip");
    zip_tree(&src, &zip_path, "raíz", &["lock"]).unwrap();
    let mut z = zip::ZipArchive::new(std::fs::File::open(&zip_path).unwrap()).unwrap();
    let dest = root.join("dest");
    assert_eq!(unzip_prefix(&mut z, "raíz/", &dest).unwrap(), 1);
    assert_eq!(std::fs::read(dest.join("a/uno.txt")).unwrap(), b"1");
    assert!(dest.join("a/vacía").is_dir() && !dest.join("lock").exists());
    std::fs::remove_dir_all(root).unwrap();
  }

  #[test]
  fn malicious_zip_entries_are_skipped() {
    let root = tmp();
    let zip_path = root.join("evil.zip");
    let mut w = zip::ZipWriter::new(std::fs::File::create(&zip_path).unwrap());
    let opts = zip::write::SimpleFileOptions::default();
    for name in ["../fuera.txt", "ok.txt"] {
      w.start_file(name, opts).unwrap();
      std::io::Write::write_all(&mut w, b"x").unwrap();
    }
    w.finish().unwrap();
    let mut z = zip::ZipArchive::new(std::fs::File::open(&zip_path).unwrap()).unwrap();
    assert_eq!(unzip_prefix(&mut z, "", &root.join("dest")).unwrap(), 1);
    assert!(!root.join("fuera.txt").exists());
    std::fs::remove_dir_all(root).unwrap();
  }

  #[test]
  fn atomic_write_replaces_and_leaves_no_temp() {
    let root = tmp();
    let file = root.join("x/ajustes.json");
    write_atomic(&file, b"a").unwrap();
    write_atomic(&file, b"bb").unwrap();
    assert_eq!(std::fs::read(&file).unwrap(), b"bb");
    assert_eq!(std::fs::read_dir(root.join("x")).unwrap().count(), 1);
    assert_eq!(dir_size(&root), 2);
    std::fs::remove_dir_all(root).unwrap();
  }
}
