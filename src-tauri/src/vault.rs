//! Guarda las sesiones en el llavero del sistema: Administrador de credenciales
//! en Windows, Llaveros en macOS y Secret Service (GNOME, KDE) en Linux.
//!
//! Hay escritorios Linux sin llavero. Ahí se usa un archivo que solo puede leer
//! el usuario, como hacen otros launchers.

use std::path::{Path, PathBuf};
use std::sync::OnceLock;

const SERVICE: &str = "com.metta.launcher";
/// Windows no admite entradas de más de 2560 bytes y una sesión suele pasar de ahí.
const PART: usize = 2000;
const MAX_PARTS: usize = 32;

static FALLBACK: OnceLock<PathBuf> = OnceLock::new();

/// Carpeta para cuando no hay llavero. Se dice una vez, al arrancar.
pub fn init(app_data: &Path) {
  let _ = FALLBACK.set(app_data.join("sessions"));
}

/// Un sitio con entradas pequeñas. En las pruebas es un mapa.
trait Keys {
  fn set(&self, key: &str, value: &[u8]) -> Result<(), String>;
  fn get(&self, key: &str) -> Result<Option<Vec<u8>>, String>;
  fn delete(&self, key: &str) -> Result<(), String>;
}

struct SystemKeys;

#[cfg(not(target_os = "linux"))]
impl Keys for SystemKeys {
  fn set(&self, key: &str, value: &[u8]) -> Result<(), String> {
    entry(key)?.set_secret(value).map_err(|e| e.to_string())
  }

  fn get(&self, key: &str) -> Result<Option<Vec<u8>>, String> {
    match entry(key)?.get_secret() {
      Ok(v) => Ok(Some(v)),
      Err(keyring::Error::NoEntry) => Ok(None),
      Err(e) => Err(e.to_string()),
    }
  }

  fn delete(&self, key: &str) -> Result<(), String> {
    match entry(key)?.delete_credential() {
      Ok(()) | Err(keyring::Error::NoEntry) => Ok(()),
      Err(e) => Err(e.to_string()),
    }
  }
}

#[cfg(not(target_os = "linux"))]
fn entry(key: &str) -> Result<keyring::Entry, String> {
  keyring::Entry::new(SERVICE, key).map_err(|e| e.to_string())
}

#[cfg(target_os = "linux")]
impl Keys for SystemKeys {
  fn set(&self, key: &str, value: &[u8]) -> Result<(), String> {
    secrets::apart(|| secrets::Service::open()?.set(key, value))
  }

  fn get(&self, key: &str) -> Result<Option<Vec<u8>>, String> {
    secrets::apart(|| secrets::Service::open()?.get(key))
  }

  fn delete(&self, key: &str) -> Result<(), String> {
    // Si no hay llavero no hay nada que borrar, y eso no debe impedir quitar una cuenta.
    secrets::apart(|| secrets::Service::open().map_or(Ok(()), |s| s.delete(key)))
  }
}

/// El servicio de secretos de los escritorios Linux (GNOME Keyring, KWallet, KeePassXC…).
#[cfg(target_os = "linux")]
mod secrets {
  use super::SERVICE;
  use std::collections::HashMap;
  use std::time::Duration;
  use zbus::blocking::{Connection, MessageIterator};
  use zbus::zvariant::{OwnedObjectPath, OwnedValue, Value};
  use zbus::MatchRule;

  const BUS: &str = "org.freedesktop.secrets";
  const ROOT: &str = "/org/freedesktop/secrets";
  /// Lo que se espera a que el usuario escriba la contraseña del llavero.
  const PATIENCE: Duration = Duration::from_secs(120);

  /// Sesión, parámetros, valor y tipo.
  type Secret = (OwnedObjectPath, Vec<u8>, Vec<u8>, String);

