import {
  mkdirAllCmd,
  pathExists,
  removeDirRecursive,
  settingGet,
  settingSet,
  writeBinaryFile,
  writeTextFile,
} from "../bridge";
import { setSkinPack } from "../api/content";

export type SkinModel = "classic" | "slim";

/**
 * Skins para cuentas offline mediante un resource pack local (`MettaSkin`).
 *
 * Sin cuenta Microsoft el juego no descarga ninguna skin: usa una de las 9 skins
 * por defecto (steve, alex, ari…) y la elige a partir del UUID offline, **tanto
 * la textura como el modelo de brazos** (slim 3px / wide 4px). Por eso el pack
 * sustituye las 18 texturas por defecto: las de `wide/` con la skin en brazos de
 * 4px y las de `slim/` con la skin en brazos de 3px. Así se ve tu skin sea cual
 * sea la que el juego haya elegido para tu nombre.
 */

const CLASSIC_DEFAULTS = ["steve", "alex", "ari", "efe", "kai", "makena", "noor", "sunny", "zuri"];
const PACK_DIR = "MettaSkin";
/** Formato de resource pack más alto que declaramos (cubre versiones futuras). */
const MIN_PACK_FORMAT = 15;
const MAX_PACK_FORMAT = 999;

// ─── Imagen ────────────────────────────────────────────────────────────────────

async function decodePng(bytes: Uint8Array): Promise<ImageData> {
  const blob = new Blob([bytes as BlobPart], { type: "image/png" });
  const bmp = await createImageBitmap(blob);
  const canvas = document.createElement("canvas");
  canvas.width = bmp.width;
  canvas.height = bmp.height;
  const ctx = canvas.getContext("2d", { willReadFrequently: true });
  if (!ctx) throw new Error("No se pudo procesar la skin (canvas no disponible).");
  ctx.drawImage(bmp, 0, 0);
  bmp.close();
  return ctx.getImageData(0, 0, canvas.width, canvas.height);
}

async function encodePng(img: ImageData): Promise<Uint8Array> {
  const canvas = document.createElement("canvas");
  canvas.width = img.width;
  canvas.height = img.height;
  const ctx = canvas.getContext("2d");
  if (!ctx) throw new Error("No se pudo procesar la skin (canvas no disponible).");
  ctx.putImageData(img, 0, 0);
  const blob = await new Promise<Blob | null>((res) => canvas.toBlob(res, "image/png"));
  if (!blob) throw new Error("No se pudo codificar la skin como PNG.");
  return new Uint8Array(await blob.arrayBuffer());
}

function copyRect(
  src: ImageData,
  dst: ImageData,
  sx: number,
  sy: number,
  dx: number,
  dy: number,
  w: number,
  h: number,
  opts: { mirror?: boolean; dstW?: number } = {},
): void {
  const outW = opts.dstW ?? w;
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < outW; x++) {
      // Reescalado horizontal nearest-neighbour (4px ↔ 3px de brazo).
      let srcX = Math.floor((x * w) / outW);
      if (opts.mirror) srcX = w - 1 - srcX;
      const si = ((sy + y) * src.width + (sx + srcX)) * 4;
      const di = ((dy + y) * dst.width + (dx + x)) * 4;
      dst.data[di] = src.data[si];
      dst.data[di + 1] = src.data[si + 1];
      dst.data[di + 2] = src.data[si + 2];
      dst.data[di + 3] = src.data[si + 3];
    }
  }
}

function clearRect(img: ImageData, x0: number, y0: number, w: number, h: number): void {
  for (let y = y0; y < y0 + h; y++) {
    for (let x = x0; x < x0 + w; x++) {
      const i = (y * img.width + x) * 4;
      img.data[i] = img.data[i + 1] = img.data[i + 2] = img.data[i + 3] = 0;
    }
  }
}

