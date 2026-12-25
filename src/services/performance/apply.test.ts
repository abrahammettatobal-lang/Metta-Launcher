import { beforeEach, describe, expect, it, vi } from "vitest";

const calls: string[] = [];
const row = { id: "a", instancePath: "instances/a", loaderType: "fabric", minecraftVersion: "1.21", minRamMb: 1024, maxRamMb: 2048, jvmArgs: "" };
vi.mock("../bridge", () => ({ instanceGet: async () => ({ ...row }), instanceSave: async (r: typeof row) => void calls.push(`row ${r.maxRamMb}`) }));
vi.mock("../api/library", () => ({ optionsRead: async () => ({ renderDistance: "24" }), optionsWrite: async (_: string, v: [string, string][]) => void calls.push(`options ${v.join()}`) }));
vi.mock("../api/content", () => ({
  modrinthVersions: async (slug: string) => (slug === "lithium" ? [] : [{ id: slug, versionType: "release" }]),
  modrinthInstall: async ({ versionId }: { versionId: string }) => ({ installed: [{ fileName: `${versionId}.jar`, replaced: null }, { fileName: "api-2.jar", replaced: "api-1.jar" }] }),
  packSetEnabled: async (_: string, kind: string, name: string, on: boolean) => void calls.push(`${kind} ${name} ${on}`),
}));
vi.mock("../modsService", () => ({
  listMods: async () => [{ fileName: "sodium.jar", relPath: "mods/sodium.jar" }, { fileName: "mio.jar", relPath: "mods/mio.jar" }],
  deleteMod: async (p: string) => void calls.push(`papelera ${p}`),
  setModEnabled: async (_: string, f: string, on: boolean) => void calls.push(`mod ${f} ${on}`),
}));

import { applyPlan, revertPlan } from "./apply";
import type { Change, Improvement } from "./plan";

const item = (title: string, change: Change): Improvement => ({ id: title, title, why: "", gain: 1, on: true, change });

describe("aplicar y deshacer", () => {
  beforeEach(() => void (calls.length = 0));
  it("guarda cómo estaba todo y lo devuelve", async () => {
    const { undo, failed } = await applyPlan(
      "a",
      [
        item("Distancia", { kind: "options", values: [["renderDistance", "12"]] }),
        item("Memoria", { kind: "row", patch: { maxRamMb: 4096 } }),
        item("Sodium", { kind: "install", slug: "sodium" }),
        item("Lithium", { kind: "install", slug: "lithium" }),
        item("OptiFine", { kind: "disable", fileName: "optifine.jar" }),
        item("Shaders", { kind: "shaders" }),
      ],
      "bsl.zip",
    );
    expect(failed).toEqual(["Lithium: no hay versión para 1.21"]);
    expect(undo).toMatchObject({ options: [["renderDistance", "24"]], row: { maxRamMb: 2048 }, installed: ["sodium.jar"], disabled: ["optifine.jar"], shader: "bsl.zip" });
    expect(undo.titles).not.toContain("Lithium");
    calls.length = 0;
    expect(await revertPlan("a", undo)).toEqual([]);
    expect(calls).toEqual(["options renderDistance,24", "row 2048", "mod optifine.jar true", "shader bsl.zip true", "papelera mods/sodium.jar"]);
  });
});