  /// Aparte del hilo que atiende a la interfaz: el llavero puede quedarse esperando.
  pub fn apart<T: Send>(work: impl FnOnce() -> Result<T, String> + Send) -> Result<T, String> {
    std::thread::scope(|s| s.spawn(work).join()).map_err(|_| "el llavero falló".to_string())?
  }

  fn text(e: impl std::fmt::Display) -> String {
    e.to_string()
  }

  pub struct Service {
    bus: Connection,
    session: OwnedObjectPath,
  }

  impl Service {
    pub fn open() -> Result<Self, String> {
      let bus = Connection::session().map_err(text)?;
      let answer = bus.call_method(Some(BUS), ROOT, Some("org.freedesktop.Secret.Service"), "OpenSession", &("plain", Value::from(""))).map_err(text)?;
      let (_, session): (OwnedValue, OwnedObjectPath) = answer.body().deserialize().map_err(text)?;
      Ok(Self { bus, session })
    }

    fn call<B: serde::Serialize + zbus::zvariant::DynamicType>(&self, path: &OwnedObjectPath, interface: &str, method: &str, body: &B) -> Result<zbus::Message, String> {
      self.bus.call_method(Some(BUS), path.as_str(), Some(format!("org.freedesktop.Secret.{interface}").as_str()), method, body).map_err(text)
    }

    fn root() -> OwnedObjectPath {
      OwnedObjectPath::try_from(ROOT).expect("ruta fija")
    }

    /// Si el llavero necesita preguntar algo al usuario, espera la respuesta.
    fn answered(&self, prompt: &OwnedObjectPath) -> Result<(), String> {
      if prompt.as_str() == "/" {
        return Ok(());
      }
      let rule = MatchRule::builder()
        .msg_type(zbus::message::Type::Signal)
        .interface("org.freedesktop.Secret.Prompt")
        .and_then(|r| r.member("Completed"))
        .and_then(|r| r.path(prompt.as_str()))
        .map_err(text)?
        .build();
      let mut done = MessageIterator::for_match_rule(rule, &self.bus, Some(1)).map_err(text)?;
      self.call(prompt, "Prompt", "Prompt", &"")?;
      let (send, receive) = std::sync::mpsc::channel();
      std::thread::spawn(move || {
        let _ = send.send(done.next());
      });
      let message = receive.recv_timeout(PATIENCE).map_err(|_| "nadie respondió a la pregunta del llavero".to_string())?;
      let message = message.ok_or("el llavero se cerró")?.map_err(text)?;
      let (dismissed, _): (bool, OwnedValue) = message.body().deserialize().map_err(text)?;
      if dismissed { Err("no se dio permiso para usar el llavero".into()) } else { Ok(()) }
    }

    fn unlock(&self, path: &OwnedObjectPath) -> Result<(), String> {
      let answer = self.call(&Self::root(), "Service", "Unlock", &(vec![path],))?;
      let (_, prompt): (Vec<OwnedObjectPath>, OwnedObjectPath) = answer.body().deserialize().map_err(text)?;
      self.answered(&prompt)
    }

    fn attributes(key: &str) -> HashMap<&str, &str> {
      HashMap::from([("service", SERVICE), ("username", key)])
    }

    /// Las entradas con ese nombre, ya abiertas.
    fn find(&self, key: &str) -> Result<Vec<OwnedObjectPath>, String> {
      let answer = self.call(&Self::root(), "Service", "SearchItems", &(Self::attributes(key),))?;
      let (mut open, locked): (Vec<OwnedObjectPath>, Vec<OwnedObjectPath>) = answer.body().deserialize().map_err(text)?;
      for item in locked {
        self.unlock(&item)?;
        open.push(item);
      }
      Ok(open)
    }

    pub fn get(&self, key: &str) -> Result<Option<Vec<u8>>, String> {
      let Some(item) = self.find(key)?.into_iter().next() else { return Ok(None) };
      let answer = self.call(&item, "Item", "GetSecret", &(&self.session,))?;
      let (secret,): (Secret,) = answer.body().deserialize().map_err(text)?;
      Ok(Some(secret.2))
    }

