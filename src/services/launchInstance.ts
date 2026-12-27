import { RECORDING_ENABLED } from "../config/features";
import {
  appPaths,
  getLaunchSession,
  instanceSave,
  instancesList,
  logAppend,
  mkdirAllCmd,
  settingGet,
  spawnJavaGame,
  stopJavaGame,
  modpackCountModJars,
  accountsList,
} from "./bridge";
import type { InstanceRow } from "./bridge";
import { installFabricSide } from "./minecraft/fabricInstaller";
import { installForgeSide, listForgeVersions, normalizeForgeKey } from "./minecraft/forgeInstaller";
import { installNeoForgeSide, listNeoForgeVersions } from "./minecraft/neoforgeInstaller";
import { fetchFabricLoaderVersionsForMc } from "./minecraft/fabricMeta";
import { clientLog4jConfig, prepareOldAssets } from "./api/oldVersions";
import { buildLaunchCommand, filterLaunchArgsForJava, needsLog4jPatch, type LaunchReplacements } from "./minecraft/launchCommandService";
import {
  libraryArtifactRef,
  libraryDedupKey,
  mergeInheritedVersionJson,
  type McVersionJson,
} from "./minecraft/libraryService";
import { commandsReady } from "./tools/favourites";
import { applySavedOfflineSkin } from "./minecraft/skinManager";
import {
  formatServerAddress,
  joinServerArgs,
  parseServerAddress,
  rememberServer,
} from "./minecraft/serverJoin";
import { detectMcOs } from "./minecraft/os";
import { ensureLibrariesDownloaded, installVanillaSide, LIBRARY_STEP } from "./minecraft/vanillaInstaller";
import { formatBytes } from "../utils/format";
import { ask } from "../ui/dialogs/ask";
import { acceptProblems, blockingProblems, describeProblems } from "./minecraft/modGate";
import { uuidWithHyphens } from "./minecraft/uuidFmt";
import { ensureJava } from "./minecraft/javaManager";
import { writeLaunchCache } from "./minecraft/launchCache";
import { prepareModifiedClient } from "./codelab/recipe";
import { simplifyPath } from "../utils/full-path";
import { parseGameArgs, parseJvmArgs, parseResolution } from "./minecraft/launchArgs";
import { isGameRunning, refreshRunningGames } from "./runningGames";
import { toastWarn } from "../utils/tap";
import { backupsMirror, worldsAutoBackup } from "./api/worlds";
import {
  profiler,
  progressPreparing,
  progressJava,
  progressLibraries,
  progressAssets,
  progressNatives,
  progressLoader,
  progressStarting,
  progressRunning,
  progressError,
  resetLaunchProgress,
  isLaunchAborted,
  resetAbortFlag,
  abortLaunch,
  setLaunchTarget,
} from "./launchProgress";
import { recorderGetSettings, recorderStart } from "./recorder/recorderService";
import { repairModpackModExtensions } from "./minecraft/modpackModFiles";
import {
  resolveLibraryRel,
  libraryDirectoryRel,
  loaderUsesLegacyLibraryRoot,
} from "./minecraft/libraryPathService";
import { resolveClientJarResolution } from "./minecraft/versionJarService";

export { listForgeVersions } from "./minecraft/forgeInstaller";
export { listNeoForgeVersions } from "./minecraft/neoforgeInstaller";

function abs(root: string, rel: string): string {
  const a = simplifyPath(root).replace(/\/+$/, "");
  const b = rel.replace(/\\/g, "/").replace(/^\/+/, "");
  return `${a}/${b}`;
}

interface CurrentLaunch {
  instanceId: string;
  task: Promise<void>;
}
let current: CurrentLaunch | null = null;

/** Instancia que se está preparando ahora mismo, si hay alguna. */
export const launchingInstance = () => current?.instanceId ?? null;

/** Cancela la preparación en curso. Las partidas abiertas no se tocan. */
export async function cancelCurrentLaunch(): Promise<void> {
  if (!current) return;
  abortLaunch();
  // La preparación termina con error al detectar la cancelación: es lo esperado.
  await current.task.catch(() => {});
}

