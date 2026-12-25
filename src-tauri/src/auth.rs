use crate::{db::Db, vault};
use reqwest::Client;
use serde::{Deserialize, Serialize};
use serde_json::json;
use uuid::Uuid;

const DEFAULT_MS_CLIENT_ID: &str = "00000000402b5328";
/// Fallo de red, no de la cuenta: con la sesión guardada aún se puede jugar en solitario.
const OFFLINE: &str = "No se pudo conectar con Microsoft.";

/// Explica por qué Xbox no deja entrar, a partir de su código `XErr`.
fn xsts_error(body: &str) -> String {
  let code = serde_json::from_str::<serde_json::Value>(body).ok().and_then(|v| v["XErr"].as_u64());
  match code {
    Some(2148916233) => "Esta cuenta de Microsoft no tiene perfil de Xbox. Créalo en xbox.com e inténtalo de nuevo.".into(),
    Some(2148916235) => "Xbox Live no está disponible en el país de esta cuenta.".into(),
    Some(2148916236 | 2148916237) => "Esta cuenta necesita verificar la edad en xbox.com.".into(),
    Some(2148916238) => "Es una cuenta infantil: un adulto tiene que añadirla a su grupo familiar de Microsoft.".into(),
    Some(code) => format!("Xbox rechazó el inicio de sesión (código {code})."),
    None => "Xbox rechazó el inicio de sesión.".into(),
  }
}

/// Minecraft respondió con un error: distingue la cuenta de una avería suya.
fn minecraft_error(step: &str, status: u16) -> String {
  match (step, status) {
    ("login", 403) => {
      "Mojang no ha autorizado el Client ID de Azure que usas. Bórralo en Ajustes para usar el del launcher.".into()
    }
    ("profile", 404) => {
      "Esta cuenta no tiene Minecraft Java, o aún no ha elegido nombre de jugador en minecraft.net.".into()
    }
    (_, 429) => "Demasiados intentos seguidos. Espera un minuto y vuelve a probar.".into(),
    (_, 500..=599) => format!("Los servidores de Minecraft no responden bien (error {status}). Prueba más tarde."),
    _ => format!("Minecraft rechazó el inicio de sesión (error {status})."),
  }
}

/// Con quién se inicia sesión. El identificador del launcher es de las cuentas
/// Microsoft de siempre y solo existe en login.live.com; los que registra cada uno
/// en Azure solo funcionan en login.microsoftonline.com.
#[derive(Debug, Clone, PartialEq)]
struct Flow {
  client_id: String,
}

impl Flow {
  fn new(client_id: Option<String>) -> Self {
    let client_id = client_id.map(|v| v.trim().to_string()).filter(|v| !v.is_empty()).unwrap_or_else(|| DEFAULT_MS_CLIENT_ID.into());
    Self { client_id }
  }

  fn from_settings(db: &Db) -> Self {
    Self::new(db.setting_get("microsoftClientId").ok().flatten())
  }

  /// Los de Azure son UUID; los antiguos, 16 cifras hexadecimales.
  fn legacy(&self) -> bool {
    self.client_id.len() == 16
  }

  fn start_url(&self) -> &'static str {
    if self.legacy() { "https://login.live.com/oauth20_connect.srf" } else { "https://login.microsoftonline.com/common/oauth2/v2.0/devicecode" }
  }

  fn token_url(&self) -> &'static str {
    if self.legacy() { "https://login.live.com/oauth20_token.srf" } else { "https://login.microsoftonline.com/common/oauth2/v2.0/token" }
  }

  fn scope(&self) -> &'static str {
    if self.legacy() { "service::user.auth.xboxlive.com::MBI_SSL" } else { "XboxLive.signin offline_access" }
  }

  /// Cómo se presenta el permiso ante Xbox, por orden de preferencia.
  fn tickets(&self, access: &str) -> Vec<String> {
    if self.legacy() { vec![format!("t={access}"), access.to_string()] } else { vec![format!("d={access}")] }
  }
}

fn form(fields: &[(&str, &str)]) -> String {
  fields.iter().map(|(k, v)| format!("{k}={}", urlencoding::encode(v))).collect::<Vec<_>>().join("&")
}

async fn post_form(client: &Client, url: &str, fields: &[(&str, &str)]) -> Result<reqwest::Response, reqwest::Error> {
  client.post(url).header("Content-Type", "application/x-www-form-urlencoded").body(form(fields)).send().await
}