    pub fn set(&self, key: &str, value: &[u8]) -> Result<(), String> {
      let answer = self.call(&Self::root(), "Service", "ReadAlias", &("default",))?;
      let collection: OwnedObjectPath = answer.body().deserialize().map_err(text)?;
      if collection.as_str() == "/" {
        return Err("el llavero no tiene ninguna colección".into());
      }
      self.unlock(&collection)?;
      let properties = HashMap::from([
        ("org.freedesktop.Secret.Item.Label", Value::from("Metta Launcher")),
        ("org.freedesktop.Secret.Item.Attributes", Value::from(Self::attributes(key))),
      ]);
      let secret = (&self.session, Vec::<u8>::new(), value, "application/octet-stream");
      let answer = self.call(&collection, "Collection", "CreateItem", &(properties, secret, true))?;
      let (_, prompt): (OwnedObjectPath, OwnedObjectPath) = answer.body().deserialize().map_err(text)?;
      self.answered(&prompt)
    }

    pub fn delete(&self, key: &str) -> Result<(), String> {
      for item in self.find(key)? {
        let answer = self.call(&item, "Item", "Delete", &())?;
        let prompt: OwnedObjectPath = answer.body().deserialize().map_err(text)?;
        self.answered(&prompt)?;
      }
      Ok(())
    }
  }
}

fn part_name(name: &str, i: usize) -> String {
  if i == 0 { name.to_string() } else { format!("{name}#{i}") }
}

/// La primera parte empieza por cuántas hay, para no leer restos de una sesión más larga.
fn put(keys: &dyn Keys, name: &str, value: &[u8]) -> Result<(), String> {
  let mut parts: Vec<&[u8]> = value.chunks(PART).collect();
  if parts.is_empty() {
    parts.push(&[]);
  }
  if parts.len() > MAX_PARTS {
    return Err("La sesión es demasiado grande.".into());
  }
  // La primera, al final: hasta entonces vale la sesión anterior o ninguna.
  for (i, part) in parts.iter().enumerate().rev() {
    let data = if i == 0 { [format!("{}\n", parts.len()).as_bytes(), part].concat() } else { part.to_vec() };
    keys.set(&part_name(name, i), &data)?;
  }
  Ok(())
}

fn take(keys: &dyn Keys, name: &str) -> Result<Option<Vec<u8>>, String> {
  let Some(first) = keys.get(name)? else { return Ok(None) };
  let Some(cut) = first.iter().position(|b| *b == b'\n') else { return Ok(None) };
  let Some(count) = std::str::from_utf8(&first[..cut]).ok().and_then(|n| n.parse::<usize>().ok()).filter(|n| (1..=MAX_PARTS).contains(n)) else {
    return Ok(None);
  };
  let mut out = first[cut + 1..].to_vec();
  for i in 1..count {
    match keys.get(&part_name(name, i))? {
      Some(part) => out.extend(part),
      None => return Ok(None),
    }
  }
  Ok(Some(out))
}

fn clear(keys: &dyn Keys, name: &str) -> Result<(), String> {
  for i in 0..MAX_PARTS {
    let key = part_name(name, i);
    if i > 0 && !matches!(keys.get(&key), Ok(Some(_))) {
      break;
    }
    keys.delete(&key)?;
  }
  Ok(())
}

fn file_of(dir: &Path, name: &str) -> PathBuf {
  dir.join(format!("{}.json", name.replace(|c: char| !c.is_ascii_alphanumeric() && c != '-', "_")))
}

