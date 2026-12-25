import { modrinthInstall, modrinthVersions, packSetEnabled } from "../api/content";
import { optionsRead, optionsWrite } from "../api/library";
import { instanceGet, instanceSave, type InstanceRow } from "../bridge";
import { STARTER_MODS } from "../create/starterMods";
import { deleteMod, listMods, setModEnabled } from "../modsService";
import type { Improvement } from "./plan";

/** Lo necesario para dejarlo todo como estaba. */
export interface Undo {
  when: string;
  titles: string[];
  options: [string, string][];
  row: Partial<Pick<InstanceRow, "minRamMb" | "maxRamMb" | "jvmArgs">>;
  /** Mods que se instalaron, con sus dependencias. */
  installed: string[];
  disabled: string[];
  shader: string | null;
}

export interface Applied {
  undo: Undo;
  /** Lo que no se pudo hacer y por qué. */
  failed: string[];
}

const message = (e: unknown) => (e instanceof Error ? e.message : String(e));

export async function applyPlan(
  id: string,
  chosen: Improvement[],
  shader: string | null,
  onStep: (text: string) => void = () => {},
): Promise<Applied> {
  const row = await instanceGet(id);
  if (!row) throw new Error("Esta instancia ya no existe.");
  const undo: Undo = { when: new Date().toISOString(), titles: [], options: [], row: {}, installed: [], disabled: [], shader: null };
  const failed: string[] = [];
  const attempt = async (items: Improvement[], work: () => Promise<void>) => {
    try {
      await work();
      undo.titles.push(...items.map((i) => i.title));
    } catch (e) {
      failed.push(`${items.map((i) => i.title).join(", ")}: ${message(e)}`);
    }
  };

  const settings = chosen.filter((i) => i.change.kind === "options");
  if (settings.length)
    await attempt(settings, async () => {
      const values = settings.flatMap((i) => (i.change.kind === "options" ? i.change.values : []));
      const before = await optionsRead(row.instancePath);
      await optionsWrite(row.instancePath, values);
      undo.options = values.map(([k]) => [k, before[k] ?? ""]);
    });
  const rowItems = chosen.filter((i) => i.change.kind === "row");
  if (rowItems.length)
    await attempt(rowItems, async () => {
      const patch = Object.assign({}, ...rowItems.map((i) => (i.change.kind === "row" ? i.change.patch : {}))) as Undo["row"];
      const old = Object.fromEntries(Object.keys(patch).map((k) => [k, row[k as keyof Undo["row"]]]));
      await instanceSave({ ...row, ...patch, updatedAt: new Date().toISOString() });
      undo.row = old;
    });
  for (const item of chosen) {
    const { change } = item;
    if (change.kind === "disable")
      await attempt([item], async () => {
        await setModEnabled(row.instancePath, change.fileName, false);
        undo.disabled.push(change.fileName);
      });
    if (change.kind === "shaders" && shader)
      await attempt([item], async () => {
        await packSetEnabled(row.instancePath, "shader", shader, false);
        undo.shader = shader;
      });
  }
  // Uno a uno: comparten dependencias y no deben pisarse.
  const installs = chosen.filter((i) => i.change.kind === "install");
  for (const [n, item] of installs.entries()) {
    const slug = item.change.kind === "install" ? item.change.slug : "";
    const name = STARTER_MODS.find((m) => m.slug === slug)?.name ?? slug;
    onStep(`Instalando ${name} (${n + 1} de ${installs.length})…`);
    await attempt([item], async () => {
      const versions = await modrinthVersions(slug, row.loaderType, row.minecraftVersion);
      const best = versions.find((v) => v.versionType === "release") ?? versions[0];
      if (!best) throw new Error(`no hay versión para ${row.minecraftVersion}`);
      const report = await modrinthInstall({ instancePath: row.instancePath, kind: "mod", versionId: best.id, loader: row.loaderType, gameVersion: row.minecraftVersion });
      // Lo que ya estaba y se actualizó no se quita al deshacer.
      undo.installed.push(...report.installed.filter((f) => !f.replaced).map((f) => f.fileName));
    });
  }
  return { undo, failed };
}

/** Devuelve lo que no se pudo dejar como estaba. */
export async function revertPlan(id: string, undo: Undo): Promise<string[]> {
  const row = await instanceGet(id);
  if (!row) throw new Error("Esta instancia ya no existe.");
  const failed: string[] = [];
  const attempt = async (what: string, work: () => Promise<unknown>) => {
    try {
      await work();
    } catch (e) {
      failed.push(`${what}: ${message(e)}`);
    }
  };
  if (undo.options.length) await attempt("Ajustes del juego", () => optionsWrite(row.instancePath, undo.options));
  if (Object.keys(undo.row).length) await attempt("Memoria y Java", () => instanceSave({ ...row, ...undo.row, updatedAt: new Date().toISOString() }));
  for (const f of undo.disabled) await attempt(f, () => setModEnabled(row.instancePath, f, true));
  if (undo.shader) await attempt("Shaders", () => packSetEnabled(row.instancePath, "shader", undo.shader!, true));
  if (undo.installed.length)
    await attempt("Mods instalados", async () => {
      const mods = await listMods(row.instancePath);
      for (const m of mods.filter((m) => undo.installed.includes(m.fileName))) await deleteMod(m.relPath);
    });
  return failed;
}