pub fn format_uuid(raw: &str) -> String {
  let s: String = raw.chars().filter(|c| *c != '-').collect();
  if s.len() != 32 {
    return raw.to_string();
  }
  format!(
    "{}-{}-{}-{}-{}",
    &s[0..8],
    &s[8..12],
    &s[12..16],
    &s[16..20],
    &s[20..32]
  )
}

#[derive(Debug, Serialize, Deserialize, Clone)]
#[serde(rename_all = "camelCase")]
pub struct DeviceCodeStart {
  pub device_code: String,
  pub user_code: String,
  pub verification_uri: String,
  pub expires_in: i64,
  pub interval: i64,
}

#[derive(Debug, Deserialize)]
struct DeviceCodeResponse {
  device_code: String,
  user_code: String,
  verification_uri: String,
  expires_in: i64,
  interval: i64,
}

#[derive(Debug, Deserialize)]
struct PollErrorBody {
  error: String,
  error_description: Option<String>,
}

#[derive(Debug, Deserialize)]
struct TokenResponse {
  access_token: Option<String>,
  refresh_token: Option<String>,
  expires_in: Option<i64>,
}

#[derive(Debug, Serialize, Deserialize, Clone)]
#[serde(rename_all = "camelCase")]
pub struct MinecraftSession {
  pub access_token: String,
  pub uuid: String,
  pub username: String,
  pub user_type: String,
  pub xuid: Option<String>,
  pub expires_at_epoch_ms: Option<i64>,
}

pub async fn microsoft_start_device_flow(
  client: &Client,
  db: &Db,
) -> Result<DeviceCodeStart, String> {
  let flow = Flow::from_settings(db);
  let mut fields = vec![("client_id", flow.client_id.as_str()), ("scope", flow.scope())];
  if flow.legacy() {
    fields.push(("response_type", "device_code"));
  }
  let res = post_form(client, flow.start_url(), &fields).await.map_err(|_| OFFLINE.to_string())?;
  if res.status().is_client_error() {
    // No es la red: Microsoft no acepta el identificador.
    let why = res.json::<PollErrorBody>().await.ok().and_then(|e| poll_error(&e.error, e.error_description));
    return Err(why.unwrap_or_else(|| "Microsoft rechazó el inicio de sesión.".into()));
  }
  if !res.status().is_success() {
    return Err(OFFLINE.to_string());
  }
  let parsed: DeviceCodeResponse = res
    .json()
    .await
    .map_err(|_| OFFLINE.to_string())?;
  Ok(DeviceCodeStart {
    device_code: parsed.device_code,
    user_code: parsed.user_code,
    verification_uri: parsed.verification_uri,
    expires_in: parsed.expires_in,
    interval: parsed.interval.max(5),
  })
}

#[derive(Debug, Serialize)]
#[serde(tag = "kind", rename_all = "lowercase", rename_all_fields = "camelCase")]
pub enum MicrosoftAuthOutcome {
  Pending,
  Success {
    account_id: String,
    username: String,
    uuid: String,
  },
  Error { message: String },
}

/// `None`: la persona aún no ha terminado en el navegador.
fn poll_error(error: &str, description: Option<String>) -> Option<String> {
  Some(match error {
    "authorization_pending" | "slow_down" => return None,
    "authorization_declined" => "El inicio de sesión fue cancelado.".into(),
    "expired_token" | "bad_verification_code" | "code_expired" => "El código expiró. Vuelve a intentarlo.".into(),
    // La descripción de Microsoft trae identificadores internos a partir de la segunda línea.
    _ => description
      .and_then(|d| d.lines().next().map(|l| format!("Microsoft rechazó el inicio de sesión: {}", l.trim())))
      .unwrap_or_else(|| format!("Microsoft rechazó el inicio de sesión ({error}).")),
  })
}

