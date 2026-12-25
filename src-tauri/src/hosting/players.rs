//! Permisos de jugadores: operadores, lista blanca y expulsados.

use super::process;
use crate::paths;
use serde::{Deserialize, Serialize};
use serde_json::{json, Value};
use std::collections::BTreeMap;
use std::path::Path;

#[derive(Debug, Clone, Copy, Deserialize, PartialEq)]
#[serde(rename_all = "camelCase")]
pub enum List {
  Op,
  Whitelist,
  Ban,
}

impl List {
  fn file(self) -> &'static str {
    match self {
      List::Op => "ops.json",
      List::Whitelist => "whitelist.json",
      List::Ban => "banned-players.json",
    }
  }

  fn command(self, name: &str, add: bool, reason: &str) -> String {
    let text = match (self, add) {
      (List::Op, true) => format!("op {name}"),
      (List::Op, false) => format!("deop {name}"),
      (List::Whitelist, true) => format!("whitelist add {name}"),
      (List::Whitelist, false) => format!("whitelist remove {name}"),
      (List::Ban, true) => format!("ban {name} {reason}"),
      (List::Ban, false) => format!("pardon {name}"),
    };
    text.trim_end().to_string()
  }
}

#[derive(Debug, Clone, Serialize, Default, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct Player {
  pub name: String,
  pub uuid: Option<String>,
  pub op: bool,
  pub whitelisted: bool,
  pub banned: bool,
  pub ban_reason: Option<String>,
}

fn entries(dir: &Path, file: &str) -> Vec<Value> {
  std::fs::read(dir.join(file)).ok().and_then(|raw| serde_json::from_slice(&raw).ok()).unwrap_or_default()
}

/// Todos los que han entrado alguna vez o están en alguna lista.
pub fn list(dir: &Path) -> Vec<Player> {
  let mut out: BTreeMap<String, Player> = BTreeMap::new();
  let mut visit = |file: &str, mark: &dyn Fn(&mut Player, &Value)| {
    for e in entries(dir, file) {
      let Some(name) = e["name"].as_str().filter(|n| !n.is_empty()) else {
        continue;
      };
      let p = out.entry(name.to_lowercase()).or_insert_with(|| Player { name: name.into(), ..Default::default() });
      if p.uuid.is_none() {
        p.uuid = e["uuid"].as_str().map(str::to_string);
      }
      mark(p, &e);
    }
  };
  visit("usercache.json", &|_, _| {});
  visit(List::Op.file(), &|p, _| p.op = true);
  visit(List::Whitelist.file(), &|p, _| p.whitelisted = true);
  visit(List::Ban.file(), &|p, e| {
    p.banned = true;
    p.ban_reason = e["reason"].as_str().map(str::to_string);
  });
  out.into_values().collect()
}

/// Con el servidor apagado se cambia el archivo directamente.
fn edit_file(dir: &Path, list: List, name: &str, uuid: &str, add: bool, reason: &str) -> Result<(), String> {
  let file = dir.join(list.file());
  // Un archivo ilegible no se pisa: podría tener la lista entera.
  if file.is_file() && std::fs::read(&file).ok().and_then(|r| serde_json::from_slice::<Vec<Value>>(&r).ok()).is_none() {
    return Err(format!("{} está dañado y no se puede cambiar.", list.file()));
  }
  let mut all = entries(dir, list.file());
  all.retain(|e| {
    let same_name = e["name"].as_str().is_some_and(|n| n.eq_ignore_ascii_case(name));
    !same_name && (uuid.is_empty() || e["uuid"].as_str() != Some(uuid))
  });
  if add {
    all.push(match list {
      List::Op => json!({ "uuid": uuid, "name": name, "level": 4, "bypassesPlayerLimit": false }),
      List::Whitelist => json!({ "uuid": uuid, "name": name }),
      List::Ban => json!({
        "uuid": uuid,
        "name": name,
        "created": chrono::Utc::now().format("%Y-%m-%d %H:%M:%S +0000").to_string(),
        "source": "Metta Launcher",
        "expires": "forever",
        "reason": if reason.is_empty() { "Expulsado por el dueño del servidor." } else { reason },
      }),
    });
  }
  let raw = serde_json::to_vec_pretty(&all).map_err(|e| e.to_string())?;
  paths::write_atomic(&file, &raw)
}