/** Cierra la partida de una instancia y deja las demás abiertas. */
export async function stopInstance(instanceId: string): Promise<void> {
  if (current?.instanceId === instanceId) await cancelCurrentLaunch();
  if (isGameRunning(instanceId)) await stopJavaGame(instanceId);
  await refreshRunningGames();
}

export interface LaunchOptions {
  /** Servidor al que entrar nada más abrir el juego (host[:puerto]). */
  joinServer?: string;
  /** Mundo (carpeta) que abrir directamente. Minecraft 1.20 o posterior. */
  joinWorld?: string;
}

export async function launchInstance(
  instanceId: string,
  options: LaunchOptions = {},
): Promise<void> {
  if (current) {
    throw new Error(
      current.instanceId === instanceId
        ? "Esta instancia ya se está preparando."
        : "Espera a que termine de prepararse la otra instancia, o cancélala.",
    );
  }
  const task = runLaunchPipeline(instanceId, options);
  const mine: CurrentLaunch = { instanceId, task };
  current = mine;
  setLaunchTarget(instanceId);
  try {
    await task;
  } catch (error) {
    if (isLaunchAborted()) {
      resetLaunchProgress();
      return;
    }
    progressError(error instanceof Error ? error.message : String(error));
    throw error;
  } finally {
    if (current === mine) current = null;
  }
}

async function log(level: string, msg: string, instanceId: string) {
  console.log(`[launch/${level}] ${msg}`);
  await logAppend("launcher", level, msg, instanceId);
}

/** Si los mods impedirían arrancar, deja elegir antes de esperar a que el juego falle. */
async function confirmModProblems(inst: InstanceRow): Promise<void> {
  const problems = await blockingProblems(inst);
  if (!problems.length) return;
  const answer = await ask.choose({
    title: problems.length === 1 ? "Un mod puede impedir que el juego arranque" : `${problems.length} problemas pueden impedir que el juego arranque`,
    message: describeProblems(problems),
    confirmLabel: "Continuar",
    initial: "review",
    options: [
      { value: "review", label: "Revisar los mods", detail: "Te lleva a la lista, con los botones para arreglarlo." },
      { value: "play", label: "Jugar igualmente", detail: "No se volverá a avisar de estos mismos problemas." },
    ],
  });
  if (answer === "play") return acceptProblems(inst.id, problems);
  if (answer === "review") window.location.hash = `#/mods?i=${encodeURIComponent(inst.id)}`;
  abortLaunch();
  throw new Error("Lanzamiento cancelado por el usuario");
}

const LOADERS: Partial<Record<InstanceRow["loaderType"], { name: string; versions: (mc: string) => Promise<string[]> }>> = {
  fabric: { name: "Fabric", versions: fetchFabricLoaderVersionsForMc },
  forge: { name: "Forge", versions: listForgeVersions },
  neoforge: { name: "NeoForge", versions: listNeoForgeVersions },
};

/** Una instancia traída de otro sitio puede no decir la versión de su cargador: se elige la más nueva y se recuerda. */
async function withLoaderVersion(inst: InstanceRow): Promise<InstanceRow> {
  const loader = LOADERS[inst.loaderType];
  if (inst.loaderVersion.trim() || !loader) return inst;
  const { name, versions } = loader;
  progressPreparing(`${name}: buscando la versión para ${inst.minecraftVersion}…`);
  const [newest] = await versions(inst.minecraftVersion);
  if (!newest) throw new Error(`${name} todavía no existe para Minecraft ${inst.minecraftVersion}.`);
  const next = { ...inst, loaderVersion: newest };
  await instanceSave(next);
  await log("info", `${name}: la instancia no decía qué versión usar; se elige la ${newest}.`, inst.id);
  return next;
}