fn write_private(path: &Path, value: &[u8]) -> Result<(), String> {
  use std::io::Write;
  let dir = path.parent().ok_or("Ruta no válida.")?;
  std::fs::create_dir_all(dir).map_err(|e| e.to_string())?;
  let tmp = path.with_extension("tmp");
  let mut options = std::fs::OpenOptions::new();
  options.write(true).create(true).truncate(true);
  #[cfg(unix)]
  {
    use std::os::unix::fs::{OpenOptionsExt, PermissionsExt};
    std::fs::set_permissions(dir, std::fs::Permissions::from_mode(0o700)).map_err(|e| e.to_string())?;
    options.mode(0o600);
  }
  let _ = std::fs::remove_file(&tmp);
  let mut file = options.open(&tmp).map_err(|e| e.to_string())?;
  file.write_all(value).and_then(|()| file.sync_all()).map_err(|e| e.to_string())?;
  std::fs::rename(&tmp, path).map_err(|e| e.to_string())
}

fn save_in(keys: &dyn Keys, dir: Option<&Path>, name: &str, value: &str) -> Result<(), String> {
  // Se vuelve a leer: hay llaveros que dicen que sí y no guardan nada.
  let stored = put(keys, name, value.as_bytes()).and_then(|()| take(keys, name)).map(|v| v.as_deref() == Some(value.as_bytes()));
  if stored == Ok(true) {
    if let Some(dir) = dir {
      let _ = std::fs::remove_file(file_of(dir, name));
    }
    return Ok(());
  }
  let why = stored.err().unwrap_or_else(|| "el llavero no guardó la sesión".into());
  let dir = dir.ok_or_else(|| format!("No se pudo guardar la sesión: {why}"))?;
  write_private(&file_of(dir, name), value.as_bytes()).map_err(|e| format!("No se pudo guardar la sesión: {why}; {e}"))
}

fn load_in(keys: &dyn Keys, dir: Option<&Path>, name: &str) -> Result<Option<String>, String> {
  // El archivo solo existe si la última vez falló el llavero: es más nuevo.
  if let Some(text) = dir.and_then(|d| std::fs::read_to_string(file_of(d, name)).ok()) {
    return Ok(Some(text));
  }
  match take(keys, name) {
    Ok(v) => Ok(v.and_then(|b| String::from_utf8(b).ok())),
    Err(e) => Err(format!("No se pudo abrir el llavero del sistema: {e}")),
  }
}

fn delete_in(keys: &dyn Keys, dir: Option<&Path>, name: &str) -> Result<(), String> {
  let mut had_file = false;
  if let Some(dir) = dir {
    had_file = std::fs::remove_file(file_of(dir, name)).is_ok();
  }
  match clear(keys, name) {
    // Sin llavero no había nada más que borrar.
    Err(_) if had_file => Ok(()),
    other => other,
  }
}

pub fn save(name: &str, value: &str) -> Result<(), String> {
  save_in(&SystemKeys, FALLBACK.get().map(PathBuf::as_path), name, value)
}

pub fn load(name: &str) -> Result<Option<String>, String> {
  load_in(&SystemKeys, FALLBACK.get().map(PathBuf::as_path), name)
}

pub fn delete(name: &str) -> Result<(), String> {
  delete_in(&SystemKeys, FALLBACK.get().map(PathBuf::as_path), name)
}

#[cfg(test)]
mod tests {
  use super::*;
  use std::cell::RefCell;
  use std::collections::BTreeMap;

  #[derive(Default)]
  struct Map(RefCell<BTreeMap<String, Vec<u8>>>);
  impl Keys for Map {
    fn set(&self, key: &str, value: &[u8]) -> Result<(), String> {
      assert!(value.len() <= 2560, "Windows no lo admitiría");
      self.0.borrow_mut().insert(key.into(), value.into());
      Ok(())
    }
    fn get(&self, key: &str) -> Result<Option<Vec<u8>>, String> {
      Ok(self.0.borrow().get(key).cloned())
    }
    fn delete(&self, key: &str) -> Result<(), String> {
      self.0.borrow_mut().remove(key);
      Ok(())
    }
  }

  /// Un escritorio sin llavero.
  struct Broken;
  impl Keys for Broken {
    fn set(&self, _: &str, _: &[u8]) -> Result<(), String> {
      Err("sin servicio".into())
    }
    fn get(&self, _: &str) -> Result<Option<Vec<u8>>, String> {
      Err("sin servicio".into())
    }
    fn delete(&self, _: &str) -> Result<(), String> {
      Err("sin servicio".into())
    }
  }

