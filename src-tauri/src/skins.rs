//! Skins que hace o guarda el jugador: subirlas a su cuenta o sacarlas a un archivo.

use base64::{engine::general_purpose::STANDARD as B64, Engine as _};
use tauri::State;

use crate::{auth, AppState};

/// Una skin normal pesa unos pocos KB; Mojang no acepta más de 24.
const MAX_BYTES: usize = 64 * 1024;

/// Comprueba que es un PNG con medidas de skin.
fn skin_png(base64: &str) -> Result<Vec<u8>, String> {
  let bytes = B64.decode(base64).map_err(|_| "La skin está dañada.".to_string())?;
  if bytes.len() > MAX_BYTES {
    return Err("La skin pesa demasiado.".into());
  }
  let head: &[u8; 24] = bytes.get(..24).and_then(|h| h.try_into().ok()).ok_or("La skin está dañada.")?;
  if &head[..8] != b"\x89PNG\r\n\x1a\n" || &head[12..16] != b"IHDR" {
    return Err("La skin no es una imagen PNG.".into());
  }
  let side = |at: usize| u32::from_be_bytes([head[at], head[at + 1], head[at + 2], head[at + 3]]);
  match (side(16), side(20)) {
    (64, 64) | (64, 32) => Ok(bytes),
    (w, h) => Err(format!("La skin debe medir 64 × 64; esta mide {w} × {h}.")),
  }
}

/// Pone la skin en la cuenta de Microsoft: la ven todos los jugadores.
#[tauri::command(rename_all = "camelCase")]
pub async fn skin_upload(state: State<'_, AppState>, account_id: String, png: String, slim: bool) -> Result<(), String> {
  let bytes = skin_png(&png)?;
  let secrets = auth::ensure_valid_secrets(&state.http, &state.db, &account_id).await?;
  let part = reqwest::multipart::Part::bytes(bytes).file_name("skin.png").mime_str("image/png").map_err(|e| e.to_string())?;
  let form = reqwest::multipart::Form::new().text("variant", if slim { "slim" } else { "classic" }).part("file", part);
  let res = state
    .http
    .post("https://api.minecraftservices.com/minecraft/profile/skins")
    .bearer_auth(&secrets.minecraft_access_token)
    .multipart(form)
    .send()
    .await
    .map_err(|e| format!("No se pudo hablar con Minecraft: {e}"))?;
  match res.status() {
    s if s.is_success() => Ok(()),
    s if s.as_u16() == 429 => Err("Has cambiado de skin muchas veces seguidas. Espera un minuto y prueba otra vez.".into()),
    s => Err(format!("Minecraft no aceptó la skin ({s}): {}", res.text().await.unwrap_or_default())),
  }
}

/// Guarda la skin en el archivo que ha elegido el jugador.
#[tauri::command(async)]
pub fn skin_export(dest: String, png: String) -> Result<(), String> {
  std::fs::write(&dest, skin_png(&png)?).map_err(|e| format!("No se pudo guardar la skin: {e}"))
}

#[cfg(test)]
mod tests {
  use super::*;

  fn png(w: u32, h: u32) -> String {
    let mut b = b"\x89PNG\r\n\x1a\n\0\0\0\rIHDR".to_vec();
    b.extend(w.to_be_bytes());
    b.extend(h.to_be_bytes());
    B64.encode(b)
  }

  #[test]
  fn only_skin_sized_pngs_are_accepted() {
    assert!(skin_png(&png(64, 64)).is_ok());
    assert!(skin_png(&png(64, 32)).is_ok());
    assert!(skin_png(&png(128, 128)).unwrap_err().contains("128 × 128"));
    assert!(skin_png(&B64.encode("hola")).is_err());
    assert!(skin_png(&B64.encode([0u8; 40])).unwrap_err().contains("PNG"));
    assert!(skin_png("ñ").is_err());
    assert!(skin_png(&B64.encode(vec![0u8; MAX_BYTES + 1])).unwrap_err().contains("pesa"));
  }
}
