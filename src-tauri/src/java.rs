use crate::proc_util::NoConsole;
use serde::Serialize;
use std::io;
use std::path::{Path, PathBuf};
#[cfg(target_os = "macos")]
use std::process::Command;

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct JavaCandidate {
  pub path: String,
  pub version: Option<String>,
}

/// `launcher_root` permite encontrar los Java que descargó el propio launcher.
pub fn detect_java_candidates(launcher_root: Option<&Path>) -> Vec<JavaCandidate> {
  let mut out: Vec<JavaCandidate> = Vec::new();
  #[cfg(windows)]
  {
    if let Ok(entries) = winreg_scan() {
      out.extend(entries);
    }
  }
  #[cfg(target_os = "macos")]
  {
    macos_java_scan(&mut out);
  }
  #[cfg(target_os = "linux")]
  linux_java_scan(&mut out);
  if let Some(home) = std::env::var_os("JAVA_HOME").map(PathBuf::from) {
    push_unique(&mut out, home.join("bin").join(JAVA_BIN));
  }
  if let Some(root) = launcher_root {
    for home in java_homes_under(&root.join("shared/java"), 5) {
      push_unique(&mut out, home.join("bin").join(JAVA_BIN));
    }
  }
  if let Ok(path_var) = std::env::var("PATH") {
    for dir in std::env::split_paths(&path_var) {
      let candidate = dir.join("java.exe");
      if candidate.is_file() {
        push_unique(&mut out, candidate);
      }
      let candidate = dir.join("java");
      if candidate.is_file() {
        push_unique(&mut out, candidate);
      }
    }
  }
  out.sort_by(|a, b| {
    let ma = parse_major_from_version(a.version.as_deref());
    let mb = parse_major_from_version(b.version.as_deref());
    score_java_major(mb).cmp(&score_java_major(ma)).then(a.path.cmp(&b.path))
  });
  out
}

fn parse_major_from_version(version: Option<&str>) -> Option<u32> {
  let v = version?;
  let number = v.split('"').nth(1)?;
  let mut parts = number.split(['.', '_', '-', '+']);
  let first: u32 = parts.next()?.parse().ok()?;
  // Hasta Java 8 la versión era «1.8.0_392».
  if first == 1 {
    return parts.next()?.parse().ok();
  }
  Some(first)
}

#[cfg(windows)]
const JAVA_BIN: &str = "java.exe";
#[cfg(not(windows))]
const JAVA_BIN: &str = "java";

/// Carpetas que contienen `bin/java`, buscando hasta `depth` niveles.
fn java_homes_under(dir: &Path, depth: usize) -> Vec<PathBuf> {
  let mut out = Vec::new();
  if dir.join("bin").join(JAVA_BIN).is_file() {
    out.push(dir.to_path_buf());
    return out;
  }
  if depth == 0 {
    return out;
  }
  let Ok(entries) = std::fs::read_dir(dir) else {
    return out;
  };
  for entry in entries.flatten() {
    let path = entry.path();
    if path.is_dir() {
      out.extend(java_homes_under(&path, depth - 1));
    }
  }
  out
}

#[cfg(target_os = "linux")]
fn linux_java_scan(out: &mut Vec<JavaCandidate>) {
  let mut roots: Vec<PathBuf> = ["/usr/lib/jvm", "/usr/lib64/jvm", "/usr/java", "/opt/java", "/opt/jdk"]
    .iter()
    .map(PathBuf::from)
    .collect();
  if let Some(home) = dirs::home_dir() {
    for rel in [
      ".sdkman/candidates/java",
      ".jdks",
      ".local/share/mise/installs/java",
      ".asdf/installs/java",
      ".minecraft/runtime",
    ] {
      roots.push(home.join(rel));
    }
  }
  for root in roots {
    for home in java_homes_under(&root, 4) {
      push_unique(out, home.join("bin").join(JAVA_BIN));
    }
  }
}

fn score_java_major(major: Option<u32>) -> i32 {
  match major {
    Some(25) => 100,
    Some(21) => 95,
    Some(17) => 90,
    Some(8) => 50,
    Some(m) if (18..=26).contains(&m) => 40,
    Some(_) => 20,
    None => 10,
  }
}

