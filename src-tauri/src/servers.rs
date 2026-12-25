//! Servidores: lista de `servers.dat`, registros SRV y ping de estado (Server List Ping).

use crate::nbt::{Compound, Document, Tag};
use crate::packs::strip_formatting;
use serde::{Deserialize, Serialize};
use std::path::Path;
use std::time::{Duration, Instant};
use tokio::io::{AsyncReadExt, AsyncWriteExt};
use tokio::net::{TcpStream, UdpSocket};

pub const DEFAULT_PORT: u16 = 25565;
const TIMEOUT: Duration = Duration::from_secs(6);
const MAX_PACKET: usize = 2 * 1024 * 1024;

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct SavedServer {
  pub name: String,
  pub address: String,
  /// PNG en base64, como lo guarda Minecraft.
  #[serde(default)]
  pub icon: Option<String>,
  /// `None` = preguntar, `Some(true)` = aceptar paquetes de recursos.
  #[serde(default)]
  pub accept_textures: Option<bool>,
}

#[derive(Debug, Clone, Serialize, Default)]
#[serde(rename_all = "camelCase")]
pub struct ServerStatus {
  pub address: String,
  pub online: bool,
  pub latency_ms: Option<u64>,
  pub motd: Option<String>,
  pub version: Option<String>,
  pub protocol: Option<i64>,
  pub players_online: Option<i64>,
  pub players_max: Option<i64>,
  pub player_sample: Vec<String>,
  pub icon: Option<String>,
  pub error: Option<String>,
}

/// Separa `host`, `host:puerto` y `[ipv6]:puerto`. `None` en el puerto = no indicado.
pub fn parse_address(raw: &str) -> Result<(String, Option<u16>), String> {
  let bad = || format!("Dirección de servidor no válida: «{raw}»");
  let s = raw.trim();
  let (host, port) = if let Some(rest) = s.strip_prefix('[') {
    let (host, tail) = rest.split_once(']').ok_or_else(bad)?;
    let port = match tail.strip_prefix(':') {
      Some(p) => Some(p),
      None if tail.is_empty() => None,
      None => return Err(bad()),
    };
    (host, port)
  } else if s.matches(':').count() > 1 {
    (s, None)
  } else {
    match s.split_once(':') {
      Some((h, p)) => (h, Some(p)),
      None => (s, None),
    }
  };
  if host.is_empty() || host.len() > 253 || host.contains(|c: char| c.is_whitespace() || c == '/') {
    return Err(bad());
  }
  let port = match port {
    Some(p) => Some(p.parse::<u16>().ok().filter(|p| *p > 0).ok_or_else(bad)?),
    None => None,
  };
  Ok((host.to_string(), port))
}

// ─── servers.dat ─────────────────────────────────────────────────────────────

pub fn read_saved(instance: &Path) -> Result<Vec<SavedServer>, String> {
  let path = instance.join("servers.dat");
  if !path.is_file() {
    return Ok(Vec::new());
  }
  let doc = Document::read_file(&path)?;
  let list = doc.root.get("servers").and_then(Tag::as_list).unwrap_or(&[]);
  Ok(
    list
      .iter()
      .filter_map(Tag::as_compound)
      .filter(|c| c.get("hidden").and_then(Tag::as_bool) != Some(true))
      .map(|c| {
        let text = |k: &str| c.get(k).and_then(Tag::as_str).map(String::from);
        SavedServer {
          name: text("name").unwrap_or_default(),
          address: text("ip").unwrap_or_default(),
          icon: text("icon").filter(|s| !s.is_empty()),
          accept_textures: c.get("acceptTextures").and_then(Tag::as_bool),
        }
      })
      .collect(),
  )
}

