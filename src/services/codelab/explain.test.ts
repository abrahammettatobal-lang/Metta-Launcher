import { describe, expect, it } from "vitest";
import { explainClass, explainMethod, explainPlace, explainValue, isDelicate, parseValue, resultKind, shortName, showValue, words } from "./explain";

describe("explicaciones", () => {
  it("separa los nombres del código en palabras", () => {
    expect(words("getJumpPower")).toEqual(["get", "jump", "power"]);
    expect(words("isUnderXPLimit")).toEqual(["is", "under", "xp", "limit"]);
    expect(words("DATA_FUSE_ID")).toEqual(["data", "fuse", "id"]);
    expect(shortName("net.minecraft.world.A$B")).toBe("A › B");
  });

  it("explica métodos por su nombre y calla cuando no lo entiende", () => {
    expect(explainMethod({ name: "getJumpPower", returns: "float" })).toBe("Contesta un dato: salto · fuerza.");
    expect(explainMethod({ name: "isSprinting", returns: "boolean" })).toBe("Contesta sí o no: corriendo.");
    expect(explainMethod({ name: "explode", returns: "void" })).toBe("Explotar.");
    expect(explainMethod({ name: "zorg", returns: "void" })).toMatch(/Sin una explicación/);
    expect(explainMethod({ name: "<init>", returns: "void" })).toMatch(/crear/);
  });

  it("elige la explicación más concreta de cada clase", () => {
    expect(explainClass("net.minecraft.world.entity.monster.Creeper")).toMatch(/monstruo/);
    expect(explainClass("net.minecraft.world.entity.LivingEntity")).toMatch(/Criaturas/);
    expect(isDelicate("net.minecraft.network.Connection")).toBe(true);
    expect(isDelicate("net.minecraft.world.entity.Entity")).toBe(false);
  });

  it("interpreta los valores habituales", () => {
    expect(explainValue({ type: "int", value: 6000 })).toContain("5 min");
    expect(explainValue({ type: "float", value: 0.017453292 })).toMatch(/ángulos/);
    expect(explainValue({ type: "string", value: "textures/a.png" })).toMatch(/imagen/);
    expect(explainValue({ type: "int", value: 7 })).toBeNull();
  });

  it("dice para qué se usa un valor según su línea", () => {
    /** `#` marca el valor. */
    const place = (text: string) => {
      const [a, b] = text.split("#") as [string, string];
      return explainPlace({ label: null, tokens: [{ text: a, constant: null }, { text: "3", constant: 0 }, { text: b, constant: null }] }, 0);
    };
    expect(place("this.explosionRadius = #")).toBe("Se guarda en «explosionRadius» (explosión · radio).");
    expect(place("v2 = #")).toMatch(/v2/);
    expect(place("si randomSource.nextInt(#) → ir a P1")).toMatch(/al azar/);
    expect(place("this.setFuse(#)")).toBe("Se le pasa a «setFuse» (mecha).");
    expect(place("si this.foodLevel < # → ir a P3")).toMatch(/«foodLevel» \(comida · nivel\)/);
    expect(place("devolver this.x() * #")).toMatch(/respuesta/);
    expect(place("super(#)")).toBeNull();
    expect(explainPlace({ label: null, tokens: [] }, 1)).toBeNull();
  });

  it("valida lo que escribe el usuario", () => {
    expect(parseValue("float", "0,5")).toEqual({ value: { type: "float", value: 0.5 } });
    expect(parseValue("int", "1.5")).toHaveProperty("error");
    expect(parseValue("int", "3000000000")).toHaveProperty("error");
    expect(parseValue("int", "200", "byte")).toHaveProperty("error");
    expect(parseValue("long", "9223372036854775807")).toEqual({ value: { type: "long", value: "9223372036854775807" } });
    expect(parseValue("long", "9223372036854775808")).toHaveProperty("error");
    expect(parseValue("float", "1e40")).toHaveProperty("error");
    expect(parseValue("double", "")).toHaveProperty("error");
    expect(parseValue("string", "")).toEqual({ value: { type: "string", value: "" } });
  });

  it("solo deja fijar resultados sencillos", () => {
    expect(resultKind("byte")).toBe("int");
    expect(resultKind("net.minecraft.world.phys.Vec3")).toBeNull();
    expect(showValue(null)).toBe("no hace nada");
    expect(showValue({ type: "float", value: 0.42 })).toBe("0,42");
  });
});