  /// El fallo que hubo: dice que guarda, pero no guarda.
  struct Liar;
  impl Keys for Liar {
    fn set(&self, _: &str, _: &[u8]) -> Result<(), String> {
      Ok(())
    }
    fn get(&self, _: &str) -> Result<Option<Vec<u8>>, String> {
      Ok(None)
    }
    fn delete(&self, _: &str) -> Result<(), String> {
      Ok(())
    }
  }

  fn dir() -> PathBuf {
    std::env::temp_dir().join(format!("metta-vault-{}", uuid::Uuid::new_v4()))
  }

  #[test]
  fn long_sessions_are_split_and_come_back_whole() {
    let keys = Map::default();
    for size in [0, 1, PART - 1, PART, PART + 1, 9000, 40] {
      let text = "ñ".repeat(size / 2) + &"x".repeat(size % 2);
      save_in(&keys, None, "minecraft:a", &text).unwrap();
      assert_eq!(load_in(&keys, None, "minecraft:a").unwrap(), Some(text));
    }
    delete_in(&keys, None, "minecraft:a").unwrap();
    assert_eq!(load_in(&keys, None, "minecraft:a").unwrap(), None);
    assert!(save_in(&keys, None, "b", &"x".repeat(PART * (MAX_PARTS + 1))).is_err());
  }

  #[test]
  fn without_a_keyring_a_private_file_is_used() {
    for keys in [&Broken as &dyn Keys, &Liar] {
      let d = dir();
      save_in(keys, Some(&d), "minecraft:a/../b", "secreto").unwrap();
      let file = d.join("minecraft_a____b.json");
      assert!(file.is_file(), "no se sale de la carpeta");
      #[cfg(unix)]
      {
        use std::os::unix::fs::PermissionsExt;
        assert_eq!(std::fs::metadata(&file).unwrap().permissions().mode() & 0o777, 0o600);
        assert_eq!(std::fs::metadata(&d).unwrap().permissions().mode() & 0o777, 0o700);
      }
      assert_eq!(load_in(keys, Some(&d), "minecraft:a/../b").unwrap().as_deref(), Some("secreto"));
      delete_in(keys, Some(&d), "minecraft:a/../b").unwrap();
      assert!(!file.exists());
      std::fs::remove_dir_all(d).unwrap();
      assert!(save_in(keys, None, "a", "x").unwrap_err().contains("guardar la sesión"));
    }
  }

  #[test]
  fn once_the_keyring_works_the_file_goes_away() {
    let d = dir();
    save_in(&Broken, Some(&d), "a", "vieja").unwrap();
    let keys = Map::default();
    assert_eq!(load_in(&keys, Some(&d), "a").unwrap().as_deref(), Some("vieja"));
    save_in(&keys, Some(&d), "a", "nueva").unwrap();
    assert!(!file_of(&d, "a").exists());
    assert_eq!(load_in(&keys, Some(&d), "a").unwrap().as_deref(), Some("nueva"));
    std::fs::remove_dir_all(d).unwrap();
  }

  /// Con un llavero de verdad: `dbus-run-session` con uno propio, nunca el del usuario.
  #[test]
  #[ignore]
  fn live_system_keyring() {
    assert!(std::env::var("METTA_PRIVATE_KEYRING").is_ok(), "solo en una sesión aparte");
    let text = "s".repeat(5000);
    save_in(&SystemKeys, None, "minecraft:prueba", &text).unwrap();
    assert_eq!(load_in(&SystemKeys, None, "minecraft:prueba").unwrap(), Some(text));
    delete_in(&SystemKeys, None, "minecraft:prueba").unwrap();
    assert_eq!(load_in(&SystemKeys, None, "minecraft:prueba").unwrap(), None);
  }
}
