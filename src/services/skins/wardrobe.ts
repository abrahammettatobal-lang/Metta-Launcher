/** El armario: skins guardadas en el launcher y la que lleva cada perfil. */
import { invoke } from "@tauri-apps/api/core";
import { resetMicrosoftSkin, resolveMinecraftSkin, settingGet, settingSet, type AccountRow } from "../bridge";
import { applySkinAsResourcePack, clearOfflineSkin, loadOfflineSkin, saveOfflineSkin, upgradeLegacy } from "../minecraft/skinManager";
import type { Picture } from "../textures/pixels";
import { decode, encode } from "../textures/png";
import type { SkinModel } from "./model";
import { guessModel } from "./skin";

export interface SavedSkin {
  id: string;
  name: string;
  model: SkinModel;
  /** PNG en base64. */
  png: string;
  at: string;
}

const KEY = "skins:wardrobe";
export const MAX_SKINS = 300;

export function parseSkins(raw: string | null): SavedSkin[] {
  try {
    const list: unknown = JSON.parse(raw ?? "[]");
    if (!Array.isArray(list)) return [];
    return list.filter((s): s is SavedSkin => typeof s?.id === "string" && typeof s.name === "string" && typeof s.png === "string" && (s.model === "classic" || s.model === "slim"));
  } catch {
    return [];
  }
}

export const loadSkins = async () => parseSkins(await settingGet(KEY));

// Los cambios van en fila: dos a la vez se pisarían.
let queue: Promise<unknown> = Promise.resolve();
function change(edit: (list: SavedSkin[]) => SavedSkin[]): Promise<SavedSkin[]> {
  const next = queue.then(async () => {
    const list = edit(await loadSkins());
    await settingSet(KEY, JSON.stringify(list));
    return list;
  });
  queue = next.catch(() => {});
  return next;
}

export const newSkin = (name: string, model: SkinModel, png: string): SavedSkin => ({ id: crypto.randomUUID(), name: name.trim().slice(0, 60) || "Mi skin", model, png, at: new Date().toISOString() });

/** Guarda una skin nueva o los cambios de una que ya estaba. */
export const keepSkin = (skin: SavedSkin) =>
  change((list) => {
    if (list.some((s) => s.id === skin.id)) return list.map((s) => (s.id === skin.id ? skin : s));
    if (list.length >= MAX_SKINS) throw new Error(`El armario está lleno: caben ${MAX_SKINS} skins.`);
    return [skin, ...list];
  });
export const dropSkin = (id: string) => change((list) => list.filter((s) => s.id !== id));

export const toUrl = (png: string) => `data:image/png;base64,${png}`;
export const toPng = (p: Picture) => encode(p).split(",")[1]!;

/** Abre una skin; las antiguas de 64 × 32 se completan. */
export async function openSkin(url: string): Promise<Picture> {
  const p = await decode(url);
  if (p.width !== 64 || (p.height !== 64 && p.height !== 32)) throw new Error(`Una skin mide 64 × 64 píxeles; esta imagen mide ${p.width} × ${p.height}.`);
  if (p.height === 64) return p;
  const { width, height, data } = upgradeLegacy(new ImageData(new Uint8ClampedArray(p.data), 64, 32));
  return { width, height, data };
}

export async function skinFromFile(file: File): Promise<SavedSkin> {
  const url = URL.createObjectURL(file);
  try {
    const p = await openSkin(url);
    return newSkin(file.name.replace(/\.png$/i, ""), guessModel(p), toPng(p));
  } finally {
    URL.revokeObjectURL(url);
  }
}

/** La skin que lleva ahora un jugador con cuenta oficial. */
export async function skinFromPlayer(name: string): Promise<SavedSkin> {
  const r = await resolveMinecraftSkin(name);
  const url = URL.createObjectURL(new Blob([new Uint8Array(r.skinBytes)], { type: "image/png" }));
  try {
    return newSkin(r.name, r.model, toPng(await openSkin(url)));
  } finally {
    URL.revokeObjectURL(url);
  }
}

const bytes = (png: string) => Uint8Array.from(atob(png), (c) => c.charCodeAt(0));

export async function wear(account: AccountRow, skin: SavedSkin): Promise<void> {
  if (account.kind === "microsoft") await invoke("skin_upload", { accountId: account.id, png: skin.png, slim: skin.model === "slim" });
  else await saveOfflineSkin(account.id, bytes(skin.png), skin.model, skin.name);
}

export const takeOff = (account: AccountRow) => (account.kind === "microsoft" ? resetMicrosoftSkin(account.id) : clearOfflineSkin(account.id));

/** La que lleva el perfil. La de una cuenta de Microsoft la guarda Mojang, no el launcher. */
export async function worn(account: AccountRow | undefined): Promise<SavedSkin | null> {
  if (!account) return null;
  if (account.kind === "microsoft") return skinFromPlayer(account.username).catch(() => null);
  const s = await loadOfflineSkin(account.id);
  return s && { id: "", name: s.sourceName, model: s.model, png: s.pngBase64, at: "" };
}

export const installSkin = (instancePath: string, version: string, skin: SavedSkin) =>
  applySkinAsResourcePack(instancePath, bytes(skin.png), skin.model, version);
export const exportSkin = (dest: string, skin: SavedSkin) => invoke<void>("skin_export", { dest, png: skin.png });