pub async fn microsoft_poll_device_code(
  client: &Client,
  db: &Db,
  device_code: &str,
) -> Result<MicrosoftAuthOutcome, String> {
  let flow = Flow::from_settings(db);
  let fields = [("grant_type", "urn:ietf:params:oauth:grant-type:device_code"), ("client_id", flow.client_id.as_str()), ("device_code", device_code)];
  let Ok(res) = post_form(client, flow.token_url(), &fields).await
  else {
    // Un corte de red mientras se escribe el código no obliga a empezar de nuevo.
    return Ok(MicrosoftAuthOutcome::Pending);
  };
  if res.status().is_server_error() {
    return Ok(MicrosoftAuthOutcome::Pending);
  }
  if res.status().is_success() {
    let token: TokenResponse = res
      .json()
      .await
      .map_err(|_| OFFLINE.to_string())?;
    let ms_access = token
      .access_token
      .ok_or_else(|| OFFLINE.to_string())?;
    let ms_expires = token.expires_in.map(|s| chrono::Utc::now().timestamp_millis() + s * 1000);
    let session = xbox_minecraft_chain(client, &flow, &ms_access).await?;
    let username = session.username.clone();
    let uuid_string = format_uuid(&session.uuid);
    let account_id = Uuid::new_v4().to_string();
    let secrets = StoredAccountSecrets {
      minecraft_access_token: session.access_token.clone(),
      refresh_token: token.refresh_token,
      ms_expires_at_epoch_ms: ms_expires,
      mc_expires_at_epoch_ms: session.expires_at_epoch_ms,
      xuid: session.xuid.clone(),
      client_id: Some(flow.client_id.clone()),
    };
    keyring_store_minecraft(&account_id, &secrets)?;
    return Ok(MicrosoftAuthOutcome::Success {
      account_id,
      username,
      uuid: uuid_string,
    });
  }
  let err: PollErrorBody = res.json().await.unwrap_or(PollErrorBody {
    error: "unknown_error".into(),
    error_description: None,
  });
  Ok(match poll_error(&err.error, err.error_description) {
    None => MicrosoftAuthOutcome::Pending,
    Some(message) => MicrosoftAuthOutcome::Error { message },
  })
}

async fn xbox_minecraft_chain(
  client: &Client,
  flow: &Flow,
  ms_access_token: &str,
) -> Result<MinecraftSession, String> {
  let mut xbl_res = None;
  for ticket in flow.tickets(ms_access_token) {
    let xbl_body = json!({
      "Properties": {
        "AuthMethod": "RPS",
        "SiteName": "user.auth.xboxlive.com",
        "RpsTicket": ticket
      },
      "RelyingParty": "http://auth.xboxlive.com",
      "TokenType": "JWT"
    });
    let res = client
      .post("https://user.auth.xboxlive.com/user/authenticate")
      .json(&xbl_body)
      .send()
      .await
      .map_err(|_| OFFLINE.to_string())?;
    let refused = res.status().is_client_error();
    xbl_res = Some(res);
    if !refused {
      break;
    }
  }
  let xbl_res = xbl_res.ok_or_else(|| OFFLINE.to_string())?;
  if xbl_res.status().is_client_error() {
    return Err(format!("Xbox rechazó el inicio de sesión (error {}).", xbl_res.status().as_u16()));
  }
  if !xbl_res.status().is_success() {
    return Err(OFFLINE.to_string());
  }
  let xbl_json: serde_json::Value = xbl_res
    .json()
    .await
    .map_err(|_| OFFLINE.to_string())?;
  let xbl_token = xbl_json["Token"]
    .as_str()
    .ok_or_else(|| OFFLINE.to_string())?
    .to_string();
  let uhs = xbl_json["DisplayClaims"]["xui"][0]["uhs"]
    .as_str()
    .ok_or_else(|| OFFLINE.to_string())?
    .to_string();
  let xuid = xbl_json["DisplayClaims"]["xui"][0]["xid"]
    .as_str()
    .map(|s| s.to_string());

  let xsts_body = json!({
    "Properties": {
      "SandboxId": "RETAIL",
      "UserTokens": [xbl_token]
    },
    "RelyingParty": "rp://api.minecraftservices.com/",
    "TokenType": "JWT"
  });
  let xsts_res = client
    .post("https://xsts.auth.xboxlive.com/xsts/authorize")
    .json(&xsts_body)
    .send()
    .await
    .map_err(|_| OFFLINE.to_string())?;
  if !xsts_res.status().is_success() {
    return Err(xsts_error(&xsts_res.text().await.unwrap_or_default()));
  }
  let xsts_json: serde_json::Value = xsts_res
    .json()
    .await
    .map_err(|_| OFFLINE.to_string())?;
  let xsts_token = xsts_json["Token"]
    .as_str()
    .ok_or_else(|| OFFLINE.to_string())?
    .to_string();

  let identity_token = format!("XBL3.0 x={};{}", uhs, xsts_token);
  let mc_login_body = json!({ "identityToken": identity_token });
  let mc_res = client
    .post("https://api.minecraftservices.com/authentication/login_with_xbox")
    .json(&mc_login_body)
    .send()
    .await
    .map_err(|_| OFFLINE.to_string())?;
  if !mc_res.status().is_success() {
    return Err(minecraft_error("login", mc_res.status().as_u16()));
  }
  let mc_login: serde_json::Value = mc_res
    .json()
    .await
    .map_err(|_| OFFLINE.to_string())?;
  let mc_access = mc_login["access_token"]
    .as_str()
    .ok_or_else(|| OFFLINE.to_string())?
    .to_string();
  let mc_expires_in = mc_login["expires_in"].as_i64();
  let mc_expires = mc_expires_in.map(|s| chrono::Utc::now().timestamp_millis() + s * 1000);

  let profile_res = client
    .get("https://api.minecraftservices.com/minecraft/profile")
    .bearer_auth(&mc_access)
    .send()
    .await
    .map_err(|_| "No se pudo obtener perfil de Minecraft.".to_string())?;
  if !profile_res.status().is_success() {
    return Err(minecraft_error("profile", profile_res.status().as_u16()));
  }
  let profile: serde_json::Value = profile_res
    .json()
    .await
    .map_err(|_| "No se pudo obtener perfil de Minecraft.".to_string())?;
  let username = profile["name"]
    .as_str()
    .ok_or_else(|| "No se pudo obtener perfil de Minecraft.".to_string())?
    .to_string();
  let uuid = profile["id"]
    .as_str()
    .ok_or_else(|| "No se pudo obtener perfil de Minecraft.".to_string())?
    .to_string();

  Ok(MinecraftSession {
    access_token: mc_access,
    uuid,
    username,
    user_type: "msa".into(),
    xuid,
    expires_at_epoch_ms: mc_expires,
  })
}