/// Identificador que tendrá el jugador en este servidor.
async fn uuid_of(http: &reqwest::Client, dir: &Path, name: &str, online: bool) -> Result<String, String> {
  if !online {
    return Ok(crate::auth::offline_uuid(name).to_string());
  }
  // Si el servidor estuvo sin comprobar cuentas, lo apuntado es el identificador inventado
  // (versión 3): con las cuentas de verdad ese permiso no valdría para nadie.
  let real = |u: &String| uuid::Uuid::parse_str(u).map_or(true, |u| u.get_version_num() != 3);
  if let Some(known) = list(dir).into_iter().find(|p| p.name.eq_ignore_ascii_case(name)).and_then(|p| p.uuid).filter(real) {
    return Ok(known);
  }
  let res = http
    .get(format!("https://api.mojang.com/users/profiles/minecraft/{name}"))
    .send()
    .await
    .map_err(|_| "Sin conexión: no se pudo comprobar esa cuenta.".to_string())?;
  if !res.status().is_success() {
    return Err(format!("No existe ninguna cuenta de Minecraft llamada «{name}»."));
  }
  let body: Value = res.json().await.map_err(|e| e.to_string())?;
  body["id"]
    .as_str()
    .and_then(|id| uuid::Uuid::parse_str(id).ok())
    .map(|u| u.to_string())
    .ok_or_else(|| "Mojang respondió algo inesperado. Prueba otra vez.".into())
}

pub async fn set(
  http: &reqwest::Client,
  id: &str,
  dir: &Path,
  list: List,
  name: &str,
  add: bool,
  reason: &str,
) -> Result<(), String> {
  let name = name.trim();
  let bare = name.trim_start_matches(['.', '*']);
  if bare.is_empty() || name.len() > 20 || !bare.bytes().all(|b| b.is_ascii_alphanumeric() || b == b'_') {
    return Err("Ese nombre no es válido: solo letras, números y guion bajo.".into());
  }
  let reason = reason.replace(['\n', '\r'], " ");
  if process::is_on(id) {
    return process::send(id, &list.command(name, add, reason.trim()));
  }
  let online = super::properties::read(dir).get("online-mode").map_or(true, |v| v != "false");
  let uuid = if add { uuid_of(http, dir, name, online).await? } else { String::new() };
  edit_file(dir, list, name, &uuid, add, reason.trim())
}

#[cfg(test)]
mod tests {
  use super::*;

  fn dir() -> std::path::PathBuf {
    let p = std::env::temp_dir().join(format!("metta-players-{}", uuid::Uuid::new_v4()));
    std::fs::create_dir_all(&p).unwrap();
    p
  }

  #[tokio::test]
  async fn lists_are_edited_while_off() {
    let d = dir();
    std::fs::write(d.join("server.properties"), "online-mode=false\n").unwrap();
    std::fs::write(d.join("usercache.json"), r#"[{"name":"Luis","uuid":"u1","expiresOn":"x"}]"#).unwrap();
    let http = reqwest::Client::new();
    for list in [List::Op, List::Whitelist] {
      set(&http, "apagado", &d, list, "Ana", true, "").await.unwrap();
      set(&http, "apagado", &d, list, "ana", true, "").await.unwrap();
    }
    set(&http, "apagado", &d, List::Ban, "Luis", true, "rompió\ntodo").await.unwrap();
    let all = list(&d);
    assert_eq!(all.len(), 2);
    assert!(all[0].op && all[0].whitelisted && !all[0].banned);
    assert_eq!(all[0].uuid.as_deref().map(str::len), Some(36));
    assert_eq!(all[1].ban_reason.as_deref(), Some("rompió todo"));
    set(&http, "apagado", &d, List::Op, "ANA", false, "").await.unwrap();
    assert!(!list(&d)[0].op);
    assert!(set(&http, "apagado", &d, List::Op, "a b", true, "").await.is_err());
    std::fs::remove_dir_all(d).unwrap();
  }

  #[tokio::test]
  async fn made_up_ids_are_not_used_with_real_accounts() {
    let d = dir();
    let (fake, real) = (crate::auth::offline_uuid("Ana").to_string(), "069a79f4-44e9-4726-a5be-fca90e38aaf5");
    std::fs::write(d.join("usercache.json"), format!(r#"[{{"name":"Ana","uuid":"{fake}"}},{{"name":"Notch","uuid":"{real}"}}]"#)).unwrap();
    // Sin red: solo puede contestar con lo que ya sabe.
    let http = reqwest::Client::builder().proxy(reqwest::Proxy::all("http://127.0.0.1:9").unwrap()).build().unwrap();
    assert_eq!(uuid_of(&http, &d, "notch", true).await.unwrap(), real);
    assert!(uuid_of(&http, &d, "Ana", true).await.is_err());
    assert_eq!(uuid_of(&http, &d, "Ana", false).await.unwrap(), fake);
    std::fs::remove_dir_all(d).unwrap();
  }

  #[test]
  fn damaged_lists_are_not_overwritten() {
    let d = dir();
    std::fs::write(d.join("ops.json"), "[{roto").unwrap();
    assert!(edit_file(&d, List::Op, "Ana", "u", true, "").is_err());
    assert_eq!(std::fs::read_to_string(d.join("ops.json")).unwrap(), "[{roto");
    std::fs::remove_dir_all(d).unwrap();
  }

  #[test]
  fn commands_have_no_loose_spaces() {
    assert_eq!(List::Ban.command("Ana", true, ""), "ban Ana");
    assert_eq!(List::Whitelist.command("Ana", false, ""), "whitelist remove Ana");
  }
}
