//! Los comandos favoritos, en el historial que el chat del juego recorre con la flecha arriba.

use crate::{paths, AppState};
use std::path::Path;
use tauri::State;

type Result<T> = std::result::Result<T, String>;

const FILE: &str = "command_history.txt";
/// Lo que guarda el juego, y lo que cabe en su chat.
const MAX: usize = 50;
const LONG: usize = 256;

/// El primero queda el último del archivo, que es el que sale antes. No quita los del jugador,
/// salvo los más viejos si no caben todos.
fn merge(old: &str, mine: &[String]) -> String {
  let mut wanted: Vec<&str> = Vec::new();
  for c in mine.iter().map(|c| c.trim()) {
    if c.starts_with('/') && c.encode_utf16().count() <= LONG && !c.chars().any(char::is_control) && !wanted.contains(&c) {
      wanted.push(c);
    }
  }
  wanted.truncate(MAX);
  let mut lines: Vec<&str> = old.lines().filter(|l| !l.is_empty() && !wanted.contains(l)).collect();
  lines.drain(..(lines.len() + wanted.len()).saturating_sub(MAX));
  lines.extend(wanted.into_iter().rev());
  lines.iter().map(|l| format!("{l}\n")).collect()
}

fn write(instance: &Path, mine: &[String]) -> Result<()> {
  let path = instance.join(FILE);
  let old = match std::fs::read(&path) {
    Ok(raw) => String::from_utf8_lossy(&raw).into_owned(),
    Err(e) if e.kind() == std::io::ErrorKind::NotFound => String::new(),
    Err(e) => return Err(format!("No se pudo leer el historial del chat: {e}")),
  };
  let new = merge(&old, mine);
  if new == old { Ok(()) } else { paths::write_atomic(&path, new.as_bytes()) }
}

#[tauri::command(async)]
pub fn chat_commands_ready(state: State<'_, AppState>, instance_path: String, commands: Vec<String>) -> Result<()> {
  write(&crate::commands::instance(&state, &instance_path)?, &commands)
}

#[cfg(test)]
mod tests {
  use super::*;

  fn list(a: &[&str]) -> Vec<String> {
    a.iter().map(|s| s.to_string()).collect()
  }

  #[test]
  fn favourites_come_first_with_the_up_arrow() {
    let new = merge("/seed\n/time set day\n", &list(&["/time set day", "/weather clear"]));
    assert_eq!(new, "/seed\n/weather clear\n/time set day\n");
    // Repetirlo no cambia nada.
    assert_eq!(merge(&new, &list(&["/time set day", "/weather clear"])), new);
    assert_eq!(merge(&new, &[]), new);
  }

  #[test]
  fn only_what_fits_in_the_chat() {
    let long = format!("/say {}", "a".repeat(260));
    assert_eq!(merge("", &list(&["hola", "/a\n/op x", &long, "/seed", " /seed "])), "/seed\n");
    let old: String = (0..50).map(|i| format!("/say {i}\n")).collect();
    let new = merge(&old, &list(&["/a", "/b"]));
    assert_eq!(new.lines().count(), 50);
    assert!(new.starts_with("/say 2\n") && new.ends_with("/b\n/a\n"));
  }

  #[test]
  fn the_file_is_created_and_kept() {
    let dir = std::env::temp_dir().join(format!("metta-chat-{}", uuid::Uuid::new_v4()));
    std::fs::create_dir_all(&dir).unwrap();
    write(&dir, &[]).unwrap();
    assert!(!dir.join(FILE).exists());
    write(&dir, &list(&["/seed"])).unwrap();
    assert_eq!(std::fs::read_to_string(dir.join(FILE)).unwrap(), "/seed\n");
    std::fs::remove_dir_all(dir).unwrap();
  }
}
