import { writeFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import type { CodeEdit, CodeFound, TweakValue } from "../api/codelab";
import {
  acceptable,
  baseValue,
  compileTweaks,
  emptyRecipe,
  exportRecipe,
  importRecipe,
  manualEdits,
  setTweak,
  unsupportedReason,
  withManualEdit,
  type Available,
} from "./recipe";
import { TWEAK_GROUPS, TWEAK_PACKS, TWEAKS, tweakById, type Tweak } from "./tweaks";

/** Valores de muestra: los extremos y las opciones, sin el original. */
function samples(t: Tweak): TweakValue[] {
  const c = t.control;
  const all: TweakValue[] =
    c.kind === "toggle" ? [true] : c.kind === "range" || c.kind === "number" ? [c.min, c.max] : c.kind === "choice" ? c.options.map(([v]) => v) : ["Mi juego"];
  return all.filter((v) => v !== baseValue(t));
}

const everything: Available = new Map(
  TWEAKS.map((t) => [t.id, t.targets.map((x): CodeFound => ({ signature: x.signature ?? "s", index: x.find ? 0 : null }))]),
);

describe("catálogo de ajustes", () => {
  it("explica cada ajuste y no repite identificadores", () => {
    expect(tweakById.size).toBe(TWEAKS.length);
    const groups = new Set(TWEAK_GROUPS.map((g) => g.id));
    for (const t of TWEAKS) {
      expect(groups.has(t.group), t.id).toBe(true);
      expect(t.what.length, t.id).toBeGreaterThan(20);
      expect(t.how.length, t.id).toBeGreaterThan(20);
      expect(t.targets.length, t.id).toBeGreaterThan(0);
    }
  });

  it("tiene controles coherentes", () => {
    for (const t of TWEAKS) {
      const c = t.control;
      if (c.kind === "range") {
        expect(c.min, t.id).toBeLessThan(c.max);
        if (c.base !== null) {
          expect(acceptable(t, c.base), t.id).toBe(true);
          const steps = (c.base - c.min) / c.step;
          // El original tiene que ser una posición real de la barra.
          expect(Math.abs(steps - Math.round(steps)), t.id).toBeLessThan(1e-9);
        }
        for (const v of [c.min, c.max]) expect(c.format(v), t.id).not.toContain("NaN");
      }
      if (c.kind === "number") {
        expect(acceptable(t, c.base), t.id).toBe(true);
        expect(acceptable(t, c.min + 0.5), t.id).toBe(false);
      }
      expect(t.targets.some((x) => !x.optional), t.id).toBe(true);
      if (c.kind === "choice") expect(c.options.some(([v]) => v === c.base), t.id).toBe(true);
    }
  });

  it("escribe el mismo tipo de valor que busca", () => {
    for (const t of TWEAKS) {
      for (const v of samples(t)) {
        for (const target of t.targets) {
          const out = target.to(v);
          if (target.find) expect(out?.type, t.id).toBe(target.find.type);
          if (out?.type === "int") expect(Number.isInteger(out.value), `${t.id} ${String(v)}`).toBe(true);
          if (out && typeof out.value === "number") expect(Number.isFinite(out.value), t.id).toBe(true);
        }
      }
    }
  });

  it("con el valor original escribe lo que ya había", () => {
    for (const t of TWEAKS) {
      const base = baseValue(t);
      if (t.control.kind === "toggle" || base === null) continue;
      for (const target of t.targets) {
        if (!target.find) continue;
        const out = target.to(base)!;
        if (typeof out.value === "number") expect(out.value, t.id).toBeCloseTo(target.find.value as number, 5);
        else expect(out.value, t.id).toBe(target.find.value);
      }
    }
  });

  it("los conjuntos usan ajustes y valores válidos", () => {
    for (const p of TWEAK_PACKS) {
      for (const [id, value] of Object.entries(p.tweaks)) {
        const t = tweakById.get(id);
        expect(t, `${p.id}: ${id}`).toBeDefined();
        expect(acceptable(t!, value), `${p.id}: ${id}`).toBe(true);
        expect(value, `${p.id}: ${id}`).not.toBe(baseValue(t!));
      }
    }
  });

  // Vuelca el catálogo para probarlo contra el juego real (`live_catalogue` en Rust).
  it.runIf(process.env.METTA_LAB_DIR)("se vuelca para la prueba con el juego", () => {
    const rows = TWEAKS.flatMap((t) =>
      t.targets.map(({ to, ...target }) => ({ id: t.id, target, values: samples(t).map((v) => to(v)) })),
    );
    writeFileSync(`${process.env.METTA_LAB_DIR}/catalogue.json`, JSON.stringify(rows));
  });
});

describe("recetas", () => {
  const manual: CodeEdit = {
    source: "manual",
    class: "net.minecraft.A",
    method: "m",
    signature: "",
    change: { kind: "constant", index: 1, original: { type: "int", value: 3 }, value: { type: "int", value: 9 } },
  };

  it("volver al original quita el ajuste", () => {
    const jump = tweakById.get("jump")!;
    const on = setTweak({}, jump, 2);
    expect(on).toEqual({ jump: 2 });
    expect(setTweak(on, jump, 1)).toEqual({});
    expect(setTweak(on, jump, 999)).toEqual({});
  });

  it("convierte los ajustes en cambios y avisa de los que faltan", () => {
    const { edits, missing } = compileTweaks({ jump: 2, noHunger: true, raro: 1 }, everything);
    expect(missing).toEqual(["raro"]);
    expect(edits.map((e) => e.change.kind)).toEqual(["constant", "result"]);
    expect(edits[1]!.change).toEqual({ kind: "result", value: null });
    expect(compileTweaks({ jump: 2 }, new Map()).missing).toEqual(["Fuerza del salto"]);
  });

  it("un cambio a mano sustituye al anterior y se deshace con el original", () => {
    const one = withManualEdit(emptyRecipe("1"), manual);
    const two = withManualEdit(one, { ...manual, change: { ...manual.change, value: { type: "int", value: 5 } } as CodeEdit["change"] });
    expect(manualEdits(two)).toHaveLength(1);
    const back = withManualEdit(two, { ...manual, change: { ...manual.change, value: { type: "int", value: 3 } } as CodeEdit["change"] });
    expect(back.edits).toEqual([]);
  });

  it("se comparte y se importa descartando lo que no vale", () => {
    const recipe = { ...withManualEdit(emptyRecipe("1.21"), manual), tweaks: { jump: 2 } };
    const back = importRecipe(exportRecipe(recipe, "Mía"));
    expect(back.name).toBe("Mía");
    expect(back.recipe.tweaks).toEqual({ jump: 2 });
    expect(back.recipe.edits).toEqual([manual]);
    const bad = importRecipe(JSON.stringify({ type: "metta-laboratorio", version: "1", tweaks: { jump: "x", otro: 1 }, manual: [{ class: 1 }, null] }));
    expect(bad.recipe).toMatchObject({ tweaks: {}, edits: [] });
    expect(() => importRecipe("{}")).toThrow(/receta/);
    expect(() => importRecipe("hola")).toThrow(/receta/);
  });

  it("explica por qué no se puede en Forge", () => {
    expect(unsupportedReason({ loaderType: "vanilla" })).toBeNull();
    expect(unsupportedReason({ loaderType: "neoforge" })).toMatch(/Forge/);
  });
});