/// Guarda la lista completa. Conserva los campos que el launcher no conoce.
pub fn write_saved(instance: &Path, servers: &[SavedServer]) -> Result<(), String> {
  for s in servers {
    parse_address(&s.address)?;
  }
  let path = instance.join("servers.dat");
  let mut doc = if path.is_file() {
    Document::read_file(&path)?
  } else {
    Document { name: String::new(), root: Compound::new() }
  };
  let mut old: Vec<Compound> = match doc.root.remove("servers") {
    Some(Tag::List(items)) => items
      .into_iter()
      .filter_map(|t| match t {
        Tag::Compound(c) => Some(c),
        _ => None,
      })
      .collect(),
    _ => Vec::new(),
  };
  let mut out = Vec::with_capacity(servers.len());
  for s in servers {
    let known = old
      .iter()
      .position(|c| c.get("ip").and_then(Tag::as_str) == Some(s.address.trim()));
    let mut c = known.map(|at| old.remove(at)).unwrap_or_default();
    c.set("name", Tag::String(s.name.trim().to_string()));
    c.set("ip", Tag::String(s.address.trim().to_string()));
    match &s.icon {
      Some(icon) => c.set("icon", Tag::String(icon.clone())),
      None => {
        c.remove("icon");
      }
    }
    match s.accept_textures {
      Some(v) => c.set("acceptTextures", Tag::Byte(v as i8)),
      None => {
        c.remove("acceptTextures");
      }
    }
    out.push(Tag::Compound(c));
  }
  // Los servidores ocultos (conexión directa) no se muestran, pero tampoco se pierden.
  out.extend(
    old
      .into_iter()
      .filter(|c| c.get("hidden").and_then(Tag::as_bool) == Some(true))
      .map(Tag::Compound),
  );
  doc.root.set("servers", Tag::List(out));
  doc.write_file(&path, false)
}

// ─── Protocolo ───────────────────────────────────────────────────────────────

fn write_varint(out: &mut Vec<u8>, value: i32) {
  let mut v = value as u32;
  loop {
    let byte = (v & 0x7f) as u8;
    v >>= 7;
    if v == 0 {
      out.push(byte);
      return;
    }
    out.push(byte | 0x80);
  }
}

fn take_varint(buf: &mut &[u8]) -> Result<i32, String> {
  let mut out = 0u32;
  for i in 0..5 {
    let (first, rest) = buf.split_first().ok_or("Respuesta incompleta.")?;
    *buf = rest;
    out |= ((first & 0x7f) as u32) << (7 * i);
    if first & 0x80 == 0 {
      return Ok(out as i32);
    }
  }
  Err("Número no válido en la respuesta.".into())
}

fn packet(id: i32, body: &[u8]) -> Vec<u8> {
  let mut data = Vec::with_capacity(body.len() + 5);
  write_varint(&mut data, id);
  data.extend_from_slice(body);
  let mut out = Vec::with_capacity(data.len() + 5);
  write_varint(&mut out, data.len() as i32);
  out.extend_from_slice(&data);
  out
}

async fn read_packet(stream: &mut TcpStream) -> Result<Vec<u8>, String> {
  let mut head = Vec::with_capacity(5);
  loop {
    head.push(stream.read_u8().await.map_err(|e| e.to_string())?);
    if head.last().unwrap() & 0x80 == 0 {
      break;
    }
    if head.len() >= 5 {
      return Err("El servidor no habla el protocolo de Minecraft.".into());
    }
  }
  let len = take_varint(&mut head.as_slice())?;
  let len = usize::try_from(len)
    .ok()
    .filter(|n| *n > 0 && *n <= MAX_PACKET)
    .ok_or("Respuesta con un tamaño no válido.")?;
  let mut body = vec![0; len];
  stream.read_exact(&mut body).await.map_err(|e| e.to_string())?;
  Ok(body)
}

fn motd_text(v: &serde_json::Value) -> String {
  let text = match v {
    serde_json::Value::String(s) => s.clone(),
    serde_json::Value::Array(a) => a.iter().map(motd_text).collect(),
    serde_json::Value::Object(o) => {
      let own = ["text", "translate"]
        .iter()
        .find_map(|k| o.get(*k).and_then(|t| t.as_str()))
        .unwrap_or("")
        .to_string();
      let extra: String = o
        .get("extra")
        .and_then(|e| e.as_array())
        .map(|a| a.iter().map(motd_text).collect())
        .unwrap_or_default();
      own + &extra
    }
    _ => String::new(),
  };
  strip_formatting(&text)
}

fn parse_status(json: &serde_json::Value) -> ServerStatus {
  ServerStatus {
    online: true,
    motd: Some(motd_text(&json["description"]).trim().to_string()).filter(|s| !s.is_empty()),
    version: json["version"]["name"].as_str().map(strip_formatting),
    protocol: json["version"]["protocol"].as_i64(),
    players_online: json["players"]["online"].as_i64(),
    players_max: json["players"]["max"].as_i64(),
    player_sample: json["players"]["sample"]
      .as_array()
      .map(|a| {
        a.iter()
          .filter_map(|p| p["name"].as_str())
          .map(strip_formatting)
          .filter(|n| !n.trim().is_empty())
          .take(20)
          .collect()
      })
      .unwrap_or_default(),
    icon: json["favicon"]
      .as_str()
      .filter(|s| s.starts_with("data:image/png;base64,") && s.len() < 200_000)
      .map(|s| s.replace('\n', "")),
    ..Default::default()
  }
}

