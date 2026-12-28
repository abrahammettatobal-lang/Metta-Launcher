/** De lo que elige el usuario a los cambios concretos en el código. */
import {
  codeOpen,
  codePrepare,
  codeProbe,
  recipeRead,
  recipeSave,
  type CodeEdit,
  type CodeFound,
  type CodeTarget,
  type CodeValue,
  type Recipe,
  type TweakValue,
} from "../api/codelab";
import type { InstanceRow } from "../bridge";
import { ensureGameFiles } from "../minecraft/gameFilesDownload";
import { TWEAKS, tweakById, type Tweak } from "./tweaks";

/** Dónde está cada ajuste en una versión. Sin entrada: esa versión no lo admite. */
export type Available = Map<string, (CodeFound | null)[]>;

export const emptyRecipe = (version: string): Recipe => ({ enabled: true, version, tweaks: {}, edits: [] });

/** `custom` ya trae su propio código; Forge y NeoForge rehacen el juego por su cuenta. */
export function unsupportedReason(row: Pick<InstanceRow, "loaderType">): string | null {
  if (row.loaderType === "vanilla" || row.loaderType === "fabric") return null;
  if (row.loaderType === "custom") return "Esta instancia usa un client.jar tuyo, que ya puede llevar cambios.";
  return "Forge y NeoForge preparan su propia copia del juego y no aceptan estos cambios. Usa una instancia normal o de Fabric.";
}

const ready = new Map<string, Promise<void>>();

/** Prepara el código de una versión: el juego y los nombres que publica Mojang. */
export function ensureCode(version: string): Promise<void> {
  const known = ready.get(version);
  if (known) return known;
  const work = (async () => {
    await ensureGameFiles(version, ["client", "client_mappings"]);
    await codeOpen(version);
  })();
  ready.set(version, work);
  // Si falla (sin conexión, por ejemplo), la próxima vez se intenta de nuevo.
  work.catch(() => ready.delete(version));
  return work;
}

const plainTarget = ({ class: owner, method, signature, find, nth }: CodeTarget): CodeTarget => ({
  class: owner,
  method,
  signature,
  find,
  nth: nth ?? 0,
});

const probed = new Map<string, Available>();

export async function availableTweaks(version: string): Promise<Available> {
  const known = probed.get(version);
  if (known) return known;
  const found = await codeProbe(version, TWEAKS.flatMap((t) => t.targets.map(plainTarget)));
  const available: Available = new Map();
  let at = 0;
  for (const t of TWEAKS) {
    const mine = found.slice(at, (at += t.targets.length));
    if (mine.some((f) => f !== null) && mine.every((f, i) => f !== null || t.targets[i]!.optional)) available.set(t.id, mine);
  }
  probed.set(version, available);
  return available;
}

export function baseValue(tweak: Tweak): TweakValue | null {
  return tweak.control.kind === "toggle" ? false : tweak.control.base;
}

/** El valor se puede usar tal cual: ni otro tipo, ni fuera de los límites. */
export function acceptable(tweak: Tweak, value: unknown): value is TweakValue {
  const c = tweak.control;
  switch (c.kind) {
    case "toggle":
      return typeof value === "boolean";
    case "range":
    case "number":
      if (c.kind === "number" && !Number.isInteger(value)) return false;
      return typeof value === "number" && Number.isFinite(value) && value >= c.min && value <= c.max;
    case "choice":
      return typeof value === "string" && c.options.some(([v]) => v === value);
    case "text":
      return typeof value === "string" && value.trim() !== "" && value.length <= c.maxLength;
  }
}

/** Un valor igual al original no es un cambio: se quita de la receta. */
export function setTweak(tweaks: Recipe["tweaks"], tweak: Tweak, value: TweakValue): Recipe["tweaks"] {
  const { [tweak.id]: _old, ...rest } = tweaks;
  return value === baseValue(tweak) || !acceptable(tweak, value) ? rest : { ...rest, [tweak.id]: value };
}

export function compileTweaks(tweaks: Recipe["tweaks"], available: Available): { edits: CodeEdit[]; missing: string[] } {
  const edits: CodeEdit[] = [];
  const missing: string[] = [];
  for (const [id, value] of Object.entries(tweaks)) {
    const tweak = tweakById.get(id);
    const found = available.get(id);
    if (!tweak || !found || !acceptable(tweak, value)) {
      missing.push(tweak?.name ?? id);
      continue;
    }
    tweak.targets.forEach((t, i) => {
      const place = found[i];
      if (!place) return;
      const written = t.to(value);
      edits.push({
        source: id,
        class: place.class,
        method: t.method,
        signature: place.signature,
        change:
          t.find && place.index !== null && written
            ? { kind: "constant", index: place.index, original: t.find, value: written }
            : { kind: "result", value: written },
      });
    });
  }
  return { edits, missing };
}

export const manualEdits = (recipe: Recipe) => recipe.edits.filter((e) => e.source === "manual");

/** Mismo sitio del código, aunque el valor sea otro. */
export function samePlace(a: CodeEdit, b: CodeEdit): boolean {
  return (
    a.class === b.class &&
    a.method === b.method &&
    a.signature === b.signature &&
    a.change.kind === b.change.kind &&
    (a.change.kind !== "constant" || b.change.kind !== "constant" || a.change.index === b.change.index)
  );
}

