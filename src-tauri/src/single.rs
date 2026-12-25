//! Una sola ventana: abrir Metta otra vez trae la que ya está, y un acceso directo le
//! pide que abra su instancia.
//!
//! El primero escucha en un puerto de este equipo. El puerto y una clave quedan en un
//! archivo que solo puede leer el mismo usuario.

use serde::{Deserialize, Serialize};
use std::io::{BufRead, BufReader, Read, Write};
use std::net::{Ipv4Addr, TcpListener, TcpStream};
use std::path::Path;
use std::sync::Mutex;
use std::time::Duration;
use tauri::{AppHandle, Emitter, Manager};

const FILE: &str = "ventana.json";
const REPLY: &str = "metta-ok";
const WAIT: Duration = Duration::from_millis(1500);
/// Al actualizarse, Metta arranca de nuevo antes de que el anterior termine de cerrarse.
const RESTART: Duration = Duration::from_millis(1200);

/// Lo hereda el proceso que arranca al reiniciarse Metta.
pub const DONE: &str = "METTA_YA_ABIERTO";

/// Instancia que ha pedido un acceso directo y que la interfaz aún no ha recogido.
static WANTED: Mutex<Option<String>> = Mutex::new(None);

#[derive(Serialize, Deserialize)]
struct Door {
  port: u16,
  key: String,
}

fn valid(id: &str) -> bool {
  !id.is_empty() && id.len() <= 80 && id.chars().all(|c| c.is_ascii_alphanumeric() || c == '-' || c == '_')
}

/// `--play <id>` o `--play=<id>`
pub fn wanted(args: impl IntoIterator<Item = String>) -> Option<String> {
  let mut args = args.into_iter();
  while let Some(arg) = args.next() {
    let id = if arg == "--play" { args.next() } else { arg.strip_prefix("--play=").map(String::from) };
    if let Some(id) = id {
      return Some(id).filter(|i| valid(i));
    }
  }
  None
}

fn write_door(path: &Path, door: &Door) -> std::io::Result<()> {
  let _ = std::fs::remove_file(path);
  let mut options = std::fs::OpenOptions::new();
  options.write(true).create_new(true);
  #[cfg(unix)]
  {
    use std::os::unix::fs::OpenOptionsExt;
    options.mode(0o600);
  }
  options.open(path)?.write_all(&serde_json::to_vec(door)?)
}

fn send(dir: &Path, message: &str) -> Option<()> {
  let door: Door = serde_json::from_slice(&std::fs::read(dir.join(FILE)).ok()?).ok()?;
  let mut stream = TcpStream::connect_timeout(&(Ipv4Addr::LOCALHOST, door.port).into(), WAIT).ok()?;
  stream.set_read_timeout(Some(WAIT)).ok()?;
  stream.set_write_timeout(Some(WAIT)).ok()?;
  writeln!(stream, "{} {message}", door.key).ok()?;
  let mut reply = String::new();
  BufReader::new(stream.take(64)).read_line(&mut reply).ok()?;
  (reply.trim() == REPLY).then_some(())
}

/// Le pasa el recado a la ventana abierta. `false` si no hay ninguna y toca abrirse.
pub fn hand_over(dir: &Path, play: Option<&str>) -> bool {
  if send(dir, "hola").is_none() {
    return false;
  }
  std::thread::sleep(RESTART);
  send(dir, &play.map_or("ver".into(), |id| format!("jugar {id}"))).is_some()
}

#[derive(Debug, PartialEq)]
enum Order {
  Nothing,
  Show,
  Play(String),
}

fn order(line: &str, key: &str) -> Option<Order> {
  let mut words = line.split_whitespace();
  if words.next()? != key {
    return None;
  }
  match (words.next()?, words.next()) {
    ("hola", None) => Some(Order::Nothing),
    ("ver", None) => Some(Order::Show),
    ("jugar", Some(id)) if valid(id) => Some(Order::Play(id.into())),
    _ => None,
  }
}

