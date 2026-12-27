import { describe, expect, it } from "vitest";
import { BIOMES, biomeOf } from "./landscape";
import { isLight, phaseAt, phaseFor } from "./sky.pure";

describe("cielo", () => {
  it("cambia con la hora", () => {
    expect([5, 6, 8, 17, 18, 20].map(phaseAt)).toEqual(["night", "dawn", "day", "day", "dusk", "night"]);
  });
  it("fijarlo gana al reloj", () => {
    expect(phaseFor("day", 23)).toBe("day");
    expect(phaseFor("night", 12)).toBe("night");
    expect(phaseFor("auto", 12)).toBe("day");
  });
  it("de día y al amanecer la interfaz es clara", () => {
    expect((["dawn", "day", "dusk", "night"] as const).map(isLight)).toEqual([true, true, false, false]);
  });
});

describe("paisaje", () => {
  it("es siempre el mismo para la misma instancia", () => {
    expect(biomeOf("abc")).toBe(biomeOf("abc"));
  });
  it("reparte todos los climas", () => {
    const seen = new Set(Array.from({ length: 80 }, (_, i) => biomeOf(`instancia-${i}`)));
    expect(seen.size).toBe(BIOMES.length);
  });
});
