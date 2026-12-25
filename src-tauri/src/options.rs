//! `options.txt` de Minecraft: una opción por línea, `clave:valor`.

use crate::paths;
use std::collections::BTreeMap;
use std::path::Path;

const FILE: &str = "options.txt";

pub fn read(instance: &Path) -> BTreeMap<String, String> {
  std::fs::read(instance.join(FILE))
    .map(|raw| parse(&String::from_utf8_lossy(&raw)))
    .unwrap_or_default()
}

fn parse(text: &str) -> BTreeMap<String, String> {
  text
    .lines()
    .filter_map(|l| l.split_once(':'))
    .map(|(k, v)| (k.trim().to_string(), v.trim_end().to_string()))
    .collect()
}

/// Cambia solo las claves dadas y conserva el orden y el resto del archivo.
pub fn write(instance: &Path, changes: &[(String, String)]) -> Result<(), String> {
  for (k, v) in changes {
    if k.is_empty() || k.contains([':', '\n', '\r']) || v.contains(['\n', '\r']) {
      return Err(format!("Opción no válida: {k}"));
    }
  }
  let path = instance.join(FILE);
  let text = std::fs::read(&path)
    .map(|raw| String::from_utf8_lossy(&raw).to_string())
    .unwrap_or_default();
  paths::write_atomic(&path, merge(&text, changes).as_bytes())
}

fn merge(text: &str, changes: &[(String, String)]) -> String {
  let mut pending: Vec<&(String, String)> = changes.iter().collect();
  let mut out = String::with_capacity(text.len() + 64);
  for line in text.lines() {
    let key = line.split_once(':').map(|(k, _)| k.trim());
    match pending.iter().position(|(k, _)| Some(k.as_str()) == key) {
      Some(at) => {
        let (k, v) = pending.remove(at);
        out.push_str(&format!("{k}:{v}\n"));
      }
      None => {
        out.push_str(line);
        out.push('\n');
      }
    }
  }
  for (k, v) in pending {
    out.push_str(&format!("{k}:{v}\n"));
  }
  out
}

/// Olvida esas opciones: el juego vuelve a poner las de fábrica al abrirse.
pub fn forget(instance: &Path, keys: &[String]) -> Result<(), String> {
  let path = instance.join(FILE);
  let raw = std::fs::read(&path).map_err(|_| "Abre el juego una vez para que cree sus ajustes.")?;
  let text = String::from_utf8_lossy(&raw);
  let kept: String = text.lines().filter(|l| !l.split_once(':').is_some_and(|(k, _)| keys.iter().any(|x| x == k.trim()))).flat_map(|l| [l, "\n"]).collect();
  paths::write_atomic(&path, kept.as_bytes())
}

/// Lleva ajustes, controles y servidores de una instancia a otra.
pub fn copy_settings(from: &Path, to: &Path, include: &[String]) -> Result<Vec<String>, String> {
  let mut copied = Vec::new();
  for item in include {
    let files: &[&str] = match item.as_str() {
      "options" => &["options.txt", "optionsof.txt", "optionsshaders.txt"],
      "servers" => &["servers.dat"],
      "shaders" => &["config/iris.properties", "config/oculus.properties"],
      "config" => &["config"],
      other => return Err(format!("No se sabe copiar «{other}».")),
    };
    for rel in files {
      let src = from.join(rel);
      let dest = to.join(rel);
      if src.is_dir() {
        paths::copy_tree(&src, &dest)?;
      } else if src.is_file() {
        let data = std::fs::read(&src).map_err(|e| e.to_string())?;
        paths::write_atomic(&dest, &data)?;
      } else {
        continue;
      }
      copied.push((*rel).to_string());
    }
  }
  Ok(copied)
}

#[cfg(test)]
mod tests {
  use super::*;

  #[test]
  fn values_may_contain_colons() {
    let o = parse("key_key.jump:key.keyboard.space\nlang:es_mx\nlastServer:play.x.net:25566\nbasura\n");
    assert_eq!(o["lastServer"], "play.x.net:25566");
    assert_eq!(o.len(), 3);
  }

  #[test]
  fn forgetting_leaves_the_rest_alone() {
    let dir = std::env::temp_dir().join(format!("metta-opciones-{}", uuid::Uuid::new_v4()));
    std::fs::create_dir_all(&dir).unwrap();
    assert!(forget(&dir, &[]).is_err());
    std::fs::write(dir.join(FILE), "fov:0.0\nkey_a:1\nkey_ab:2\nraro\n").unwrap();
    forget(&dir, &["key_a".into(), "no".into()]).unwrap();
    assert_eq!(std::fs::read_to_string(dir.join(FILE)).unwrap(), "fov:0.0\nkey_ab:2\nraro\n");
    std::fs::remove_dir_all(dir).unwrap();
  }

  #[test]
  fn merge_keeps_order_and_unknown_lines() {
    let out = merge("a:1\nraro\nb:2\n", &[("b".into(), "9".into()), ("c".into(), "3".into())]);
    assert_eq!(out, "a:1\nraro\nb:9\nc:3\n");
  }

  #[test]
  fn line_breaks_cannot_inject_options() {
    let dir = std::env::temp_dir().join(format!("metta-opt-{}", uuid::Uuid::new_v4()));
    std::fs::create_dir_all(&dir).unwrap();
    assert!(write(&dir, &[("a".into(), "1\nb:2".into())]).is_err());
    assert!(write(&dir, &[("a:b".into(), "1".into())]).is_err());
    write(&dir, &[("lang".into(), "es_es".into())]).unwrap();
    assert_eq!(read(&dir)["lang"], "es_es");
    std::fs::remove_dir_all(dir).unwrap();
  }

  #[test]
  fn copies_only_what_was_asked() {
    let dir = std::env::temp_dir().join(format!("metta-opt-{}", uuid::Uuid::new_v4()));
    let (a, b) = (dir.join("a"), dir.join("b"));
    std::fs::create_dir_all(a.join("config")).unwrap();
    std::fs::create_dir_all(&b).unwrap();
    std::fs::write(a.join("options.txt"), "fov:1").unwrap();
    std::fs::write(a.join("servers.dat"), "x").unwrap();
    assert_eq!(copy_settings(&a, &b, &["options".into()]).unwrap(), ["options.txt"]);
    assert!(!b.join("servers.dat").exists());
    assert!(copy_settings(&a, &b, &["todo".into()]).is_err());
    std::fs::remove_dir_all(dir).unwrap();
  }
}