fn push_unique(out: &mut Vec<JavaCandidate>, path: PathBuf) {
  if !path.is_file() {
    return;
  }
  // /usr/bin/java y /usr/lib/jvm/default-java son enlaces al mismo Java.
  let real = dunce::canonicalize(&path).unwrap_or_else(|_| path.clone());
  let s = path.to_string_lossy().to_string();
  if out.iter().any(|j| {
    j.path == s || dunce::canonicalize(&j.path).map(|p| p == real).unwrap_or(false)
  }) {
    return;
  }
  // Omitir instalaciones a las que no podemos ejecutar java -version (permisos, ruta rota).
  let Ok(version) = read_java_version(&path) else {
    return;
  };
  out.push(JavaCandidate {
    path: s,
    version: Some(version),
  });
}

/// Resuelve una ruta de Java (absoluta o relativa al launcher) y valida que exista.
pub fn resolve_java_executable(launcher_root: &Path, raw: &str) -> Result<PathBuf, String> {
  let trimmed = raw.trim();
  if trimmed.is_empty() {
    return Err("No se especificó la ruta de Java.".into());
  }

  let candidate = Path::new(trimmed);
  let resolved = if candidate.is_absolute() {
    candidate.to_path_buf()
  } else {
    launcher_root.join(candidate)
  };

  if !resolved.exists() {
    return Err(format!(
      "No se encontró Java en:\n{}\n\nComprueba Ajustes → Java, pulsa «Detectar Java» o deja la ruta vacía para descargarlo automáticamente.",
      resolved.display()
    ));
  }

  let canonical =
    dunce::canonicalize(&resolved).map_err(|e| map_java_access_error(&resolved, e))?;

  if !canonical.is_file() {
    return Err(format!(
      "La ruta de Java no es un ejecutable:\n{}",
      canonical.display()
    ));
  }

  Ok(dunce::simplified(&canonical).to_path_buf())
}

pub fn map_java_access_error(path: &Path, err: io::Error) -> String {
  let display = path.display();
  if err.kind() == io::ErrorKind::PermissionDenied {
    return format!(
      "Sin permiso para acceder a Java en:\n{display}\n\nPrueba ejecutar Metta Launcher como administrador, revisa el antivirus o elige otra instalación en Ajustes → Java."
    );
  }
  format!("No se pudo acceder a Java ({display}): {err}")
}

pub fn map_java_spawn_error(java: &str, err: io::Error) -> String {
  let msg = err.to_string();
  let lower = msg.to_lowercase();
  if err.kind() == io::ErrorKind::PermissionDenied
    || lower.contains("acceso denegado")
    || lower.contains("access is denied")
    || lower.contains("permission denied")
  {
    return format!(
      "Sin permiso para ejecutar Java:\n{java}\n\nPrueba ejecutar Metta Launcher como administrador, revisa el antivirus o cambia la ruta de Java en Ajustes."
    );
  }
  format!("No se pudo iniciar Java ({java}): {msg}")
}

/// Versión de un ejecutable concreto; `None` si no existe o no es Java.
pub fn probe(path: &Path) -> Option<JavaCandidate> {
  if !path.is_file() {
    return None;
  }
  let version = read_java_version(path).ok()?;
  Some(JavaCandidate { path: path.to_string_lossy().replace('\\', "/"), version: Some(version) })
}

fn read_java_version(java_exe: &Path) -> Result<String, String> {
  let output = std::process::Command::new(java_exe).no_console()
    .arg("-version")
    .output()
    .map_err(|e| e.to_string())?;
  version_line(&String::from_utf8_lossy(&output.stderr)).ok_or_else(|| "No responde como un Java.".to_string())
}

/// `JAVA_TOOL_OPTIONS` añade un aviso antes de la versión. Una instalación rota solo
/// escribe el error: no puede ofrecerse como si funcionara.
fn version_line(output: &str) -> Option<String> {
  output.lines().find(|l| l.contains("version \"")).map(|l| l.trim().to_string())
}

