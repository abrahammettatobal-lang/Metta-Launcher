import { describe, expect, it } from "vitest";
import { makePlan, suggestedGoal, type Facts, type InstalledMod } from "./plan";
import { readSigns, signsText } from "./signs";

const facts = (over: Partial<Facts> = {}): Facts => ({
  row: { loaderType: "fabric", minecraftVersion: "1.21.11", minRamMb: 1024, maxRamMb: 6144, jvmArgs: "", ...over.row },
  options: { renderDistance: "24", simulationDistance: "12", graphicsMode: "2", renderClouds: '"true"', particles: "0", enableVsync: "true", biomeBlendRadius: "2", entityDistanceScaling: "1.0" },
  mods: [],
  memoryMb: 16000,
  cores: 8,
  java: 21,
  signs: null,
  shaders: false,
  ...over,
});
const mod = (id: string, enabled = true): InstalledMod => ({ id, fileName: `${id}.jar`, enabled });
const ids = (f: Facts, goal: Parameters<typeof makePlan>[1] = "balanced") => makePlan(f, goal).improvements.map((i) => i.id);

describe("plan de rendimiento", () => {
  it("solo baja lo que pesa más que lo recomendado", () => {
    const f = facts();
    expect(ids(f)).toEqual(expect.arrayContaining(["option:renderDistance", "option:simulationDistance", "option:graphicsMode", "option:renderClouds", "option:particles"]));
    expect(ids(f)).not.toContain("option:biomeBlendRadius");
    expect(ids(f)).not.toContain("option:enableVsync");
    expect(ids(f, "fast")).toEqual(expect.arrayContaining(["option:enableVsync", "option:biomeBlendRadius"]));
    const light = facts({ options: { renderDistance: "5", particles: "2", renderClouds: '"false"', graphicsMode: "0" } });
    expect(ids(light, "fast").filter((i) => i.startsWith("option"))).toEqual([]);
  });
  it("no toca valores que no conoce", () => {
    const odd = facts({ options: { renderClouds: "raro", renderDistance: "", particles: "x" } });
    expect(ids(odd, "fast").filter((i) => i.startsWith("option"))).toEqual([]);
  });
  it("propone los mods que faltan y no los que hacen lo mismo", () => {
    expect(ids(facts())).toContain("mod:sodium");
    expect(ids(facts({ mods: [mod("sodium"), mod("ferritecore"), mod("lithium", false)] })).filter((i) => i.startsWith("mod:"))).toEqual(["mod:entityculling", "mod:immediatelyfast", "mod:modernfix"]);
    const forge = facts({ row: { loaderType: "forge", minecraftVersion: "1.20.1", minRamMb: 1024, maxRamMb: 6144, jvmArgs: "" }, mods: [mod("rubidium")] });
    expect(ids(forge)).not.toContain("mod:embeddium");
    const vanilla = makePlan(facts({ row: { loaderType: "vanilla", minecraftVersion: "1.21", minRamMb: 1024, maxRamMb: 4096, jvmArgs: "" } }), "fast");
    expect(vanilla.improvements.some((i) => i.id.startsWith("mod:"))).toBe(false);
    expect(vanilla.notes[0]).toContain("Fabric");
  });
  it("con OptiFine no ofrece Sodium, y si están los dos quita OptiFine", () => {
    expect(ids(facts({ mods: [mod("optifine")] }))).not.toContain("mod:sodium");
    const both = makePlan(facts({ mods: [mod("optifine"), mod("sodium")] }), "nice").improvements.find((i) => i.id === "optifine");
    expect(both?.change).toEqual({ kind: "disable", fileName: "optifine.jar" });
    expect(ids(facts({ mods: [mod("optifine", false), mod("sodium")] }))).not.toContain("optifine");
  });
  it("ajusta la memoria al equipo", () => {
    const row = (maxRamMb: number) => ({ loaderType: "fabric" as const, minecraftVersion: "1.21", minRamMb: 2048, maxRamMb, jvmArgs: "" });
    const patch = (f: Facts) => makePlan(f, "nice").improvements.find((i) => i.id === "memory")?.change;
    expect(patch(facts({ row: row(1536) }))).toEqual({ kind: "row", patch: { maxRamMb: 4096, minRamMb: 2048 } });
    expect(patch(facts({ row: row(14000) }))).toEqual({ kind: "row", patch: { maxRamMb: 4096, minRamMb: 2048 } });
    expect(patch(facts({ row: row(6144) }))).toBeUndefined();
    const crashed = facts({ row: row(6144), mods: [mod("a")], signs: { behind: 0, worstMs: 0, outOfMemory: true } });
    expect(patch(crashed)).toEqual({ kind: "row", patch: { maxRamMb: 8192, minRamMb: 2048 } });
    // En un equipo pequeño no hay de dónde sacar más.
    expect(patch({ ...crashed, memoryMb: 8000, row: row(4608) })).toBeUndefined();
  });
  it("respeta los argumentos de Java elegidos a mano", () => {
    const mods = [mod("sodium")];
    const mine = (jvmArgs: string) => facts({ mods, row: { loaderType: "fabric", minecraftVersion: "1.21", minRamMb: 1024, maxRamMb: 6144, jvmArgs } });
    const java = makePlan(mine("-Dmio=1"), "nice").improvements.find((i) => i.id === "java");
    expect(java?.change.kind === "row" && java.change.patch.jvmArgs).toMatch(/UseG1GC[\s\S]*-Dmio=1/);
    expect(ids(mine("-XX:+UseZGC"))).not.toContain("java");
  });
  it("los shaders solo se marcan si se busca lo más fluido", () => {
    const at = (goal: "nice" | "fast") => makePlan(facts({ shaders: true }), goal).improvements.find((i) => i.id === "shaders")?.on;
    expect([at("nice"), at("fast")]).toEqual([false, true]);
  });
  it("elige la meta según el equipo", () => {
    expect([suggestedGoal(4000, 8), suggestedGoal(16000, 4), suggestedGoal(16000, 8), suggestedGoal(32000, 16), suggestedGoal(null, null)]).toEqual(["fast", "fast", "balanced", "nice", "balanced"]);
  });
});

describe("registro de la partida", () => {
  it("cuenta los atrasos y la falta de memoria", () => {
    const log = [
      "[12:00:00] [Server thread/WARN]: Can't keep up! Is the server overloaded? Running 2034ms or 40 ticks behind",
      "[12:00:09] [Server thread/WARN]: Can't keep up! Is the server overloaded? Running 5100ms or 102 ticks behind",
      "[12:00:10] [Render thread/INFO]: hola",
    ].join("\n");
    const s = readSigns(log);
    expect(s).toEqual({ behind: 2, worstMs: 5100, outOfMemory: false });
    expect(signsText(s)).toBe("El mundo se atrasó 2 veces, la peor de 5,1 segundos.");
    expect(signsText({ ...s, behind: 1 })).toBe("El mundo se atrasó una vez, de 5,1 segundos.");
    expect(readSigns("java.lang.OutOfMemoryError: Java heap space").outOfMemory).toBe(true);
    expect(signsText(readSigns(""))).toContain("ninguna");
  });
});