pub async fn refresh_microsoft_session(
  client: &Client,
  db: &Db,
  account_id: &str,
) -> Result<StoredAccountSecrets, String> {
  let mut secrets = keyring_get_minecraft(account_id)?
    .ok_or_else(|| "No hay credenciales guardadas para esta cuenta.".to_string())?;
  let refresh = secrets
    .refresh_token
    .as_ref()
    .ok_or_else(|| "La sesión caducó. Vuelve a iniciar sesión.".to_string())?;

  // La sesión solo se renueva con el identificador con el que se abrió.
  let flow = match &secrets.client_id {
    Some(id) => Flow::new(Some(id.clone())),
    None => Flow::from_settings(db),
  };
  let fields = [("grant_type", "refresh_token"), ("client_id", flow.client_id.as_str()), ("refresh_token", refresh.as_str()), ("scope", flow.scope())];
  let res = post_form(client, flow.token_url(), &fields).await.map_err(|_| OFFLINE.to_string())?;
  if res.status().is_server_error() || res.status().as_u16() == 429 {
    return Err(OFFLINE.to_string());
  }
  if !res.status().is_success() {
    return Err("La sesión caducó. Vuelve a iniciar sesión.".to_string());
  }
  let token: TokenResponse = res
    .json()
    .await
    .map_err(|_| OFFLINE.to_string())?;
  let ms_access = token
    .access_token
    .ok_or_else(|| "La sesión caducó. Vuelve a iniciar sesión.".to_string())?;
  let ms_expires = token.expires_in.map(|s| chrono::Utc::now().timestamp_millis() + s * 1000);
  if token.refresh_token.is_some() {
    // Ya: si Xbox falla ahora, la próxima vez hay que usar la nueva.
    secrets.refresh_token = token.refresh_token;
    keyring_store_minecraft(account_id, &secrets)?;
  }
  let session = xbox_minecraft_chain(client, &flow, &ms_access).await?;
  remember_name(db, account_id, &session.username);
  secrets.minecraft_access_token = session.access_token;
  secrets.mc_expires_at_epoch_ms = session.expires_at_epoch_ms;
  secrets.ms_expires_at_epoch_ms = ms_expires;
  secrets.xuid = session.xuid;
  keyring_store_minecraft(account_id, &secrets)?;
  Ok(secrets)
}

