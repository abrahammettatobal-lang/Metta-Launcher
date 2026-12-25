//! Informes de error (`crash-reports/`, `hs_err_pid*.log`) y registros de cada instancia.

use serde::Serialize;
use std::io::{Read, Seek, SeekFrom};
use std::path::{Path, PathBuf};

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct LogFile {
  pub file_name: String,
  /// `log`, `crash` o `jvm`.
  pub kind: String,
  pub size_bytes: u64,
  pub modified_at: String,
}

#[derive(Debug, Clone, Serialize, PartialEq, Default)]
#[serde(rename_all = "camelCase")]
pub struct CrashSummary {
  pub description: Option<String>,
  pub exception: Option<String>,
  pub time: Option<String>,
}

const MAX_READ: u64 = 4 * 1024 * 1024;
const MAX_UNPACKED: u64 = 512 * 1024 * 1024;

fn dirs(instance: &Path) -> [(&'static str, PathBuf); 3] {
  [
    ("log", instance.join("logs")),
    ("crash", instance.join("crash-reports")),
    ("jvm", instance.to_path_buf()),
  ]
}

fn belongs(kind: &str, name: &str) -> bool {
  match kind {
    "log" => name.ends_with(".log") || name.ends_with(".log.gz"),
    "crash" => name.ends_with(".txt"),
    _ => name.starts_with("hs_err_pid") && name.ends_with(".log"),
  }
}

pub fn list(instance: &Path) -> Vec<LogFile> {
  let mut out = Vec::new();
  for (kind, dir) in dirs(instance) {
    for entry in std::fs::read_dir(dir).into_iter().flatten().flatten() {
      let name = entry.file_name().to_string_lossy().to_string();
      let Ok(meta) = entry.metadata() else { continue };
      if !meta.is_file() || !belongs(kind, &name) {
        continue;
      }
      let modified: chrono::DateTime<chrono::Utc> = meta.modified().map(Into::into).unwrap_or_default();
      out.push(LogFile {
        file_name: name,
        kind: kind.into(),
        size_bytes: meta.len(),
        modified_at: modified.to_rfc3339(),
      });
    }
  }
  out.sort_by(|a, b| b.modified_at.cmp(&a.modified_at));
  out
}

/// Lee un registro. Si es enorme, solo el final: es donde está el error.
pub fn read(instance: &Path, kind: &str, file_name: &str) -> Result<String, String> {
  let name = crate::worlds::safe_folder(file_name)?;
  if !belongs(kind, name) {
    return Err("Ese archivo no es un registro.".into());
  }
  let dir = dirs(instance)
    .into_iter()
    .find(|(k, _)| *k == kind)
    .map(|(_, d)| d)
    .ok_or("Tipo de registro desconocido.")?;
  let mut file = std::fs::File::open(dir.join(name)).map_err(|e| format!("No se pudo abrir el registro: {e}"))?;
  let mut raw = Vec::new();
  if name.ends_with(".gz") {
    // Un .gz no deja saltar al final: se lee por trozos y se guarda solo el último.
    let mut reader = flate2::read::GzDecoder::new(file).take(MAX_UNPACKED);
    while reader.by_ref().take(MAX_READ).read_to_end(&mut raw).map_err(|e| e.to_string())? > 0 {
      let extra = raw.len().saturating_sub(MAX_READ as usize);
      raw.drain(..extra);
    }
  } else {
    let len = file.metadata().map(|m| m.len()).unwrap_or(0);
    if len > MAX_READ {
      file.seek(SeekFrom::End(-(MAX_READ as i64))).map_err(|e| e.to_string())?;
    }
    file.take(MAX_READ).read_to_end(&mut raw).map_err(|e| e.to_string())?;
  }
  Ok(hide_secrets(&String::from_utf8_lossy(&raw)))
}

/// Tapa las claves de sesión: las versiones antiguas las escriben en el registro y
/// Java, en sus informes. Quien las tenga entra en la cuenta sin contraseña.
pub fn hide_secrets(text: &str) -> String {
  const HIDDEN: &str = "«clave oculta»";
  // Casi ninguna línea lleva nada: se copia tal cual.
  if !["token:", "eyJ", "--accessToken", "--session"].iter().any(|m| text.contains(m)) {
    return text.to_string();
  }
  let mut out = String::with_capacity(text.len());
  let mut next_is_secret = false;
  for piece in text.split_inclusive(|c: char| c.is_whitespace() || "()[]\"',;".contains(c)) {
    let word = piece.trim_end_matches(|c: char| c.is_whitespace() || "()[]\"',;".contains(c));
    if word.is_empty() {
      out.push_str(piece);
      continue;
    }
    let secret = next_is_secret || (word.starts_with("token:") && word.len() > 20) || (word.starts_with("eyJ") && word.len() > 60);
    next_is_secret = matches!(word, "--accessToken" | "--session");
    out.push_str(if secret { HIDDEN } else { word });
    out.push_str(&piece[word.len()..]);
  }
  out
}

/// Resume un informe de Minecraft.
pub fn summarize(text: &str) -> CrashSummary {
  let field = |label: &str| {
    text
      .lines()
      .find_map(|l| l.trim().strip_prefix(label))
      .map(|v| v.trim().to_string())
      .filter(|v| !v.is_empty())
  };
  let mut lines = text.lines();
  let exception = lines
    .by_ref()
    .find(|l| {
      let head = l.split([':', ' ']).next().unwrap_or("");
      !l.starts_with(char::is_whitespace) && head.contains('.') && (head.ends_with("Exception") || head.ends_with("Error"))
    })
    .map(|l| l.trim().to_string());
  CrashSummary { description: field("Description:"), exception, time: field("Time:") }
}

#[cfg(test)]
mod tests {
  use super::*;

  const REPORT: &str = "---- Minecraft Crash Report ----\n// Uy.\n\nTime: 2026-12-24 20:15:03\nDescription: Rendering overlay\n\njava.lang.NullPointerException: Cannot invoke \"x\" because \"y\" is null\n\tat net.minecraft.client.Main.run(Main.java:10) ~[client-1.21.8.jar:?]\n\tat me.jelly.Sodium.draw(Sodium.java:5) ~[sodium-fabric-0.6.13.jar:?]\n\tat TRANSFORMER/create@6.0.6/com.simibubi.Create.tick(Create.java:1)\n\tat net.minecraft.Foo.handler$zza000$iris$onTick(Foo.java:900)\n";

  #[test]
  fn extracts_the_cause() {
    let s = summarize(REPORT);
    assert_eq!(s.description.as_deref(), Some("Rendering overlay"));
    assert_eq!(s.time.as_deref(), Some("2026-12-24 20:15:03"));
    assert!(s.exception.unwrap().starts_with("java.lang.NullPointerException"));
  }

  #[test]
  fn session_keys_never_reach_a_shared_log() {
    let jwt = format!("eyJ{}.x.y", "a".repeat(80));
    for (raw, clean) in [
      (format!("[10:00:00] [Client thread/INFO]: (Session ID is token:{jwt}:bb2e)\n"), "[10:00:00] [Client thread/INFO]: (Session ID is «clave oculta»)\n"),
      (format!("java_command: Main --accessToken {jwt} --userType msa"), "java_command: Main --accessToken «clave oculta» --userType msa"),
      ("--accessToken, 0123, --version".to_string(), "--accessToken, «clave oculta», --version"),
      (format!("a \"{jwt}\""), "a \"«clave oculta»\""),
    ] {
      assert_eq!(hide_secrets(&raw), clean);
    }
    for same in ["El token: 5 de oro", "Unexpected token: }", "eyJ corto", "línea\r\n\n normal"] {
      assert_eq!(hide_secrets(same), same);
    }
  }

  #[test]
  fn plain_text_has_no_summary() {
    assert_eq!(summarize("todo bien\nat home"), CrashSummary::default());
  }

  #[test]
  fn reads_only_log_files() {
    let dir = std::env::temp_dir().join(format!("metta-crash-{}", uuid::Uuid::new_v4()));
    std::fs::create_dir_all(dir.join("logs")).unwrap();
    std::fs::write(dir.join("logs/latest.log"), "hola").unwrap();
    std::fs::write(dir.join("servers.dat"), "secreto").unwrap();
    assert_eq!(read(&dir, "log", "latest.log").unwrap(), "hola");
    let mut gz = flate2::write::GzEncoder::new(Vec::new(), flate2::Compression::fast());
    std::io::Write::write_all(&mut gz, &[vec![b'a'; MAX_READ as usize + 10], b"fin".to_vec()].concat()).unwrap();
    std::fs::write(dir.join("logs/viejo.log.gz"), gz.finish().unwrap()).unwrap();
    let old = read(&dir, "log", "viejo.log.gz").unwrap();
    assert!(old.len() == MAX_READ as usize && old.ends_with("afin"), "el error está al final");
    std::fs::remove_file(dir.join("logs/viejo.log.gz")).unwrap();
    assert!(read(&dir, "jvm", "servers.dat").is_err());
    assert!(read(&dir, "log", "../servers.dat").is_err());
    assert_eq!(list(&dir).len(), 1);
    std::fs::remove_dir_all(dir).unwrap();
  }
}
