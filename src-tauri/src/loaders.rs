use crate::AppState;
use serde::Deserialize;
use tauri::State;

#[derive(Deserialize)]
struct NeoForgeVersionsResponse {
  versions: Vec<String>,
}

fn cmp_version_desc(a: &str, b: &str) -> std::cmp::Ordering {
  let pa: Vec<u32> = a
    .split(|c: char| !c.is_ascii_digit())
    .filter(|s| !s.is_empty())
    .filter_map(|s| s.parse().ok())
    .collect();
  let pb: Vec<u32> = b
    .split(|c: char| !c.is_ascii_digit())
    .filter(|s| !s.is_empty())
    .filter_map(|s| s.parse().ok())
    .collect();
  let n = pa.len().max(pb.len());
  for i in 0..n {
    let av = *pa.get(i).unwrap_or(&0);
    let bv = *pb.get(i).unwrap_or(&0);
    if av != bv {
      return bv.cmp(&av);
    }
  }
  std::cmp::Ordering::Equal
}

fn neo_series_prefix(mc_version: &str) -> Option<String> {
  if let Some(rest) = mc_version.strip_prefix("1.") {
    let parts: Vec<&str> = rest.split('.').collect();
    if parts.is_empty() {
      return None;
    }
    let minor = parts[0];
    let patch = parts.get(1).copied().unwrap_or("0");
    return Some(format!("{minor}.{patch}."));
  }
  // Numeración nueva de Minecraft (26.1.2, 26.2, 26.2-rc-1…): NeoForge comparte el prefijo.
  let base = mc_version.split('-').next()?.trim();
  if base.contains('.') {
    return Some(format!("{base}."));
  }
  None
}

fn neoforge_for_mc(stable: &[String], all: &[String], mc_version: &str) -> Vec<String> {
  let Some(prefix) = neo_series_prefix(mc_version) else {
    return Vec::new();
  };

  let stable_filtered: Vec<String> = stable
    .iter()
    .filter(|v| v.starts_with(&prefix))
    .cloned()
    .collect();
  if !stable_filtered.is_empty() {
    return stable_filtered;
  }

  // Esta versión de MC aún no tiene NeoForge estable (p. ej. la 26.2 solo tiene betas).
  all.iter()
    .filter(|v| v.starts_with(&prefix))
    .cloned()
    .collect()
}

fn is_stable_loader_version(v: &str) -> bool {
  let lower = v.to_lowercase();
  !lower.contains("beta") && !lower.contains("-rc") && !lower.contains("-pre")
}

#[tauri::command]
pub async fn forge_list_versions(
  state: State<'_, AppState>,
  mc_version: String,
) -> Result<Vec<String>, String> {
  forge_versions(&state.http, &mc_version).await
}

/// Versiones de Forge para ese Minecraft, la más nueva primero.
pub async fn forge_versions(http: &reqwest::Client, mc_version: &str) -> Result<Vec<String>, String> {
  let url = "https://maven.minecraftforge.net/net/minecraftforge/forge/maven-metadata.xml";
  let text = http
    .get(url)
    .send()
    .await
    .map_err(|e| format!("Red Forge: {e}"))?
    .text()
    .await
    .map_err(|e| format!("Forge metadata: {e}"))?;

  let prefix = format!("{mc_version}-");
  let mut out: Vec<String> = Vec::new();
  for line in text.lines() {
    let line = line.trim();
    if let Some(inner) = line.strip_prefix("<version>").and_then(|s| s.strip_suffix("</version>")) {
      let v = inner.trim();
      if v.starts_with(&prefix) {
        out.push(v.to_string());
      }
    }
  }
  out.sort_by(|a, b| cmp_version_desc(a, b));
  Ok(out)
}

#[tauri::command]
pub async fn neoforge_list_versions(
  state: State<'_, AppState>,
  mc_version: Option<String>,
) -> Result<Vec<String>, String> {
  let (stable, all) = neoforge_all(&state.http).await?;
  if let Some(mc) = mc_version {
    let filtered = neoforge_for_mc(&stable, &all, &mc);
    if !filtered.is_empty() {
      return Ok(filtered);
    }
  }

  Ok(stable.into_iter().take(200).collect())
}

/// Versiones de NeoForge para ese Minecraft y ninguna otra, la más nueva primero.
pub async fn neoforge_versions(http: &reqwest::Client, mc_version: &str) -> Result<Vec<String>, String> {
  let (stable, all) = neoforge_all(http).await?;
  Ok(neoforge_for_mc(&stable, &all, mc_version))
}

/// Las estables y todas, de la más nueva a la más vieja.
async fn neoforge_all(http: &reqwest::Client) -> Result<(Vec<String>, Vec<String>), String> {
  let url = "https://maven.neoforged.net/api/maven/versions/releases/net/neoforged/neoforge";
  let resp = http
    .get(url)
    .send()
    .await
    .map_err(|e| format!("Red NeoForge: {e}"))?
    .json::<NeoForgeVersionsResponse>()
    .await
    .map_err(|e| format!("NeoForge metadata: {e}"))?;

  let mut all = resp.versions;
  all.sort_by(|a, b| cmp_version_desc(a, b));
  let stable = all.iter().filter(|v| is_stable_loader_version(v)).cloned().collect();
  Ok((stable, all))
}
