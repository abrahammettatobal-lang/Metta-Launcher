import {
  mkdirAllCmd,
  pathExists,
  readTextFile,
  settingGet,
  settingSet,
  writeBinaryFile,
  writeTextFile,
} from "../bridge";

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
const PACK_ID = `file/${PACK_DIR}`;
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
function upgradeLegacySkin(src: ImageData): ImageData {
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
  return dst;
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
    img = upgradeLegacySkin(img);
    srcModel = "classic";
  }
  const [classic, slim] = await Promise.all([
    encodePng(convertArms(img, srcModel, "classic")),
    encodePng(convertArms(img, srcModel, "slim")),
  ]);
  return { classic, slim };
}

// ─── Resource pack ─────────────────────────────────────────────────────────────

/**
 * Instala la skin como resource pack en una instancia y lo deja activado en
 * `options.txt`. Funciona en todas las versiones: ≤1.19.2 (`entity/steve|alex`),
 * 1.19.3+ (`entity/player/wide|slim/*`) y 1.21.9+ (pack.mcmeta con min/max_format).
 */
export async function applySkinAsResourcePack(
  instancePath: string,
  skinData: Uint8Array,
  model: SkinModel,
): Promise<void> {
  const { classic, slim } = await prepareSkinVariants(skinData, model);
  const packRoot = `${instancePath}/resourcepacks/${PACK_DIR}`;
  const entityDir = `${packRoot}/assets/minecraft/textures/entity`;

  // ≤ 1.19.2: solo existían steve (wide) y alex (slim).
  await mkdirAllCmd(entityDir);
  await writeBinaryFile(`${entityDir}/steve.png`, classic);
  await writeBinaryFile(`${entityDir}/alex.png`, slim);

  // ≥ 1.19.3: 9 skins por defecto, cada una en versión wide y slim.
  const wideDir = `${entityDir}/player/wide`;
  const slimDir = `${entityDir}/player/slim`;
  await mkdirAllCmd(wideDir);
  await mkdirAllCmd(slimDir);
  for (const name of CLASSIC_DEFAULTS) {
    await writeBinaryFile(`${wideDir}/${name}.png`, classic);
    await writeBinaryFile(`${slimDir}/${name}.png`, slim);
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
  await writeTextFile(`${packRoot}/pack.mcmeta`, JSON.stringify(mcmeta, null, 2));

  await upsertOptionLine(instancePath, "resourcePacks", PACK_ID);
  await upsertOptionLine(instancePath, "incompatibleResourcePacks", PACK_ID);
}

async function upsertOptionLine(
  instancePath: string,
  key: string,
  packId: string,
): Promise<void> {
  const optionsPath = `${instancePath}/options.txt`;
  let optionsText = "";
  if (await pathExists(optionsPath)) {
    optionsText = await readTextFile(optionsPath);
  }
  const lines = optionsText.length ? optionsText.split(/\r?\n/) : [];

  let found = false;
  for (let i = 0; i < lines.length; i++) {
    if (lines[i].startsWith(`${key}:`)) {
      found = true;
      let arr: string[] = [];
      try {
        arr = JSON.parse(lines[i].substring(key.length + 1));
        if (!Array.isArray(arr)) arr = [];
      } catch {
        arr = key === "resourcePacks" ? ["vanilla"] : [];
      }
      if (!arr.includes(packId)) arr.push(packId);
      lines[i] = `${key}:${JSON.stringify(arr)}`;
      break;
    }
  }
  if (!found) {
    const base = key === "resourcePacks" ? ["vanilla", packId] : [packId];
    lines.push(`${key}:${JSON.stringify(base)}`);
  }
  await writeTextFile(optionsPath, lines.join("\n"));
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

/** Llamado al lanzar: si la cuenta offline tiene skin guardada, la instala en la instancia. */
export async function applySavedOfflineSkin(
  accountId: string,
  instancePath: string,
): Promise<SavedOfflineSkin | null> {
  const saved = await loadOfflineSkin(accountId);
  if (!saved) return null;
  await applySkinAsResourcePack(instancePath, fromBase64(saved.pngBase64), saved.model);
  return saved;
}