/** Skins antiguas 64×32 → 64×64, espejando brazo y pierna como hace el propio juego. */
export function upgradeLegacy(src: ImageData): ImageData {
  const dst = new ImageData(64, 64);
  copyRect(src, dst, 0, 0, 0, 0, 64, 32);
  const mirrorLimb = (us: number, vs: number, ud: number, vd: number) => {
    const m = { mirror: true };
    copyRect(src, dst, us + 4, vs, ud + 4, vd, 4, 4, m); // arriba
    copyRect(src, dst, us + 8, vs, ud + 8, vd, 4, 4, m); // abajo
    copyRect(src, dst, us, vs + 4, ud + 8, vd + 4, 4, 12, m); // exterior → interior
    copyRect(src, dst, us + 4, vs + 4, ud + 4, vd + 4, 4, 12, m); // frente
    copyRect(src, dst, us + 8, vs + 4, ud, vd + 4, 4, 12, m); // interior → exterior
    copyRect(src, dst, us + 12, vs + 4, ud + 12, vd + 4, 4, 12, m); // espalda
  };
  mirrorLimb(0, 16, 16, 48); // pierna derecha → izquierda
  mirrorLimb(40, 16, 32, 48); // brazo derecho → izquierdo
  clearSolidHat(dst);
  return dst;
}

/**
 * Muchas skins antiguas traen la zona del gorro rellena de un color, sin nada
 * transparente. El juego la vacía al cargarlas; si no, taparía la cabeza entera.
 */
export function clearSolidHat(img: Pick<ImageData, "data" | "width">): void {
  const alpha: number[] = [];
  for (let y = 0; y < 32; y++) for (let x = 32; x < 64; x++) alpha.push((y * img.width + x) * 4 + 3);
  // Mira toda la mitad derecha, como hace el juego.
  if (alpha.some((i) => img.data[i]! < 128)) return;
  for (const i of alpha) if (i < 16 * img.width * 4) img.data[i] = 0;
}

/** Orígenes UV de brazos y mangas (capa base y capa exterior, ambos lados). */
const ARM_ORIGINS: Array<[number, number]> = [
  [40, 16],
  [40, 32],
  [32, 48],
  [48, 48],
];

/** Convierte los brazos de una skin entre modelo classic (4px) y slim (3px). */
function convertArms(src: ImageData, from: SkinModel, to: SkinModel): ImageData {
  if (from === to) return new ImageData(new Uint8ClampedArray(src.data), src.width, src.height);
  const dst = new ImageData(new Uint8ClampedArray(src.data), src.width, src.height);
  const ws = from === "slim" ? 3 : 4;
  const wd = to === "slim" ? 3 : 4;
  const d = 4;
  const h = 12;
  for (const [u, v] of ARM_ORIGINS) {
    clearRect(dst, u, v, 16, 16);
    // arriba / abajo (ancho w × fondo d)
    copyRect(src, dst, u + d, v, u + d, v, ws, d, { dstW: wd });
    copyRect(src, dst, u + d + ws, v, u + d + wd, v, ws, d, { dstW: wd });
    // lateral derecho, frente, lateral izquierdo, espalda
    copyRect(src, dst, u, v + d, u, v + d, d, h);
    copyRect(src, dst, u + d, v + d, u + d, v + d, ws, h, { dstW: wd });
    copyRect(src, dst, u + d + ws, v + d, u + d + wd, v + d, d, h);
    copyRect(src, dst, u + d + ws + d, v + d, u + d + wd + d, v + d, ws, h, { dstW: wd });
  }
  return dst;
}