async fn query(host: &str, port: u16, shown_host: &str) -> Result<ServerStatus, String> {
  let mut stream = TcpStream::connect((host, port))
    .await
    .map_err(|e| match e.kind() {
      std::io::ErrorKind::ConnectionRefused => "El servidor rechazó la conexión.".to_string(),
      _ => format!("No se pudo conectar: {e}"),
    })?;
  let _ = stream.set_nodelay(true);
  let mut body = Vec::new();
  write_varint(&mut body, -1);
  write_varint(&mut body, shown_host.len() as i32);
  body.extend_from_slice(shown_host.as_bytes());
  body.extend_from_slice(&port.to_be_bytes());
  write_varint(&mut body, 1);
  let mut hello = packet(0, &body);
  hello.extend(packet(0, &[]));
  stream.write_all(&hello).await.map_err(|e| e.to_string())?;

  let raw = read_packet(&mut stream).await?;
  let mut cur = raw.as_slice();
  if take_varint(&mut cur)? != 0 {
    return Err("Respuesta de estado inesperada.".into());
  }
  let len = usize::try_from(take_varint(&mut cur)?).unwrap_or(usize::MAX);
  let text = cur.get(..len).ok_or("Respuesta de estado incompleta.")?;
  let json: serde_json::Value =
    serde_json::from_slice(text).map_err(|e| format!("Estado ilegible: {e}"))?;
  let mut status = parse_status(&json);

  let started = Instant::now();
  let ping = packet(1, &7_i64.to_be_bytes());
  if stream.write_all(&ping).await.is_ok() && read_packet(&mut stream).await.is_ok() {
    status.latency_ms = Some(started.elapsed().as_millis() as u64);
  }
  Ok(status)
}

pub async fn status(address: &str) -> ServerStatus {
  let attempt = async {
    let (host, port) = parse_address(address)?;
    // Un puerto explícito o una IP no usan registros SRV, igual que en el juego.
    let target = match port {
      None if host.parse::<std::net::IpAddr>().is_err() => lookup_srv(&host).await,
      _ => None,
    };
    let (connect, port) = target.unwrap_or_else(|| (host.clone(), port.unwrap_or(DEFAULT_PORT)));
    query(&connect, port, &host).await
  };
  let result = tokio::time::timeout(TIMEOUT, attempt)
    .await
    .unwrap_or_else(|_| Err("El servidor no respondió a tiempo.".into()));
  let mut status = result.unwrap_or_else(|e| ServerStatus { error: Some(e), ..Default::default() });
  status.address = address.trim().to_string();
  status
}

// ─── SRV (_minecraft._tcp) ───────────────────────────────────────────────────

#[cfg(unix)]
fn nameservers() -> Vec<String> {
  std::fs::read_to_string("/etc/resolv.conf")
    .unwrap_or_default()
    .lines()
    .filter_map(|l| l.trim().strip_prefix("nameserver")?.split_whitespace().next())
    .map(String::from)
    .take(2)
    .collect()
}

#[cfg(windows)]
fn nameservers() -> Vec<String> {
  use winreg::{enums::HKEY_LOCAL_MACHINE, RegKey};
  let base = r"SYSTEM\CurrentControlSet\Services\Tcpip\Parameters\Interfaces";
  let Ok(root) = RegKey::predef(HKEY_LOCAL_MACHINE).open_subkey(base) else {
    return Vec::new();
  };
  let mut out = Vec::new();
  for key in root.enum_keys().flatten() {
    let Ok(iface) = root.open_subkey(key) else { continue };
    for field in ["NameServer", "DhcpNameServer"] {
      let value: String = iface.get_value(field).unwrap_or_default();
      out.extend(value.split([',', ' ']).filter(|s| !s.is_empty()).map(String::from));
    }
  }
  out.dedup();
  out.truncate(3);
  out
}

fn srv_query(host: &str, id: u16) -> Option<Vec<u8>> {
  let mut out = Vec::with_capacity(64);
  out.extend_from_slice(&id.to_be_bytes());
  // Consulta recursiva con una sola pregunta.
  out.extend_from_slice(&[1, 0, 0, 1, 0, 0, 0, 0, 0, 0]);
  for label in "_minecraft._tcp".split('.').chain(host.trim_end_matches('.').split('.')) {
    if label.is_empty() || label.len() > 63 || !label.is_ascii() {
      return None;
    }
    out.push(label.len() as u8);
    out.extend_from_slice(label.as_bytes());
  }
  out.extend_from_slice(&[0, 0, 33, 0, 1]);
  Some(out)
}