pub async fn ensure_valid_secrets(
  client: &Client,
  db: &Db,
  account_id: &str,
) -> Result<StoredAccountSecrets, String> {
  let secrets = keyring_get_minecraft(account_id)?
    .ok_or_else(|| "No hay credenciales de Microsoft guardadas para esta cuenta.".to_string())?;

  let now = chrono::Utc::now().timestamp_millis();
  let mc_expired = secrets
    .mc_expires_at_epoch_ms
    .map(|t| now >= t - 60_000)
    .unwrap_or(false);

  if !mc_expired {
    let check = client
      .get("https://api.minecraftservices.com/minecraft/profile")
      .bearer_auth(&secrets.minecraft_access_token)
      .send()
      .await;
    match check {
      // Solo un 401 dice que la sesión no vale; sin red o con Mojang caído se usa la guardada.
      Ok(r) if r.status().as_u16() == 401 => {}
      Ok(r) if r.status().is_success() => {
        let profile = r.json::<serde_json::Value>().await.unwrap_or_default();
        remember_name(db, account_id, profile["name"].as_str().unwrap_or_default());
        return Ok(secrets);
      }
      _ => return Ok(secrets),
    }
  }

  match refresh_microsoft_session(client, db, account_id).await {
    // Un jugador sin conexión puede entrar a sus mundos con la sesión de la última vez.
    Err(e) if e == OFFLINE => Ok(secrets),
    other => other,
  }
}

/// Quien se cambia el nombre en minecraft.net tiene que jugar con el nuevo: los servidores
/// comparan los dos y con el viejo no dejan entrar.
fn remember_name(db: &Db, account_id: &str, name: &str) {
  let accounts = crate::db::accounts_list(db).unwrap_or_default();
  if let Some(mut row) = accounts.into_iter().find(|a| a.id == account_id && !name.is_empty() && a.username != name) {
    row.username = name.to_string();
    row.updated_at = chrono::Utc::now().to_rfc3339();
    let _ = crate::db::account_upsert(db, &row);
  }
}

/// Reglas de Mojang: un nombre distinto lo rechazan los servidores y algunos mundos.
pub fn valid_player_name(name: &str) -> Result<String, String> {
  let name = name.trim();
  if !(3..=16).contains(&name.chars().count()) {
    return Err("El nombre debe tener entre 3 y 16 letras.".into());
  }
  if !name.bytes().all(|b| b.is_ascii_alphanumeric() || b == b'_') {
    return Err("Usa solo letras sin tilde, números y guion bajo.".into());
  }
  Ok(name.to_string())
}

pub fn offline_session(username: &str) -> MinecraftSession {
  let uuid = offline_uuid(username);
  // Mojang acepta el UUID sin guiones como token en cuentas offline.
  let access_token = uuid.as_simple().to_string();
  MinecraftSession {
    access_token,
    uuid: uuid.to_string(),
    username: username.to_string(),
    user_type: "legacy".into(),
    xuid: None,
    expires_at_epoch_ms: None,
  }
}

pub fn offline_uuid(username: &str) -> Uuid {
  let digest = md5::compute(format!("OfflinePlayer:{username}").as_bytes());
  let mut b: [u8; 16] = (*digest).into();
  b[6] = (b[6] & 0x0f) | 0x30;
  b[8] = (b[8] & 0x3f) | 0x80;
  Uuid::from_bytes(b)
}

#[derive(Debug, Serialize, Deserialize, Clone)]
#[serde(rename_all = "camelCase")]
pub struct StoredAccountSecrets {
  pub minecraft_access_token: String,
  #[serde(default)]
  pub refresh_token: Option<String>,
  #[serde(default)]
  pub ms_expires_at_epoch_ms: Option<i64>,
  #[serde(default)]
  pub mc_expires_at_epoch_ms: Option<i64>,
  #[serde(default)]
  pub xuid: Option<String>,
  /// Identificador con el que se abrió la sesión.
  #[serde(default)]
  pub client_id: Option<String>,
}

fn vault_name(account_id: &str) -> String {
  format!("minecraft:{account_id}")
}

pub fn keyring_store_minecraft(account_id: &str, secrets: &StoredAccountSecrets) -> Result<(), String> {
  vault::save(&vault_name(account_id), &serde_json::to_string(secrets).map_err(|e| e.to_string())?)
}

pub fn keyring_get_minecraft(account_id: &str) -> Result<Option<StoredAccountSecrets>, String> {
  // Si lo guardado no se entiende, es como si no hubiera sesión: basta con volver a entrar.
  Ok(vault::load(&vault_name(account_id))?.and_then(|text| serde_json::from_str(&text).ok()))
}

pub fn keyring_delete_minecraft(account_id: &str) -> Result<(), String> {
  vault::delete(&vault_name(account_id))
}

#[cfg(test)]
mod tests {
  use super::*;