/** Devuelve la skin en 64×64 con brazos classic y slim, lista para el pack. */
export async function prepareSkinVariants(
  skinData: Uint8Array,
  model: SkinModel,
): Promise<{ classic: Uint8Array; slim: Uint8Array }> {
  let img = await decodePng(skinData);
  if (img.width !== 64 || (img.height !== 64 && img.height !== 32)) {
    throw new Error(
      `La skin debe medir 64×64 (o 64×32 antigua); esta mide ${img.width}×${img.height}.`,
    );
  }
  let srcModel = model;
  if (img.height === 32) {
    img = upgradeLegacy(img);
    srcModel = "classic";
  }
  const [classic, slim] = await Promise.all([
    encodePng(convertArms(img, srcModel, "classic")),
    encodePng(convertArms(img, srcModel, "slim")),
  ]);
  return { classic, slim };
}

// ─── Resource pack ─────────────────────────────────────────────────────────────

/** Recorta una skin a la mitad de arriba: antes de la 1.8 no había mangas ni brazos distintos. */
async function topHalf(png: Uint8Array): Promise<Uint8Array> {
  const img = await decodePng(png);
  const half = new ImageData(64, 32);
  copyRect(img, half, 0, 0, 0, 0, 64, 32);
  return encodePng(half);
}

export type SkinFiles = "textura" | "clásica" | "doble" | "todas";

/** Dónde y cómo guarda cada versión del juego la skin por defecto. */
export function skinFilesFor(version: string): SkinFiles {
  const snapshot = /^(\d\d)w(\d\d)/.exec(version);
  if (snapshot) {
    const at = Number(snapshot[1]) * 100 + Number(snapshot[2]);
    // 13w24a trajo los paquetes de recursos, 14w02a las skins dobles y 22w45a las nueve.
    return at < 1324 ? "textura" : at < 1402 ? "clásica" : at < 2245 ? "doble" : "todas";
  }
  if (/^[abc]\d|^inf|^rd/.test(version)) return "textura";
  const [major = 0, minor = 0, patch = 0] = version.split(/[^\d]+/).map(Number);
  if (major !== 1) return "todas";
  if (minor <= 5) return "textura";
  if (minor <= 7) return "clásica";
  return minor < 19 || (minor === 19 && patch < 3) ? "doble" : "todas";
}

/** Las carpetas donde puede estar: la segunda es la de antes de la 1.6. */
const packRoots = (instancePath: string) => [`${instancePath}/resourcepacks/${PACK_DIR}`, `${instancePath}/texturepacks/${PACK_DIR}`];

/**
 * Instala la skin como paquete de recursos en una instancia y lo deja activado en
 * `options.txt`, cada versión del juego con su propio formato.
 */
export async function applySkinAsResourcePack(
  instancePath: string,
  skinData: Uint8Array,
  model: SkinModel,
  version: string,
): Promise<string> {
  const { classic, slim } = await prepareSkinVariants(skinData, model);
  const files = skinFilesFor(version);
  const [modernRoot, oldRoot] = packRoots(instancePath) as [string, string];

  if (files === "textura") {
    await mkdirAllCmd(`${oldRoot}/mob`);
    await writeBinaryFile(`${oldRoot}/mob/char.png`, await topHalf(classic));
    // Sin este archivo el juego no reconoce la carpeta como paquete.
    await writeTextFile(`${oldRoot}/pack.txt`, "Skin personalizada\nMetta Launcher\n");
    await setSkinPack(instancePath, version, true);
    return oldRoot;
  }

  const entityDir = `${modernRoot}/assets/minecraft/textures/entity`;
  await mkdirAllCmd(entityDir);
  await writeBinaryFile(`${entityDir}/steve.png`, files === "clásica" ? await topHalf(classic) : classic);
  if (files !== "clásica") await writeBinaryFile(`${entityDir}/alex.png`, slim);

  if (files === "todas") {
    // ≥ 1.19.3: 9 skins por defecto, cada una en versión wide y slim.
    const wideDir = `${entityDir}/player/wide`;
    const slimDir = `${entityDir}/player/slim`;
    await mkdirAllCmd(wideDir);
    await mkdirAllCmd(slimDir);
    for (const name of CLASSIC_DEFAULTS) {
      await writeBinaryFile(`${wideDir}/${name}.png`, classic);
      await writeBinaryFile(`${slimDir}/${name}.png`, slim);
    }
  }

  // Desde 1.21.9 (formato 65+) el juego exige min_format/max_format y rechaza
  // packs multiversión cuyo mínimo sea menor que 15 (1.20). Por eso el rango
  // empieza en 15; las versiones anteriores lo ven como "incompatible", pero lo
  // cargan igual porque también va en incompatibleResourcePacks.
  const mcmeta = {
    pack: {
      pack_format: MIN_PACK_FORMAT,
      supported_formats: [MIN_PACK_FORMAT, MAX_PACK_FORMAT],
      min_format: MIN_PACK_FORMAT,
      max_format: MAX_PACK_FORMAT,
      description: `Skin personalizada (${model === "slim" ? "Slim" : "Classic"}) — Metta Launcher`,
    },
  };
  await writeTextFile(`${modernRoot}/pack.mcmeta`, JSON.stringify(mcmeta, null, 2));
  await setSkinPack(instancePath, version, true);
  return modernRoot;
}

