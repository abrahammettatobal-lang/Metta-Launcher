//! Integración con Minecraft Bedrock Edition (UWP).
//!
//! Detección, arranque y búsqueda de carpetas de `Microsoft.MinecraftUWP`.
//! Solo lee: nunca toca lo que instalan Microsoft Store o la app de Xbox.
#[cfg(windows)]
use crate::proc_util::NoConsole;

#[cfg(windows)]
use crate::bedrock_worlds::Places;
use serde::Serialize;
#[cfg(windows)]
use std::process::Command;

pub const PACKAGE_FAMILY: &str = "Microsoft.MinecraftUWP_8wekyb3d8bbwe";
pub const PACKAGE_NAME: &str = "Microsoft.MinecraftUWP";
pub const STORE_PDP_URL: &str = "ms-windows-store://pdp/?productid=9NBLGGH2JHXJ";

#[derive(Debug, Serialize, Clone)]
#[serde(rename_all = "camelCase")]
pub struct BedrockInstallation {
  pub installed: bool,
  pub platform_supported: bool,
  pub package_family: Option<String>,
  pub package_full_name: Option<String>,
  pub install_path: Option<String>,
  pub executable_alias: Option<String>,
  pub version: Option<String>,
  pub publisher: Option<String>,
  pub architecture: Option<String>,
  pub user_data_path: Option<String>,
  pub worlds_path: Option<String>,
  pub resource_packs_path: Option<String>,
  pub behavior_packs_path: Option<String>,
  pub skin_packs_path: Option<String>,
  pub screenshots_path: Option<String>,
  pub diagnostic: Option<String>,
}

impl BedrockInstallation {
  fn empty(diagnostic: Option<String>, platform_supported: bool) -> Self {
    Self {
      installed: false,
      platform_supported,
      package_family: None,
      package_full_name: None,
      install_path: None,
      executable_alias: None,
      version: None,
      publisher: None,
      architecture: None,
      user_data_path: None,
      worlds_path: None,
      resource_packs_path: None,
      behavior_packs_path: None,
      skin_packs_path: None,
      screenshots_path: None,
      diagnostic,
    }
  }
}

#[cfg(windows)]
fn run_powershell(script: &str) -> Result<String, String> {
  // Sin esto, los nombres de usuario con tildes llegan rotos.
  let script = format!("[Console]::OutputEncoding = [Text.Encoding]::UTF8; {script}");
  let output = Command::new("powershell.exe").no_console()
    .args([
      "-NoProfile",
      "-NonInteractive",
      "-ExecutionPolicy",
      "Bypass",
      "-Command",
      &script,
    ])
    .output()
    .map_err(|e| format!("No se pudo ejecutar PowerShell: {e}"))?;
  if !output.status.success() {
    return Err(format!(
      "PowerShell devolvió error ({}): {}",
      output.status,
      String::from_utf8_lossy(&output.stderr).trim()
    ));
  }
  Ok(String::from_utf8_lossy(&output.stdout).trim().to_string())
}

#[cfg(windows)]
fn folder(kind: &str) -> Option<String> {
  Places::here().folder(kind).ok().map(|p| p.to_string_lossy().into_owned())
}

/// Detecta la instalación UWP de Bedrock. Siempre devuelve algo; mira `installed` para decidir.
#[cfg(windows)]
pub fn detect() -> BedrockInstallation {
  let script = "$ErrorActionPreference = 'SilentlyContinue'; \
    $p = Get-AppxPackage -Name 'Microsoft.MinecraftUWP' | Select-Object -First 1; \
    if ($null -eq $p) { return '' }; \
    $p | Select-Object Name, PackageFullName, PackageFamilyName, Version, Publisher, Architecture, InstallLocation \
      | ConvertTo-Json -Depth 3 -Compress";
  let stdout = match run_powershell(script) {
    Ok(s) => s,
    Err(e) => return BedrockInstallation::empty(Some(e), true),
  };
  if stdout.is_empty() {
    let mut info = BedrockInstallation::empty(
      Some(
        "Minecraft for Windows (Bedrock) no está instalado desde Microsoft Store/Xbox App."
          .to_string(),
      ),
      true,
    );
    info.package_family = Some(PACKAGE_FAMILY.to_string());
    info.user_data_path = folder("root");
    return info;
  }
  let value: serde_json::Value = match serde_json::from_str(&stdout) {
    Ok(v) => v,
    Err(e) => {
      return BedrockInstallation::empty(
        Some(format!("No se pudo interpretar la respuesta de AppX: {e}")),
        true,
      )
    }
  };
  let entry = if value.is_array() {
    value
      .as_array()
      .and_then(|a| a.first())
      .cloned()
      .unwrap_or(serde_json::Value::Null)
  } else {
    value
  };

  let get_str = |k: &str| -> Option<String> {
    entry.get(k).and_then(|v| v.as_str()).map(|s| s.to_string())
  };

  let version = entry
    .get("Version")
    .and_then(|v| {
      // ConvertTo-Json puede escribir Version como texto ("1.21.0.3") o como
      // objeto {Major,Minor,Build,Revision}; se aceptan los dos.
      if let Some(s) = v.as_str() {
        Some(s.to_string())
      } else if v.is_object() {
        let major = v.get("Major").and_then(|x| x.as_i64()).unwrap_or(0);
        let minor = v.get("Minor").and_then(|x| x.as_i64()).unwrap_or(0);
        let build = v.get("Build").and_then(|x| x.as_i64()).unwrap_or(0);
        let rev = v.get("Revision").and_then(|x| x.as_i64()).unwrap_or(0);
        Some(format!("{major}.{minor}.{build}.{rev}"))
      } else {
        None
      }
    });

  let pfn = get_str("PackageFamilyName").or_else(|| Some(PACKAGE_FAMILY.to_string()));
  // Se prefiere el AUMID que da el menú Inicio (es el bueno); si Get-StartApps
  // no devuelve nada, se usa "<PFN>!App" para el diagnóstico.
  let alias = match find_minecraft_aumid() {
    Ok(aumid) => Some(format!("shell:AppsFolder\\{aumid}")),
    Err(_) => pfn.as_ref().map(|n| format!("shell:AppsFolder\\{n}!App")),
  };
  let install_path = get_str("InstallLocation");
  let publisher = get_str("Publisher");
  let architecture = get_str("Architecture");
  let pkg_full = get_str("PackageFullName");

  BedrockInstallation {
    installed: true,
    platform_supported: true,
    package_family: pfn,
    package_full_name: pkg_full,
    install_path,
    executable_alias: alias,
    version,
    publisher,
    architecture,
    user_data_path: folder("root"),
    worlds_path: folder("worlds"),
    resource_packs_path: folder("resourcePacks"),
    behavior_packs_path: folder("behaviorPacks"),
    skin_packs_path: folder("skinPacks"),
    screenshots_path: folder("screenshots"),
    diagnostic: None,
  }
}