async function runLaunchPipeline(
  instanceId: string,
  options: LaunchOptions,
): Promise<void> {
  resetAbortFlag();
  setLaunchTarget(instanceId);
  resetLaunchProgress();
  // Por si la partida se abrió antes de recargar la ventana.
  if ((await refreshRunningGames()).some((g) => g.instanceId === instanceId)) {
    throw new Error("Esta instancia ya está abierta.");
  }

  const checkAbort = () => {
    if (isLaunchAborted()) {
      progressPreparing("Lanzamiento cancelado");
      throw new Error("Lanzamiento cancelado por el usuario");
    }
  };

  // ─── Preparing ──────────────────────────────────────────────────────────────
  profiler.start("Preparando");
  const paths = await appPaths();
  const root = paths.launcherRoot;
  const list = await instancesList();
  const found = list.find((i) => i.id === instanceId);
  if (!found) throw new Error("Esa instancia ya no existe. Recarga la biblioteca.");
  const inst = await withLoaderVersion(found);
  await confirmModProblems(inst);
  const accounts = await accountsList();
  const active = accounts.find((a) => a.isActive);
  if (!active) throw new Error("Elige un perfil antes de jugar.");
  if (active.kind === "offline") {
    await log(
      "warn",
      "Cuenta offline activa: servidores online (Hypixel, etc.) requieren inicio de sesión con Microsoft.",
      instanceId,
    );
  }

  const os = detectMcOs();
  const nativesRel = `${inst.instancePath}/natives`.replace(/\\/g, "/");

  progressPreparing("Creando carpetas de instancia…");
  await mkdirAllCmd(inst.instancePath);
  await mkdirAllCmd(`${inst.instancePath}/mods`);
  await mkdirAllCmd(`${inst.instancePath}/config`);
  await mkdirAllCmd(`${inst.instancePath}/saves`);
  await mkdirAllCmd(`${inst.instancePath}/resourcepacks`);
  await mkdirAllCmd(`${inst.instancePath}/shaderpacks`);
  try {
    // Con cuenta Microsoft el juego baja la skin oficial: solo se retira la local.
    const skin = await applySavedOfflineSkin(active.kind === "offline" ? active.id : null, inst.instancePath, inst.minecraftVersion);
    if (skin) {
      await log("info", `Skin local aplicada (${skin.sourceName}, ${skin.model === "slim" ? "brazos finos" : "clásica"}).`, instanceId);
    }
  } catch (e) {
    await log("warn", `No se pudo preparar la skin: ${String(e)}`, instanceId);
  }
  await commandsReady(inst.instancePath, inst.minecraftVersion).catch((e) => log("warn", `No se pudieron preparar tus comandos: ${String(e)}`, instanceId));
  if (inst.loaderType !== "vanilla") {
    const fixed = await repairModpackModExtensions(inst.instancePath);
    if (fixed > 0) {
      await log(
        "info",
        `Reparados ${fixed} mod(s): renombrados de .zip a .jar para que el loader los detecte.`,
        instanceId,
      );
    }
    const modCount = await modpackCountModJars(inst.instancePath);
    if (modCount === 0) {
      await log(
        "warn",
        "La carpeta mods/ está vacía. Importa un modpack o añade mods antes de jugar.",
        instanceId,
      );
    }
  }
  if ((await settingGet("autoBackupWorlds")) === "true") {
    progressPreparing("Copiando tus mundos…");
    try {
      const keep = Number(await settingGet("autoBackupKeep")) || 5;
      const made = await worldsAutoBackup(inst.instancePath, keep);
      if (made > 0) await log("info", `Copia automática de ${made} mundo(s).`, instanceId);
    } catch (e) {
      toastWarn("No se pudieron copiar todos tus mundos", String(e));
      await log("warn", `No se pudieron copiar los mundos: ${String(e)}`, instanceId);
    }
    // Sin esperar: un USB lento no tiene que retrasar el juego.
    void backupsMirror(inst.instancePath).catch((e) => {
      toastWarn("Tus mundos no están en la otra carpeta", String(e));
      void log("warn", `No se pudo hacer la segunda copia: ${String(e)}`, instanceId);
    });
  }
  profiler.end("Preparando");

  const vanillaProgress = (instanceId: string) => async (m: string, done?: number, total?: number) => {
    if (m.startsWith("assets ")) {
      const [, count, size] = m.split(" ");
      const [d, t] = count.split("/").map(Number);
      const [got, all] = (size ?? "").split("/").map(Number);
      profiler.end("Librerías");
      profiler.start("Assets");
      progressAssets(d, t, all ? `${formatBytes(got)} de ${formatBytes(all)}` : undefined);
      // Una línea por asset llenaba los registros: solo se guarda el final.
      if (d < t) return;
    } else if (m.includes("nativos")) {
      profiler.end("Assets");
      profiler.start("Natives");
      progressNatives(m);
    } else {
      progressLibraries(m, done, total);
      if (m === LIBRARY_STEP) return;
    }
    await log("info", m, instanceId);
  };

  // ─── Java ───────────────────────────────────────────────────────────────────
  checkAbort();
  profiler.start("Java");
  progressJava("Buscando Java instalado…");
  const { javaPath, major: javaMajor } = await ensureJava(inst.javaPath, inst.minecraftVersion, async (msg) => {
    progressJava(msg);
    await log("info", msg, instanceId);
  });
  await log("info", `[Java] Using: ${javaPath}`, instanceId);
  profiler.end("Java");

  // ─── Installation ────────────────────────────────────────────────────────────
  checkAbort();
  let merged: McVersionJson;

  if (inst.loaderType === "vanilla") {
    profiler.start("Librerías");
    progressLibraries("Vanilla: instalando librerías…");
    merged = await installVanillaSide(
      inst.minecraftVersion,
      os,
      nativesRel,
      vanillaProgress(instanceId),
    );
    profiler.end("Natives");
  } else if (inst.loaderType === "custom") {
    if (!inst.customClientJar?.trim()) {
      throw new Error(
        "Configura la ruta del client.jar personalizado en la instancia antes de jugar.",
      );
    }
    profiler.start("Librerías");
    progressLibraries("Client modificado: librerías base (sin descargar client.jar)…");
    merged = await installVanillaSide(
      inst.minecraftVersion,
      os,
      nativesRel,
      vanillaProgress(instanceId),
      { skipClientJar: true },
    );
    profiler.end("Natives");
  } else if (inst.loaderType === "fabric") {
    profiler.start("Librerías");
    progressLibraries("Vanilla: instalando librerías base…");
    await installVanillaSide(
      inst.minecraftVersion,
      os,
      nativesRel,
      vanillaProgress(instanceId),
    );
    profiler.end("Natives");
    profiler.start("Loader");
    progressLoader(`Fabric: instalando loader ${inst.loaderVersion}…`);
    merged = await installFabricSide(inst.minecraftVersion, inst.loaderVersion);
    await ensureLibrariesDownloaded(merged, os, async (m, done, total) => {
      progressLibraries(m, done, total);
      if (m !== LIBRARY_STEP) await log("info", m, instanceId);
    });
    profiler.end("Loader");
  } else if (inst.loaderType === "forge") {
    profiler.start("Librerías");
    progressLibraries("Vanilla: instalando librerías base…");
    await installVanillaSide(
      inst.minecraftVersion,
      os,
      nativesRel,
      vanillaProgress(instanceId),
    );
    profiler.end("Natives");
    profiler.start("Loader");
    const forgeKey = normalizeForgeKey(inst.minecraftVersion, inst.loaderVersion.trim());
    progressLoader(`Forge: instalando ${forgeKey}…`);
    merged = await installForgeSide(
      javaPath,
      root,
      inst.minecraftVersion,
      forgeKey,
      async (msg) => {
        progressLoader(msg);
        await log("info", msg, instanceId);
      },
    );
    merged = await mergeInheritedVersionJson(merged);
    await ensureLibrariesDownloaded(merged, os, async (m, done, total) => {
      progressLibraries(m, done, total);
      if (m !== LIBRARY_STEP) await log("info", m, instanceId);
    });
    profiler.end("Loader");
  } else if (inst.loaderType === "neoforge") {
    profiler.start("Librerías");
    progressLibraries("Vanilla: instalando librerías base…");
    await installVanillaSide(
      inst.minecraftVersion,
      os,
      nativesRel,
      vanillaProgress(instanceId),
    );
    profiler.end("Natives");
    profiler.start("Loader");
    progressLoader(`NeoForge: instalando loader ${inst.loaderVersion}…`);
    merged = await installNeoForgeSide(
      javaPath,
      root,
      inst.loaderVersion,
      async (msg) => {
        progressLoader(msg);
        await log("info", msg, instanceId);
      },
    );
    merged = await mergeInheritedVersionJson(merged);
    await ensureLibrariesDownloaded(merged, os, async (m, done, total) => {
      progressLibraries(m, done, total);
      if (m !== LIBRARY_STEP) await log("info", m, instanceId);
    });
    profiler.end("Loader");
  } else {
    throw new Error(`Loader desconocido: ${String(inst.loaderType)}`);
  }

  // ─── Classpath ───────────────────────────────────────────────────────────────
  checkAbort();
  profiler.start("Classpath");
  progressLibraries("Construyendo classpath…");
  const cpSep = os === "windows" ? ";" : ":";
  const seen = new Set<string>();
  // group:artifact[:classifier] → índice en cpParts. Perfiles ya cacheados (p. ej. Fabric
  // 1.21.8 con asm 9.6 de vanilla + asm 9.10.1 del loader) pueden traer la misma librería
  // en dos versiones: gana la última (la del loader) y la otra sale del classpath.
  const keyIndex = new Map<string, number>();
  const cpParts: (string | null)[] = [];
  for (const lib of merged.libraries) {
    const a = libraryArtifactRef(lib, os);
    if (!a) continue;
    const libRel = await resolveLibraryRel(a.relPath, {
      preferLegacyRoot: loaderUsesLegacyLibraryRoot(inst.loaderType),
    });
    if (!libRel) continue;
    const p = abs(root, libRel);
    if (seen.has(p)) continue;
    seen.add(p);
    const key = libraryDedupKey(lib);
    if (key) {
      const prev = keyIndex.get(key);
      if (prev !== undefined) cpParts[prev] = null;
      keyIndex.set(key, cpParts.length);
    }
    cpParts.push(p);
  }
  if (inst.loaderType === "custom") {
    progressLibraries(
      "Preparando client.jar personalizado (reempaquetado la 1.ª vez puede tardar ~20 s)…",
    );
  }
  const clientJar = await resolveClientJarResolution(
    root,
    inst.minecraftVersion,
    inst.loaderType,
    merged,
    inst.customClientJar,
  );
  if (clientJar.fallbackNote) {
    await log("warn", clientJar.fallbackNote, instanceId);
  }
  progressLibraries("Aplicando los cambios del Laboratorio…");
  const modifiedJar = await prepareModifiedClient(inst, clientJar.absPath, (m) => log("info", m, instanceId));
  const versionJarAbs = modifiedJar ?? clientJar.absPath;
  cpParts.push(versionJarAbs);
  const classpath = cpParts.filter((p): p is string => p !== null).join(cpSep);
  profiler.end("Classpath");

  const session = await getLaunchSession(active.id);
  // Se cambió el nombre en minecraft.net.
  if (session.username !== active.username) window.dispatchEvent(new Event("metta-accounts-changed"));
  const uuid = uuidWithHyphens(session.uuid);
  const versionType = merged.type ?? "release";

  const rep: LaunchReplacements = {
    auth_player_name: session.username,
    auth_uuid: uuid,
    auth_access_token: session.accessToken,
    game_assets: await prepareOldAssets(merged.assetIndex?.id, inst.instancePath),
    auth_xuid: session.xuid ?? "",
    version_type: versionType,
    user_type: session.userType,
    // Prism y CurseForge pasan la versión vanilla de MC para que el
    // `-DignoreList=${version_name}.jar` de Forge/NeoForge coincida con 1.21.1.jar, no con neoforge-21.1.265.jar.
    version_name:
      inst.loaderType === "forge" || inst.loaderType === "neoforge"
        ? inst.minecraftVersion
        : merged.id,
    minecraft_version: inst.minecraftVersion,
    game_directory: abs(root, inst.instancePath),
    assets_root: abs(root, "shared/assets"),
    assets_index_name: merged.assetIndex?.id ?? "legacy",
    launcher_name: "MettaLauncher",
    launcher_version: __APP_VERSION__,
    classpath,
    library_directory: abs(root, libraryDirectoryRel(inst.loaderType)),
    natives_directory: abs(root, nativesRel),
    primary_jar: versionJarAbs,
    clientid: "metta",
  };

  const globalJvm = (await settingGet("globalJvmArgs")) || "";
  const extraJvm = [...parseJvmArgs(globalJvm), ...parseJvmArgs(inst.jvmArgs)];
  const extraGame = parseGameArgs(inst.gameArgs);
  const res = parseResolution(inst.gameResolution);
  if (res) extraGame.push("--width", String(res.width), "--height", String(res.height));
  else if (inst.gameResolution?.trim()) {
    await log("warn", `Resolución ignorada («${inst.gameResolution}»): usa el formato 1920x1080.`, instanceId);
  }
  if (options.joinWorld) extraGame.push("--quickPlaySingleplayer", options.joinWorld);
  if (options.joinServer?.trim()) {
    const address = parseServerAddress(options.joinServer);
    if (!address) {
      throw new Error(`Dirección de servidor no válida: ${options.joinServer}`);
    }
    extraGame.push(...joinServerArgs(inst.minecraftVersion, address));
    await rememberServer(address);
    await log(
      "info",
      `Entrando directamente a ${formatServerAddress(address)}` +
        (active.kind === "offline"
          ? " (cuenta offline: el servidor debe estar en online-mode=false)."
          : "."),
      instanceId,
    );
  }

  if (inst.loaderType === "forge" && /^1\.[1-7](\.|$)/.test(inst.minecraftVersion)) {
    // Java ya no acepta la firma de entonces y Forge se niega a abrir. El archivo se
    // comprueba al descargarlo, así que se sabe que es el de Mojang.
    extraJvm.unshift("-Dfml.ignoreInvalidMinecraftCertificates=true");
  }
  if (needsLog4jPatch(inst.minecraftVersion, merged.logging)) {
    // Delante de los de la persona: si pone su propia configuración, manda la suya.
    extraJvm.unshift("-Dlog4j2.formatMsgNoLookups=true", `-Dlog4j.configurationFile=${await clientLog4jConfig()}`);
    await log("info", "Protección contra el fallo de seguridad Log4Shell activada.", instanceId);
  }
  const argv = filterLaunchArgsForJava(
    buildLaunchCommand(
      merged,
      os,
      rep,
      extraJvm,
      extraGame,
      Number(inst.minRamMb),
      Number(inst.maxRamMb),
    ),
    javaMajor,
  );

  // ─── Log profiler timings ────────────────────────────────────────────────────
  profiler.start("Proceso Java");
  for (const line of profiler.summary()) {
    await log("info", line, instanceId);
  }

  checkAbort();
  progressStarting(`Iniciando Java en ${javaPath}…`);
  await log("info", `Starting Java: ${javaPath}`, instanceId);
  await spawnJavaGame({
    javaPath,
    cwd: rep.game_directory,
    args: argv,
    env: [["METTA_LAUNCHER", "1"]],
    instanceId,
  });
  await refreshRunningGames();
  if (isLaunchAborted()) {
    // Cancelado justo mientras arrancaba Java.
    if (isGameRunning(instanceId)) await stopJavaGame(instanceId);
    throw new Error("Lanzamiento cancelado por el usuario");
  }
  profiler.end("Proceso Java");
  progressRunning();
  resetLaunchProgress();
  try {
    const rec = RECORDING_ENABLED ? await recorderGetSettings() : null;
    if (rec?.autoRecordOnLaunch) {
      window.setTimeout(() => {
        if (isGameRunning(instanceId)) void recorderStart(rec).catch(console.warn);
      }, 8000);
    }
  } catch {
    /* grabación opcional */
  }

  // Guarda la caché de lanzamiento para validar más rápido la próxima vez
  try {
    await writeLaunchCache(inst.instancePath, {
      mcVersion: inst.minecraftVersion,
      loaderType: inst.loaderType,
      loaderVersion: inst.loaderVersion,
      javaPath,
      javaValidatedAt: new Date().toISOString(),
      lastSuccessfulLaunch: new Date().toISOString(),
    });
  } catch {
    // Si la caché no se puede escribir, no pasa nada
  }

  // Si el usuario lo prefiere, el launcher se minimiza mientras corre el juego.
  const closeOnLaunch = (await settingGet("closeOnLaunch")) === "true";
  if (closeOnLaunch && isGameRunning(instanceId)) {
    try {
      const win = (await import("@tauri-apps/api/window")).getCurrentWindow();
      await win.minimize();
    } catch (e) {
      await log("warn", `No se pudo minimizar la ventana: ${e}`, instanceId);
    }
  }
}

export async function prepareNewInstancePaths(
  _root: string,
  row: InstanceRow,
): Promise<InstanceRow> {
  const base = `instances/${row.id}`;
  const next = { ...row, instancePath: base };
  await mkdirAllCmd(base);
  return next;
}