/** Señala los paquetes que puso el lanzador solo; los instalados a mano no se quitan. */
const AUTO_MARK = ".metta-auto";

/** Quita la skin que se aplicó sola en otra partida: esa cuenta ya no la usa. */
export async function removeAutoSkin(instancePath: string, version: string): Promise<boolean> {
  let removed = false;
  for (const dir of packRoots(instancePath)) {
    if (!(await pathExists(`${dir}/${AUTO_MARK}`))) continue;
    await setSkinPack(instancePath, version, false);
    await removeDirRecursive(dir);
    removed = true;
  }
  return removed;
}

// ─── Skin guardada por cuenta offline ──────────────────────────────────────────

export interface SavedOfflineSkin {
  /** Nombre del jugador del que se copió la skin (solo informativo). */
  sourceName: string;
  model: SkinModel;
  /** PNG original en base64. */
  pngBase64: string;
}

const skinKey = (accountId: string) => `offlineSkin:${accountId}`;

function toBase64(bytes: Uint8Array): string {
  let s = "";
  for (let i = 0; i < bytes.length; i += 0x8000) {
    s += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  }
  return btoa(s);
}

function fromBase64(b64: string): Uint8Array {
  const bin = atob(b64);
  const out = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
  return out;
}

export async function saveOfflineSkin(
  accountId: string,
  skinData: Uint8Array,
  model: SkinModel,
  sourceName: string,
): Promise<void> {
  // Valida (dimensiones / PNG) antes de guardar.
  await prepareSkinVariants(skinData, model);
  const row: SavedOfflineSkin = { sourceName, model, pngBase64: toBase64(skinData) };
  await settingSet(skinKey(accountId), JSON.stringify(row));
}

export async function loadOfflineSkin(accountId: string): Promise<SavedOfflineSkin | null> {
  const raw = await settingGet(skinKey(accountId));
  if (!raw) return null;
  try {
    const row = JSON.parse(raw) as SavedOfflineSkin;
    return row?.pngBase64 ? row : null;
  } catch {
    return null;
  }
}

export async function clearOfflineSkin(accountId: string): Promise<void> {
  await settingSet(skinKey(accountId), "");
}

/** Llamado al lanzar: pone la skin guardada de la cuenta offline, o retira la de otra cuenta. */
export async function applySavedOfflineSkin(
  accountId: string | null,
  instancePath: string,
  version: string,
): Promise<SavedOfflineSkin | null> {
  const saved = accountId ? await loadOfflineSkin(accountId) : null;
  if (!saved) {
    await removeAutoSkin(instancePath, version);
    return null;
  }
  const dir = await applySkinAsResourcePack(instancePath, fromBase64(saved.pngBase64), saved.model, version);
  await writeTextFile(`${dir}/${AUTO_MARK}`, "");
  return saved;
}