#[cfg(not(windows))]
pub fn detect() -> BedrockInstallation {
  BedrockInstallation::empty(
    Some("Minecraft Bedrock solo está disponible en Windows.".to_string()),
    false,
  )
}

#[cfg(windows)]
pub fn launch() -> Result<(), String> {
  // Por qué no valen los métodos más sencillos:
  //   * `cmd /C start "" shell:AppsFolder\...!App` → la expansión retardada de
  //     cmd se come el `!` y el AUMID queda en "...8wekyb3d8bbweApp".
  //   * `explorer.exe shell:AppsFolder\...!App`    → explorer *navega* por el
  //     espacio de nombres del shell (y acaba en Documentos) en vez de abrir
  //     la app.
  //   * `powershell Start-Process 'shell:...'`     → PowerShell usa
  //     `CreateProcess`, no `ShellExecute`, y la URI `shell:` falla con
  //     "El sistema no puede encontrar el archivo".
  //
  // Lo que sí funciona es `Shell.Application::ShellExecute`, que delega en
  // `ShellExecuteEx` de Win32 y resuelve bien los AUMID de AppsFolder.
  //
  // No está garantizado que el identificador de la aplicación (lo que va tras
  // el `!`) sea `App`: por eso se pregunta siempre el real a `Get-StartApps`.
  let aumid = find_minecraft_aumid()?;
  let alias = format!("shell:AppsFolder\\{aumid}");
  shell_execute_via_com(&alias)
    .map_err(|e| format!("No se pudo lanzar Minecraft Bedrock ({alias}): {e}"))
}

#[cfg(windows)]
fn find_minecraft_aumid() -> Result<String, String> {
  // `Get-StartApps` lista todo lo que puede abrir el menú Inicio, con su AUMID
  // canónico. Vale cualquiera cuyo AppID empiece por la familia de nuestro
  // paquete: esa es la fuente buena.
  let script = "$ErrorActionPreference = 'Stop'; \
    $a = Get-StartApps \
      | Where-Object { $_.AppID -like 'Microsoft.MinecraftUWP_*' } \
      | Select-Object -First 1; \
    if ($null -eq $a) { '' } else { $a.AppID }";
  let aumid = run_powershell(script)?;
  if aumid.is_empty() {
    return Err(
      "No se encontró el AUMID de Minecraft Bedrock en Get-StartApps. \
       Asegúrate de que Minecraft for Windows esté instalado y aparezca en \
       el menú Inicio."
        .into(),
    );
  }
  Ok(aumid)
}

#[cfg(windows)]
fn shell_execute_via_com(target: &str) -> Result<(), String> {
  // El destino va entre comillas simples dentro de un texto de PowerShell: las
  // comillas simples que contenga se escapan según sus reglas.
  let escaped = target.replace('\'', "''");
  let script = format!(
    "(New-Object -ComObject Shell.Application).ShellExecute('{escaped}')"
  );
  Command::new("powershell.exe").no_console()
    .args([
      "-NoProfile",
      "-NonInteractive",
      "-WindowStyle",
      "Hidden",
      "-Command",
      &script,
    ])
    .spawn()
    .map_err(|e| e.to_string())?;
  Ok(())
}

#[cfg(not(windows))]
pub fn launch() -> Result<(), String> {
  Err("Minecraft Bedrock solo está disponible en Windows.".into())
}

#[cfg(windows)]
pub fn open_folder(kind: &str) -> Result<String, String> {
  let path = Places::here().folder(kind)?;
  if !path.exists() {
    let _ = std::fs::create_dir_all(&path);
  }
  let p = path.to_string_lossy().to_string();
  Command::new("explorer.exe")
    .arg(&p)
    .spawn()
    .map_err(|e| format!("No se pudo abrir Explorer: {e}"))?;
  Ok(p)
}

#[cfg(not(windows))]
pub fn open_folder(kind: &str) -> Result<String, String> {
  let _ = kind;
  Err("Minecraft Bedrock solo está disponible en Windows.".into())
}

#[cfg(windows)]
pub fn open_store() -> Result<(), String> {
  // Igual que en `launch`: solo ShellExecute de Win32 (con el objeto COM del
  // Shell) resuelve siempre el protocolo `ms-windows-store://`.
  shell_execute_via_com(STORE_PDP_URL)
    .map_err(|e| format!("No se pudo abrir Microsoft Store: {e}"))
}

#[cfg(not(windows))]
pub fn open_store() -> Result<(), String> {
  Err("Microsoft Store solo está disponible en Windows.".into())
}
