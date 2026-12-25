import { describe, expect, it } from "vitest";
import { checkValue, compareVersions, propsFor, PROP_GROUPS, PROPS, shownValue, storedValue, suggestedMemory } from "./properties";

const keys = (v: string) => propsFor(v).map((p) => p.key);
const prop = (k: string) => PROPS.find((p) => p.key === k)!;

describe("ajustes del servidor", () => {
  it("compara versiones, también la numeración nueva", () => {
    expect(compareVersions("1.9", "1.21.8")).toBeLessThan(0);
    expect(compareVersions("26.4.1", "1.21.11")).toBeGreaterThan(0);
    expect(compareVersions("1.20", "1.20.0")).toBe(0);
    expect(compareVersions("1.21.11-rc1", "1.21.11")).toBe(0);
    expect(compareVersions("25w14a", "1.21")).toBeGreaterThan(0);
  });
  it("solo enseña lo que esa versión entiende", () => {
    expect(keys("1.12.2")).toContain("pvp");
    expect(keys("1.12.2")).not.toContain("simulation-distance");
    expect(keys("26.4.1")).not.toContain("pvp");
    expect(keys("26.4.1")).toContain("simulation-distance");
  });
  it("cada ajuste está completo y sus valores por defecto valen", () => {
    const groups = new Set(PROP_GROUPS.map((g) => g.id));
    expect(new Set(PROPS.map((p) => p.key)).size).toBe(PROPS.length);
    for (const p of PROPS) {
      expect(groups.has(p.group), p.key).toBe(true);
      expect(checkValue(p, p.fallback), p.key).toBeNull();
      if (p.kind === "choice") expect(p.options.map((o) => o.value)).toContain(p.fallback);
      if (p.kind === "toggle") expect(["true", "false"]).toContain(p.fallback);
    }
  });
  it("traduce los números de las versiones antiguas", () => {
    expect(shownValue(prop("difficulty"), { difficulty: "3" })).toBe("hard");
    expect(shownValue(prop("difficulty"), {})).toBe("easy");
    expect(shownValue(prop("max-players"), { "max-players": "2" })).toBe("2");
    expect(storedValue("gamemode", "creative", "1.12.2")).toBe("1");
    expect(storedValue("gamemode", "creative", "1.21")).toBe("creative");
  });
  it("avisa de los números imposibles", () => {
    expect(checkValue(prop("server-port"), "80")).toMatch(/entre/);
    expect(checkValue(prop("server-port"), "2 5")).toMatch(/número/);
    expect(checkValue(prop("max-tick-time"), "-1")).toBeNull();
  });
  it("no propone más memoria de la que hay", () => {
    expect(suggestedMemory("fabric", 16384)).toBe(4096);
    expect(suggestedMemory("fabric", 4096)).toBe(1536);
    expect(suggestedMemory("vanilla", 1024)).toBe(1024);
    expect(suggestedMemory("paper", null)).toBe(3072);
  });
});