#[cfg(target_os = "macos")]
fn macos_java_scan(out: &mut Vec<JavaCandidate>) {
  let jvm_root = Path::new("/Library/Java/JavaVirtualMachines");
  if jvm_root.is_dir() {
    if let Ok(entries) = std::fs::read_dir(jvm_root) {
      for entry in entries.flatten() {
        let java = entry.path().join("Contents/Home/bin/java");
        push_unique(out, java);
      }
    }
  }

  if let Ok(output) = Command::new("/usr/libexec/java_home").no_console().arg("-V").output() {
    let text = String::from_utf8_lossy(&output.stderr);
    for line in text.lines() {
      if let Some(path) = line.rsplit('"').nth(1) {
        let java = PathBuf::from(path).join("bin/java");
        push_unique(out, java);
      }
    }
  }

  for prefix in ["/opt/homebrew/opt", "/usr/local/opt"] {
    let root = Path::new(prefix);
    if !root.is_dir() {
      continue;
    }
    if let Ok(entries) = std::fs::read_dir(root) {
      for entry in entries.flatten() {
        let name = entry.file_name().to_string_lossy().to_lowercase();
        if name.contains("openjdk") || name.contains("temurin") || name.starts_with("java") {
          push_unique(out, entry.path().join("bin/java"));
        }
      }
    }
  }
}

#[cfg(windows)]
fn winreg_scan() -> Result<Vec<JavaCandidate>, String> {
  use winreg::enums::HKEY_LOCAL_MACHINE;
  use winreg::RegKey;
  let mut found: Vec<JavaCandidate> = Vec::new();
  let hklm = RegKey::predef(HKEY_LOCAL_MACHINE);
  for base in [
    r"SOFTWARE\JavaSoft\JDK",
    r"SOFTWARE\JavaSoft\JRE",
    r"SOFTWARE\Eclipse Adoptium\JDK",
    r"SOFTWARE\Microsoft\JDK",
  ] {
    if let Ok(k) = hklm.open_subkey(base) {
      for name in k.enum_keys().filter_map(|x| x.ok()) {
        if let Ok(ver_key) = k.open_subkey(&name) {
          if let Ok(home) = ver_key.get_value::<String, _>("JavaHome") {
            let base = PathBuf::from(home);
            let exe = base.join("bin").join("java.exe");
            if exe.is_file() {
              push_unique(&mut found, exe);
            }
            let exe = base.join("bin").join("java");
            if exe.is_file() {
              push_unique(&mut found, exe);
            }
          }
        }
      }
    }
  }
  // Adoptium y Microsoft no usan «JavaHome»; estas carpetas las encuentran todas.
  let programs = ["ProgramFiles", "ProgramFiles(x86)"].iter().filter_map(std::env::var_os).map(PathBuf::from);
  for root in programs {
    for maker in ["Java", "Eclipse Adoptium", "Microsoft", "Zulu", "Amazon Corretto", "BellSoft", "Semeru"] {
      for home in java_homes_under(&root.join(maker), 2) {
        push_unique(&mut found, home.join("bin").join(JAVA_BIN));
      }
    }
  }
  Ok(found)
}

#[cfg(test)]
mod tests {
  use super::*;

  #[test]
  fn parses_old_and_new_version_schemes() {
    let major = |v| parse_major_from_version(Some(v));
    assert_eq!(major("openjdk version \"1.8.0_392\""), Some(8));
    assert_eq!(major("openjdk version \"17.0.9\" 2023-10-17"), Some(17));
    assert_eq!(major("openjdk version \"21.0.13.1\" 2026-11-17 LTS"), Some(21));
    assert_eq!(major("openjdk version \"25\" 2025-09-16"), Some(25));
    assert_eq!(major("openjdk version \"26-ea\""), Some(26));
    assert_eq!(major("desconocida"), None);
  }

  #[test]
  fn a_broken_java_is_not_offered() {
    assert_eq!(version_line("Picked up JAVA_TOOL_OPTIONS: -Xmx1G\nopenjdk version \"21.0.1\" 2023\n").as_deref(), Some("openjdk version \"21.0.1\" 2023"));
    assert_eq!(version_line("Error: could not find libjava.so"), None);
  }

  #[test]
  fn finds_nested_java_homes() {
    let root = std::env::temp_dir().join(format!("metta-java-{}", uuid::Uuid::new_v4()));
    let home = root.join("corretto-jdk-21/amazon-corretto-21-linux-x64");
    std::fs::create_dir_all(home.join("bin")).unwrap();
    std::fs::write(home.join("bin").join(JAVA_BIN), b"").unwrap();
    assert_eq!(java_homes_under(&root, 4), vec![home]);
    assert!(java_homes_under(&root, 0).is_empty());
    std::fs::remove_dir_all(root).unwrap();
  }
}
