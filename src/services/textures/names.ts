import { gameName, plainText, pretty, type GameNames } from "../game/gameFiles";
import { t as translate } from "../../i18n";

export const FOLDERS: { id: string; label: string }[] = [
  { id: "block", label: "Bloques" },
  { id: "item", label: "Objetos" },
  { id: "entity", label: "Criaturas" },
  { id: "painting", label: "Cuadros" },
  { id: "particle", label: "Partículas" },
  { id: "environment", label: "Cielo" },
  { id: "gui", label: "Menús" },
  { id: "", label: "Lo demás" },
];

/** Final del nombre de una textura → lo que enseña. */
const PARTS: [string, string][] = [
  ["_side_overlay", "borde"],
  ["_stage0", "fase 1"], ["_stage1", "fase 2"], ["_stage2", "fase 3"], ["_stage3", "fase 4"], ["_stage4", "fase 5"], ["_stage5", "fase 6"], ["_stage6", "fase 7"], ["_stage7", "fase 8"],
  ["_front_on", "delante, en marcha"], ["_on", "encendido"], ["_lit", "encendido"], ["_off", "apagado"], ["_active", "activo"],
  ["_top", "arriba"], ["_bottom", "abajo"], ["_side", "lado"], ["_front", "delante"], ["_back", "detrás"], ["_end", "extremo"], ["_inner", "por dentro"], ["_open", "abierto"],
  ["_still", "quieta"], ["_flow", "corriendo"], ["_overlay", "capa de encima"], ["_moist", "mojada"], ["_base", "base"],
];

/** Nombre de una textura: «Horno (delante, en marcha)». */
export function textureName(names: GameNames, texture: string): string {
  const [folder = "", ...rest] = texture.split("/");
  const last = rest.at(-1) ?? folder;
  const known = (id: string) => names[`block.minecraft.${id}`] ?? names[`item.minecraft.${id}`];
  if (folder === "entity") {
    // «Diamante» a secas no dice si es la armadura de una persona o de un caballo.
    const thing = known(last);
    const own = names[`entity.minecraft.${last}`] ?? (thing && rest.length > 1 ? `${thing} (${pretty(rest.slice(0, -1).join(" ")).toLowerCase()})` : thing);
    const group = rest.length > 1 ? names[`entity.minecraft.${rest[0]}`] : undefined;
    return own ?? (group ? `${group}: ${pretty(last).toLowerCase()}` : pretty(rest.join(" ")));
  }
  if (folder !== "block" && folder !== "item") return pretty(rest.join(" ") || folder);
  const direct = known(last);
  if (direct) return direct;
  for (const [end, what] of PARTS) {
    if (!last.endsWith(end)) continue;
    const base = last.slice(0, -end.length);
    const found = known(base) ?? known(`${base}_block`) ?? known(`${base}s`);
    if (found) return `${found} (${what})`;
  }
  return gameName(names, "item", last);
}

export function findTextures(all: string[], names: GameNames, folder: string | null, text: string): string[] {
  const words = plainText(text).split(/\s+/).filter(Boolean);
  const listed = new Set(FOLDERS.map((f) => f.id).filter(Boolean));
  const rows = all.filter((t) => {
    if (folder === null) return true;
    const own = t.split("/")[0]!;
    return folder ? own === folder : !listed.has(own);
  });
  if (!words.length) return rows;
  return rows
    .map((t) => ({ t, name: plainText(translate(textureName(names, t))), id: t.replace(/[_/]/g, " ") }))
    .filter(({ name, id }) => words.every((w) => name.includes(w) || id.includes(w)))
    .sort((a, b) => Number(b.name.startsWith(words[0]!)) - Number(a.name.startsWith(words[0]!)) || a.name.length - b.name.length)
    .map(({ t }) => t);
}