  #[test]
  fn a_new_player_name_is_remembered() {
    let path = std::env::temp_dir().join(format!("metta-auth-{}.db", Uuid::new_v4()));
    let db = Db::open(&path).unwrap();
    let row = crate::db::AccountRow {
      id: "a".into(), kind: "microsoft".into(), username: "Viejo".into(), uuid: "u".into(), is_active: true, created_at: String::new(), updated_at: String::new(),
    };
    crate::db::account_insert(&db, &row).unwrap();
    remember_name(&db, "a", "");
    remember_name(&db, "otra", "Nadie");
    assert_eq!(crate::db::accounts_list(&db).unwrap()[0].username, "Viejo");
    remember_name(&db, "a", "Nuevo");
    let now = crate::db::accounts_list(&db).unwrap();
    assert!(now.len() == 1 && now[0].username == "Nuevo" && now[0].is_active);
    drop(db);
    std::fs::remove_file(path).unwrap();
  }

  #[test]
  fn xbox_errors_say_what_is_wrong_with_the_account() {
    assert!(xsts_error(r#"{"XErr":2148916233,"Message":""}"#).contains("perfil de Xbox"));
    assert!(xsts_error(r#"{"XErr":2148916238}"#).contains("infantil"));
    assert!(xsts_error(r#"{"XErr":7}"#).contains("código 7"));
    assert_eq!(xsts_error("<html>"), "Xbox rechazó el inicio de sesión.");
    assert!(minecraft_error("profile", 404).contains("Minecraft Java"));
    assert!(minecraft_error("login", 403).contains("Client ID"));
    assert!(minecraft_error("login", 503).contains("más tarde"));
  }

  #[test]
  fn only_waiting_answers_keep_the_login_open() {
    assert_eq!(poll_error("authorization_pending", None), None);
    assert_eq!(poll_error("slow_down", Some("x".into())), None);
    assert!(poll_error("expired_token", None).unwrap().contains("expiró"));
    let bad = poll_error("invalid_client", Some("AADSTS7000218: falta algo.\nTrace ID: 1".into())).unwrap();
    assert!(bad.contains("AADSTS7000218") && !bad.contains("Trace"));
  }

  #[test]
  fn each_client_id_talks_to_the_server_that_knows_it() {
    let own = Flow::new(None);
    assert_eq!(own, Flow::new(Some("  ".into())));
    assert!(own.legacy() && own.start_url().contains("login.live.com") && own.token_url().contains("login.live.com"));
    assert_eq!(own.tickets("abc"), ["t=abc", "abc"]);
    let azure = Flow::new(Some(" 1ce6e35a-126f-48fd-97fb-54d143ac6d45 ".into()));
    assert!(!azure.legacy() && azure.start_url().contains("microsoftonline.com"));
    assert_eq!(azure.tickets("abc"), ["d=abc"]);
    assert_eq!(form(&[("scope", azure.scope()), ("a", "b c&d")]), "scope=XboxLive.signin%20offline_access&a=b%20c%26d");
  }

  #[test]
  fn sessions_saved_before_still_open() {
    let old: StoredAccountSecrets = serde_json::from_str(r#"{"minecraftAccessToken":"x","refreshToken":"y"}"#).unwrap();
    assert_eq!((old.client_id, old.refresh_token.as_deref()), (None, Some("y")));
  }

  /// Pide un código de verdad y pregunta por él: Microsoft debe decir «pendiente».
  #[tokio::test]
  #[ignore]
  async fn live_microsoft_gives_a_code() {
    let db = Db::open(std::path::Path::new(":memory:")).unwrap();
    let client = Client::new();
    let start = microsoft_start_device_flow(&client, &db).await.unwrap();
    assert!(start.user_code.len() >= 6 && start.verification_uri.contains("microsoft.com"));
    assert!(matches!(microsoft_poll_device_code(&client, &db, &start.device_code).await.unwrap(), MicrosoftAuthOutcome::Pending));
    assert!(matches!(microsoft_poll_device_code(&client, &db, "inventado").await.unwrap(), MicrosoftAuthOutcome::Error { .. }));
  }

  #[test]
  fn player_names_follow_the_game_rules() {
    assert_eq!(valid_player_name(" Steve_99 ").unwrap(), "Steve_99");
    for bad in ["ab", "Nombre con espacio", "José", "demasiadolargoparaser"] {
      assert!(valid_player_name(bad).is_err(), "{bad}");
    }
  }

  #[test]
  fn offline_uuid_matches_the_server() {
    // Valor que calcula un servidor vanilla con online-mode=false.
    assert_eq!(offline_uuid("Notch").to_string(), "b50ad385-829d-3141-a216-7e7d7539ba7f");
  }
}