/// Escucha a los que lleguen después.
fn listen(dir: &Path, act: impl Fn(Order) + Send + 'static) -> std::io::Result<()> {
  let listener = TcpListener::bind((Ipv4Addr::LOCALHOST, 0))?;
  let door = Door { port: listener.local_addr()?.port(), key: uuid::Uuid::new_v4().simple().to_string() };
  write_door(&dir.join(FILE), &door)?;
  std::thread::spawn(move || {
    for mut stream in listener.incoming().flatten() {
      let _ = stream.set_read_timeout(Some(WAIT));
      let Ok(copy) = stream.try_clone() else { continue };
      let mut line = String::new();
      if BufReader::new(copy.take(256)).read_line(&mut line).is_err() {
        continue;
      }
      if let Some(order) = order(&line, &door.key) {
        let _ = writeln!(stream, "{REPLY}");
        act(order);
      }
    }
  });
  Ok(())
}

pub fn start(app: &AppHandle, dir: &Path, play: Option<String>) {
  set_wanted(play);
  let app = app.clone();
  let result = listen(dir, move |order| {
    if order == Order::Nothing {
      return;
    }
    if let Some(w) = app.get_webview_window("main") {
      let _ = w.unminimize();
      let _ = w.show();
      let _ = w.set_focus();
    }
    if let Order::Play(id) = order {
      set_wanted(Some(id));
      let _ = app.emit("metta://play", ());
    }
  });
  if let Err(e) = result {
    // Sin esto solo se pierde el aviso entre ventanas.
    eprintln!("ventana única: {e}");
  }
}

fn set_wanted(id: Option<String>) {
  if let Ok(mut w) = WANTED.lock() {
    *w = id;
  }
}

/// La instancia pedida por un acceso directo; se entrega una sola vez.
#[tauri::command]
pub fn take_wanted_instance() -> Option<String> {
  WANTED.lock().ok()?.take()
}

#[cfg(test)]
mod tests {
  use super::*;

  #[test]
  fn reads_the_instance_from_the_arguments() {
    let w = |a: &[&str]| wanted(a.iter().map(|s| s.to_string()));
    assert_eq!(w(&["--play", "abc-1"]).as_deref(), Some("abc-1"));
    assert_eq!(w(&["x", "--play=abc"]).as_deref(), Some("abc"));
    for bad in [&["--play"][..], &["--play", "../x"], &["--play", "a b"], &["abc"], &["--play="]] {
      assert_eq!(w(bad), None, "{bad:?}");
    }
  }

  #[test]
  fn only_obeys_with_the_key() {
    assert_eq!(order("k jugar abc\n", "k"), Some(Order::Play("abc".into())));
    assert_eq!(order("k ver\n", "k"), Some(Order::Show));
    for bad in ["", "x ver", "k", "k borrar abc", "k jugar ../x", "k jugar", "GET / HTTP/1.1"] {
      assert_eq!(order(bad, "k"), None, "{bad}");
    }
  }

  #[test]
  fn the_second_one_hands_its_errand_to_the_first() {
    let dir = std::env::temp_dir().join(format!("metta-ventana-{}", uuid::Uuid::new_v4()));
    std::fs::create_dir_all(&dir).unwrap();
    assert!(!hand_over(&dir, None));
    // Un archivo de una sesión que ya no existe no impide abrirse.
    write_door(&dir.join(FILE), &Door { port: 1, key: "k".into() }).unwrap();
    assert!(!hand_over(&dir, None));
    let (tx, rx) = std::sync::mpsc::channel();
    listen(&dir, move |o| tx.send(o).unwrap()).unwrap();
    assert!(hand_over(&dir, Some("abc")));
    assert_eq!(rx.recv().unwrap(), Order::Nothing);
    assert_eq!(rx.recv().unwrap(), Order::Play("abc".into()));
    #[cfg(unix)]
    {
      use std::os::unix::fs::PermissionsExt;
      assert_eq!(std::fs::metadata(dir.join(FILE)).unwrap().permissions().mode() & 0o777, 0o600);
    }
    std::fs::remove_dir_all(dir).unwrap();
  }
}