export const sameValue = (a: CodeValue, b: CodeValue) => a.type === b.type && a.value === b.value;

/** Añade un cambio hecho a mano. Volver al valor original lo quita. */
export function withManualEdit(recipe: Recipe, edit: CodeEdit): Recipe {
  const edits = recipe.edits.filter((e) => e.source !== "manual" || !samePlace(e, edit));
  const back = edit.change.kind === "constant" && sameValue(edit.change.original, edit.change.value);
  return { ...recipe, edits: back ? edits : [...edits, { ...edit, source: "manual" }] };
}

export const withManualEdits = (recipe: Recipe, edits: CodeEdit[]): Recipe => edits.reduce(withManualEdit, recipe);

/** Rehace los cambios de una receta para otra versión del juego. */
export async function adaptRecipe(recipe: Recipe, version: string): Promise<{ recipe: Recipe; lost: string[] }> {
  const available = await availableTweaks(version);
  const { edits, missing } = compileTweaks(recipe.tweaks, available);
  const manual = manualEdits(recipe);
  const found = manual.length
    ? await codeProbe(version, manual.map((e) => ({ class: e.class, method: e.method, signature: e.signature, nth: 0 })))
    : [];
  const kept: CodeEdit[] = [];
  const lost = [...missing];
  manual.forEach((e, i) => {
    // De una versión a otra los números cambian de sitio: solo se conservan los
    // cambios de resultado y los de la misma versión.
    if (found[i] && (e.change.kind === "result" || recipe.version === version)) kept.push({ ...e, class: found[i].class });
    else lost.push(e.label ?? `${e.class.split(".").pop()}.${e.method}`);
  });
  const tweaks = Object.fromEntries(Object.entries(recipe.tweaks).filter(([id]) => available.has(id) && tweakById.has(id)));
  return { recipe: { ...recipe, version, tweaks, edits: [...edits, ...kept] }, lost: [...new Set(lost)] };
}

/**
 * Antes de jugar: devuelve el juego con los cambios de la instancia, o `null`
 * si se juega con el original.
 */
export async function prepareModifiedClient(
  row: Pick<InstanceRow, "instancePath" | "minecraftVersion" | "loaderType">,
  jar: string,
  note: (message: string) => Promise<void>,
): Promise<string | null> {
  const recipe = await recipeRead(row.instancePath);
  if (recipe.enabled && recipe.edits.length && !unsupportedReason(row)) {
    await ensureCode(row.minecraftVersion);
    if (recipe.version !== row.minecraftVersion) {
      const next = await adaptRecipe(recipe, row.minecraftVersion);
      await recipeSave(row.instancePath, next.recipe);
      if (next.lost.length) {
        await note(`Laboratorio: estos cambios no existen en ${row.minecraftVersion} y se han quitado: ${next.lost.join(", ")}.`);
      }
    }
  }
  const prepared = await codePrepare(row.instancePath, row.minecraftVersion, row.loaderType, jar);
  if (!prepared) return null;
  await note(`Laboratorio: se juega con ${prepared.changes} ${prepared.changes === 1 ? "cambio" : "cambios"} en el código.`);
  return prepared.path;
}

// ─── Compartir ───────────────────────────────────────────────────────────────

const MARK = "metta-laboratorio";

/** Solo viajan los cambios, nunca el juego. */
export function exportRecipe(recipe: Recipe, name: string): string {
  const manual = manualEdits(recipe);
  return JSON.stringify({ type: MARK, format: 1, name, version: recipe.version, tweaks: recipe.tweaks, manual }, null, 2);
}

const isValue = (v: unknown): v is CodeValue => {
  const c = v as CodeValue | null;
  if (typeof c !== "object" || c === null) return false;
  return c.type === "long" || c.type === "string" ? typeof c.value === "string" : ["int", "float", "double"].includes(c.type) && typeof c.value === "number";
};

const isEdit = (e: unknown): e is CodeEdit => {
  const c = e as CodeEdit | null;
  if (typeof c !== "object" || c === null) return false;
  if (![c.class, c.method, c.signature].every((s) => typeof s === "string")) return false;
  const change = c.change as CodeEdit["change"] | undefined;
  if (change?.kind === "result") return change.value === null || isValue(change.value);
  return change?.kind === "constant" && Number.isInteger(change.index) && isValue(change.original) && isValue(change.value);
};

export function importRecipe(raw: string): { name: string; recipe: Recipe } {
  let data: Record<string, unknown>;
  try {
    data = JSON.parse(raw) as Record<string, unknown>;
  } catch {
    throw new Error("Ese texto no es una receta del Laboratorio.");
  }
  if (data?.type !== MARK || typeof data.version !== "string") throw new Error("Ese texto no es una receta del Laboratorio.");
  const tweaks: Recipe["tweaks"] = {};
  for (const [id, value] of Object.entries((data.tweaks as object | null) ?? {})) {
    const tweak = tweakById.get(id);
    if (tweak && acceptable(tweak, value)) tweaks[id] = value;
  }
  const manual = Array.isArray(data.manual) ? data.manual.filter(isEdit).map((e) => ({ ...e, source: "manual", label: typeof e.label === "string" ? e.label.slice(0, 120) : undefined })) : [];
  return {
    name: typeof data.name === "string" ? data.name.slice(0, 60) : "Receta",
    recipe: { enabled: true, version: data.version, tweaks, edits: manual },
  };
}
