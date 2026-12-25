import { describe, expect, it } from "vitest";
import { applyPreset, jvmWarnings, JVM_PRESETS, matchPreset } from "./jvmPresets";

const preset = (id: string) => JVM_PRESETS.find((p) => p.id === id)!;

describe("argumentos de Java", () => {
  it("cambiar de preset conserva lo personal", () => {
    const g1 = applyPreset("-Dfml.x=1\n-XX:+UseConcMarkSweepGC", preset("g1"));
    expect(g1).toContain("-Dfml.x=1");
    expect(g1).not.toContain("ConcMarkSweep");
    expect(matchPreset(g1)?.id).toBe("g1");
    expect(applyPreset(applyPreset(g1, preset("zgc")), preset("none"))).toBe("-Dfml.x=1");
  });
  it("reconoce lo personalizado", () => {
    expect(matchPreset("")?.id).toBe("none");
    expect(matchPreset("-Dx=1")?.id).toBe("none");
    expect(matchPreset("-XX:+UseG1GC")).toBeNull();
  });
  it("ningún preset avisa con su Java mínimo", () => {
    for (const p of JVM_PRESETS) expect(jvmWarnings(p.args.join("\n"), p.minJava)).toEqual([]);
  });
  it("avisa de lo que impide arrancar", () => {
    expect(jvmWarnings("-XX:+UseG1GC\n-XX:+UseZGC", 21)).toHaveLength(1);
    expect(jvmWarnings("-Xmx4G", 21)[0]).toContain("memoria");
    expect(jvmWarnings("-XX:+UseZGC\n-XX:+ZGenerational", 17)).toHaveLength(1);
    expect(jvmWarnings("hola", null)[0]).toContain("hola");
  });
});
