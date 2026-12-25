import { describe, expect, it } from "vitest";
import { memoryAdvice, memoryLimits, suggestedMemory } from "./memory";

describe("memoria", () => {
  it("deja sitio al sistema sin esconder lo elegido", () => {
    expect(memoryLimits(16384, 4096)).toEqual({ min: 1024, max: 14848 });
    expect(memoryLimits(4096, 8192).max).toBe(8192);
    expect(memoryLimits(null, 4096).max).toBe(16384);
    expect(memoryLimits(2048, 512)).toEqual({ min: 512, max: 2048 });
  });
  it("sugiere como mucho la mitad del equipo", () => {
    expect(suggestedMemory(16384, true)).toBe(6144);
    expect(suggestedMemory(8000, true)).toBe(3584);
    expect(suggestedMemory(1500, false)).toBe(1024);
    expect(suggestedMemory(null, false)).toBe(4096);
  });
  it("avisa solo cuando hay un problema", () => {
    expect(memoryAdvice(4096, 16384, false)).toBeNull();
    expect(memoryAdvice(20000, 16384, false)?.tone).toBe("bad");
    expect(memoryAdvice(14000, 16384, false)?.text).toMatch(/sistema/);
    expect(memoryAdvice(3072, 16384, true)?.text).toMatch(/mods/);
    expect(memoryAdvice(1024, null, false)?.text).toMatch(/2 GB/);
  });
});