/// Lee un nombre DNS, con compresión. Devuelve el nombre y dónde sigue el mensaje.
fn dns_name(msg: &[u8], mut at: usize) -> Option<(String, usize)> {
  let mut labels: Vec<String> = Vec::new();
  let mut next = None;
  for _ in 0..64 {
    let len = *msg.get(at)? as usize;
    if len == 0 {
      return Some((labels.join("."), next.unwrap_or(at + 1)));
    }
    if len & 0xc0 == 0xc0 {
      let low = *msg.get(at + 1)? as usize;
      next.get_or_insert(at + 2);
      at = ((len & 0x3f) << 8) | low;
      continue;
    }
    labels.push(String::from_utf8_lossy(msg.get(at + 1..at + 1 + len)?).to_string());
    at += 1 + len;
  }
  None
}

fn parse_srv(msg: &[u8], id: u16) -> Option<(String, u16)> {
  let u16_at = |i: usize| Some(u16::from_be_bytes([*msg.get(i)?, *msg.get(i + 1)?]));
  if u16_at(0)? != id || msg.get(3)? & 0x0f != 0 {
    return None;
  }
  let (questions, answers) = (u16_at(4)?, u16_at(6)?);
  let mut at = 12;
  for _ in 0..questions {
    at = dns_name(msg, at)?.1 + 4;
  }
  let mut best: Option<(u16, u16, String, u16)> = None;
  for _ in 0..answers {
    at = dns_name(msg, at)?.1;
    let kind = u16_at(at)?;
    let len = u16_at(at + 8)? as usize;
    let data = at + 10;
    if kind == 33 {
      let (priority, weight, port) = (u16_at(data)?, u16_at(data + 2)?, u16_at(data + 4)?);
      let target = dns_name(msg, data + 6)?.0;
      let better = best
        .as_ref()
        .map_or(true, |(p, w, _, _)| (priority, std::cmp::Reverse(weight)) < (*p, std::cmp::Reverse(*w)));
      if better && !target.is_empty() && port > 0 {
        best = Some((priority, weight, target, port));
      }
    }
    at = data + len;
  }
  best.map(|(_, _, target, port)| (target, port))
}

async fn lookup_srv(host: &str) -> Option<(String, u16)> {
  let id = (uuid::Uuid::new_v4().as_u128() & 0xffff) as u16;
  let question = srv_query(host, id)?;
  for server in nameservers() {
    let ip: std::net::IpAddr = match server.split('%').next()?.parse() {
      Ok(ip) => ip,
      Err(_) => continue,
    };
    let bind = if ip.is_ipv4() { "0.0.0.0:0" } else { "[::]:0" };
    let ask = async {
      let socket = UdpSocket::bind(bind).await.ok()?;
      socket.connect((ip, 53)).await.ok()?;
      socket.send(&question).await.ok()?;
      let mut buf = vec![0; 4096];
      let n = socket.recv(&mut buf).await.ok()?;
      buf.truncate(n);
      Some(buf)
    };
    if let Ok(Some(reply)) = tokio::time::timeout(Duration::from_millis(1500), ask).await {
      return parse_srv(&reply, id);
    }
  }
  None
}

#[cfg(test)]
mod tests {
  use super::*;

  #[test]
  fn addresses() {
    let p = |s: &str| parse_address(s).unwrap();
    assert_eq!(p(" play.x.net "), ("play.x.net".into(), None));
    assert_eq!(p("127.0.0.1:25570"), ("127.0.0.1".into(), Some(25570)));
    assert_eq!(p("[::1]:25565"), ("::1".into(), Some(25565)));
    assert_eq!(p("fe80::1"), ("fe80::1".into(), None));
    for bad in ["", "a:0", "a:99999", "a:b", "http://x", "a b", "[::1", "[::1]x"] {
      assert!(parse_address(bad).is_err(), "{bad}");
    }
  }

  #[test]
  fn varints() {
    for v in [0, 1, 127, 128, 255, 25565, i32::MAX, -1] {
      let mut out = Vec::new();
      write_varint(&mut out, v);
      let mut cur = out.as_slice();
      assert_eq!(take_varint(&mut cur).unwrap(), v);
      assert!(cur.is_empty());
    }
    assert!(take_varint(&mut [0xff; 6].as_slice()).is_err());
    assert!(take_varint(&mut [0x80].as_slice()).is_err());
  }

