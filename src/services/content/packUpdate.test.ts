import { describe, expect, it, vi } from "vitest";
import type { ProjectVersion } from "../api/content";
import type { PackPlan } from "../api/packUpdate";

const calls: string[] = [];
vi.mock("../bridge", () => ({
  instanceGet: async () => ({ id: "a", name: "Mío", instancePath: "instances/a", minecraftVersion: "1.20.1", maxRamMb: 6144 }),
  instanceBackup: async (_: string, name: string) => void calls.push(`copia ${name}`),
  instanceSave: async (r: { minecraftVersion: string; maxRamMb: number; loaderVersion: string }) => void calls.push(`guardar ${r.minecraftVersion} ${r.loaderVersion} ${r.maxRamMb}`),
}));
vi.mock("../api/content", () => ({ mrpackDownload: vi.fn(), subscribePackProgress: async () => () => calls.push("fin") }));
vi.mock("../api/packUpdate", () => ({
  packUpdate: async (_: string, file: string) => {
    if (file === "roto") throw new Error("sin red");
    calls.push("actualizar");
    return { minecraftVersion: "1.21.1", loaderType: "fabric", loaderVersion: "0.16" };
  },
}));
import { changePackVersion, compareGame, newerVersion, planGroups, planWarnings } from "./packUpdate";

const version = (id: string, date: string, versionType: ProjectVersion["versionType"] = "release", gameVersions = ["1.21.1"]) => ({ id, datePublished: date, versionType, gameVersions }) as ProjectVersion;
const plan = (minecraftVersion: string, loaderType = "fabric"): PackPlan => ({
  pack: { minecraftVersion, loaderType } as PackPlan["pack"],
  downloadBytes: 0,
  steps: [
    { path: "mods/a.jar", action: "add", disabled: false },
    { path: "mods/b.jar", action: "add", disabled: false },
    { path: "config/x", action: "keep", disabled: false },
  ],
});

describe("actualizar modpacks", () => {
  it("ofrece la estable más nueva", () => {
    const all = [version("1", "2025-01"), version("3", "2025-03"), version("2", "2025-02"), version("4b", "2025-04", "beta")];
    expect(newerVersion(all, "1")?.id).toBe("3");
    expect(newerVersion(all, "3")).toBeNull();
    expect(newerVersion(all, "4b")).toBeNull();
    expect(newerVersion([...all, version("5b", "2025-05", "beta")], "4b")?.id).toBe("5b");
    expect(newerVersion(all, null)?.id).toBe("3");
    expect(newerVersion([], "1")).toBeNull();
  });
  it("no salta de Minecraft si hay una para el mismo", () => {
    const at = (id: string, date: string, game: string) => version(id, date, "release", [game]);
    const all = [at("a", "2025-01", "1.21.1"), at("b", "2025-02", "1.21.1"), at("c", "2025-03", "1.21.11"), at("d", "2025-04", "1.20.1")];
    expect(newerVersion(all, "a")?.id).toBe("b");
    expect(newerVersion(all, "b")?.id).toBe("c");
    expect(newerVersion(all, "c")).toBeNull();
  });
  it("compara versiones del juego", () => {
    expect([compareGame("1.21.10", "1.21.9"), compareGame("1.20", "1.20.0"), compareGame("1.19.4", "1.20"), compareGame("26.1", "1.21.11")]).toEqual([1, 0, -1, 1]);
  });
  it("resume el cambio y avisa de los mundos", () => {
    expect(planGroups(plan("1.21")).map((g) => g.text)).toEqual(["2 archivos nuevos", "1 ajuste tuyo que se respeta"]);
    const row = { minecraftVersion: "1.20.1", loaderType: "fabric" as const };
    expect(planWarnings(row, plan("1.21"))[0]).toContain("se convierten");
    expect(planWarnings(row, plan("1.19", "forge"))).toHaveLength(2);
    expect(planWarnings(row, plan("1.20.1"))).toEqual([]);
  });
  it("copia, actualiza y cambia la versión de la instancia", async () => {
    await changePackVersion("a", "bien", true, () => {});
    expect(calls).toEqual(["copia Mío antes de actualizar", "actualizar", "guardar 1.21.1 0.16 6144", "fin"]);
    calls.length = 0;
    await expect(changePackVersion("a", "roto", false, () => {})).rejects.toThrow("sin red");
    expect(calls).toEqual(["fin"]);
  });
});