  #[test]
  fn saved_servers_keep_unknown_and_hidden_fields() {
    let dir = std::env::temp_dir().join(format!("metta-srv-{}", uuid::Uuid::new_v4()));
    std::fs::create_dir_all(&dir).unwrap();
    let entry = |name: &str, ip: &str, hidden: bool| {
      let mut c = Compound::new();
      c.set("name", Tag::String(name.into()));
      c.set("ip", Tag::String(ip.into()));
      c.set("raro", Tag::Int(5));
      c.set("hidden", Tag::Byte(hidden as i8));
      Tag::Compound(c)
    };
    let mut root = Compound::new();
    root.set("servers", Tag::List(vec![entry("A", "a.net", false), entry("B", "b.net", true)]));
    Document { name: String::new(), root }.write_file(&dir.join("servers.dat"), false).unwrap();

    let mut list = read_saved(&dir).unwrap();
    assert_eq!(list.len(), 1);
    list[0].name = "Amigos".into();
    list.push(SavedServer { name: "C".into(), address: "c.net:1".into(), icon: None, accept_textures: Some(true) });
    write_saved(&dir, &list).unwrap();
    assert_eq!(read_saved(&dir).unwrap(), list);
    let doc = Document::read_file(&dir.join("servers.dat")).unwrap();
    let raw = doc.root.get("servers").unwrap().as_list().unwrap();
    assert_eq!(raw.len(), 3);
    assert_eq!(raw[0].as_compound().unwrap().get("raro"), Some(&Tag::Int(5)));
    std::fs::remove_dir_all(dir).unwrap();
  }

  #[test]
  fn status_json_variants() {
    let json = serde_json::json!({
      "description": {"text": "§aHola ", "extra": [{"text": "mundo"}, "!"]},
      "version": {"name": "Paper 1.21.8", "protocol": 772},
      "players": {"online": 3, "max": 20, "sample": [{"name": "Ana", "id": "x"}]},
    });
    let s = parse_status(&json);
    assert_eq!(s.motd.as_deref(), Some("Hola mundo!"));
    assert_eq!((s.players_online, s.players_max), (Some(3), Some(20)));
    assert_eq!(s.player_sample, ["Ana"]);
    assert!(parse_status(&serde_json::json!({})).motd.is_none());
  }

  #[test]
  fn srv_answer_with_compression() {
    let id = 0x1234;
    let mut msg = srv_query("x.net", id).unwrap();
    msg[2] = 0x81;
    msg[3] = 0x80;
    msg[7] = 1;
    // Puntero a la pregunta, SRV, IN, TTL, longitud, prioridad 0, peso 5, puerto 25599.
    msg.extend_from_slice(&[0xc0, 12, 0, 33, 0, 1, 0, 0, 0, 60, 0, 13, 0, 0, 0, 5, 0x63, 0xff]);
    msg.extend_from_slice(&[4, b'h', b'o', b's', b't', 0xc0, 28]);
    assert_eq!(parse_srv(&msg, id), Some(("host.x.net".into(), 25599)));
    assert_eq!(parse_srv(&msg, 1), None);
    for cut in 0..msg.len() {
      let _ = parse_srv(&msg[..cut], id);
    }
  }

  #[tokio::test]
  async fn pings_a_real_socket() {
    let listener = tokio::net::TcpListener::bind("127.0.0.1:0").await.unwrap();
    let port = listener.local_addr().unwrap().port();
    tokio::spawn(async move {
      let (mut s, _) = listener.accept().await.unwrap();
      read_packet(&mut s).await.unwrap();
      read_packet(&mut s).await.unwrap();
      let json = br#"{"description":"Prueba","players":{"online":1,"max":2}}"#;
      let mut body = Vec::new();
      write_varint(&mut body, json.len() as i32);
      body.extend_from_slice(json);
      s.write_all(&packet(0, &body)).await.unwrap();
      let ping = read_packet(&mut s).await.unwrap();
      s.write_all(&packet(1, &ping[1..])).await.unwrap();
    });
    let st = status(&format!("127.0.0.1:{port}")).await;
    assert!(st.online, "{:?}", st.error);
    assert_eq!(st.motd.as_deref(), Some("Prueba"));
    assert!(st.latency_ms.is_some());
  }

  #[tokio::test]
  #[ignore = "necesita internet"]
  async fn live_public_server_answers() {
    let st = status("mc.hypixel.net").await;
    assert!(st.online, "{:?}", st.error);
    assert!(st.players_max.unwrap_or(0) > 0);
  }
}
