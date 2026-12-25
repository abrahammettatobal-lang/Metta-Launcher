import { describe, expect, it } from "vitest";
import { actionLabel, bindings, contextOf, freeKeys, keyLabel, minecraftKey, minecraftMouse, ownerOf, proposeFixes, storedKey, usesNamedKeys } from "./keys";
import { codeOf, fromCode } from "./oldKeys";
import { OPTION_SECTIONS, profileChanges, QUICK_PROFILES, sectionsFor, shownValue, storedValue, type OptionDef } from "./schema";

const def = (key: string) => OPTION_SECTIONS.flatMap((s) => s.options).find((o) => o.key === key) as OptionDef & { kind: "range" };

describe("opciones", () => {
  it("solo enseña lo que tiene el archivo", () => {
    expect(sectionsFor({ fov: "0.0", rara: "1" }).map((s) => s.options.map((o) => o.key))).toEqual([["fov"]]);
    expect(sectionsFor({})).toEqual([]);
  });
  it("el campo de visión se guarda entre -1 y 1", () => {
    expect(shownValue(def("fov"), "0.0")).toBe(70);
    expect(shownValue(def("fov"), "1.0")).toBe(110);
    expect(storedValue(def("fov"), 110)).toBe("1.0");
    expect(storedValue(def("fov"), 90)).toBe("0.5");
  });
  it("conserva el tipo de número y corrige lo que se sale", () => {
    expect(storedValue(def("renderDistance"), 12)).toBe("12");
    expect(storedValue(def("gamma"), 1)).toBe("1.0");
    expect(storedValue(def("gamma"), 0.35)).toBe("0.35");
    expect(shownValue(def("renderDistance"), "99")).toBe(32);
    expect(shownValue(def("renderDistance"), "raro")).toBe(2);
  });
  it("ida y vuelta de todos los intervalos", () => {
    for (const o of OPTION_SECTIONS.flatMap((s) => s.options)) {
      if (o.kind !== "range") continue;
      for (const v of [o.min, o.max]) expect(shownValue(o, storedValue(o, v))).toBeCloseTo(v, 3);
    }
  });
  it("los perfiles usan claves y valores que existen", () => {
    for (const p of QUICK_PROFILES)
      for (const [k, v] of Object.entries(p.values)) {
        const o = def(k) as OptionDef;
        expect(o, k).toBeDefined();
        if (o.kind === "choice") expect(o.choices.map((c) => c[0])).toContain(v);
      }
    expect(profileChanges(QUICK_PROFILES[0]!, { renderDistance: "6", ao: "true" })).toEqual([["ao", "false"]]);
  });
});

describe("teclas", () => {
  it("dice de qué mod es cada una", () => {
    const mods = { jei: "Just Enough Items", xaerominimap: "Xaero's Minimap", create: "Create" };
    expect(ownerOf("key.jump", mods)).toBe("Minecraft");
    expect(ownerOf("key.debug.crash", mods)).toBe("Minecraft");
    expect(ownerOf("key.jei.showRecipe", mods)).toBe("Just Enough Items");
    expect(ownerOf("create.keyinfo.toolbelt", mods)).toBe("Create");
    expect(ownerOf("gui.xaero_minimap_settings", mods)).toBe("Otros mods");
    expect(ownerOf("Build Current Structure", mods)).toBe("Otros mods");
  });
  it("no confunde las de F3 ni las del recetario con las de jugar", () => {
    expect(["key.debug.reloadChunk", "key.jei.showUses", "key.use", "quark.keybind.sort_player"].map(contextOf)).toEqual(["debug", "menu", "game", "menu"]);
    const list = bindings({ "key_key.left": "key.keyboard.a", "key_key.debug.reloadChunk": "key.keyboard.a", "key_key.jei.bookmark": "key.keyboard.a" });
    expect(list.every((b) => !b.conflicts.length)).toBe(true);
  });
  it("reparte teclas libres sin mover las del juego", () => {
    const options = { "key_key.drop": "key.keyboard.q", "key_key.zz.map": "key.keyboard.q", "key_key.zz.other": "key.keyboard.q", "key_key.zz.r": "key.keyboard.r" };
    const list = bindings(options, { names: { "key.zz.map": "Abrir mapa" }, mods: { zz: "Zeta" } });
    expect(freeKeys(list)[0]).toBe("key.keyboard.g");
    const fixes = proposeFixes(list, false);
    expect(fixes.map((f) => [f.action, f.owner, f.from, f.named])).toEqual([
      ["Abrir mapa", "Zeta", "Q", "key.keyboard.g"],
      ["Zz other", "Zeta", "Q", "key.keyboard.v"],
    ]);
    const after = bindings({ ...options, ...Object.fromEntries(fixes.map((f) => [f.key, f.named])) });
    expect(after.some((b) => b.conflicts.length)).toBe(false);
  });
  it("con todo ocupado, Forge todavía tiene Alt", () => {
    const names = [..."rgvbzxchnjkmuyiop", "f6", "f7", "f8", "f9", "f10", "left.bracket", "right.bracket", "apostrophe", "semicolon", "comma", "period", "minus", "equal", "home", "end", "page.up", "page.down"];
    const options = Object.fromEntries([...names, "r"].map((k, i) => [`key_m.${i}`, `key.keyboard.${k}`]));
    expect(proposeFixes(bindings(options), false)).toEqual([]);
    expect(proposeFixes(bindings(options), true).map((f) => f.named)).toEqual(["key.keyboard.r:ALT"]);
  });
  it("entiende los números de las versiones antiguas", () => {
    const old = { "key_key.attack": "-100", "key_key.forward": "17", "key_key.back": "0", "key_key.raro": "999" };
    expect(bindings(old).map((b) => b.keyLabel).sort()).toEqual(["Clic izquierdo", "Código 999", "Sin asignar", "W"]);
    expect([storedKey("key.keyboard.w", old), storedKey("key.mouse.middle", old), storedKey("key.keyboard.unknown", old)]).toEqual(["17", "-98", "0"]);
    for (const n of ["key.keyboard.f11", "key.keyboard.left.shift", "key.mouse.4", "key.keyboard.keypad.7"]) expect(fromCode(codeOf(n)!)).toBe(n);
    expect(storedKey("key.keyboard.f24", old)).toBeNull();
  });
  it("nombres", () => {
    expect(keyLabel("key.keyboard.w")).toBe("W");
    expect(keyLabel("key.keyboard.left.shift")).toBe("Mayús izq.");
    expect(keyLabel("key.keyboard.keypad.5")).toBe("Num 5");
    expect(keyLabel("key.mouse.4")).toBe("Botón 4");
    expect(keyLabel("key.keyboard.k:CONTROL")).toBe("Ctrl + K");
    expect(keyLabel("key.keyboard.k:NONE")).toBe("K");
    expect(actionLabel("key.hotbar.3")).toBe("Casilla 3");
    expect(actionLabel("key.xaero_open_map")).toBe("Xaero open map");
  });
  it("conflictos, sin contar lo que no tiene tecla", () => {
    const list = bindings({
      "key_key.jump": "key.keyboard.space",
      "key_key.map.open": "key.keyboard.space:NONE",
      "key_key.a": "key.keyboard.unknown",
      "key_key.b": "key.keyboard.unknown",
      fov: "0",
    });
    expect(list).toHaveLength(4);
    expect(list.find((b) => b.key === "key_key.jump")!.conflicts).toEqual(["Map open"]);
    expect(list.find((b) => b.key === "key_key.a")!.conflicts).toEqual([]);
  });
  it("lee el teclado y el ratón", () => {
    expect(["KeyR", "Digit4", "Numpad7", "F11", "ShiftLeft", "Quote"].map(minecraftKey)).toEqual(
      ["r", "4", "keypad.7", "f11", "left.shift", "apostrophe"].map((k) => "key.keyboard." + k),
    );
    expect(minecraftKey("MediaPlayPause")).toBeNull();
    expect([0, 1, 2, 3].map(minecraftMouse)).toEqual(["key.mouse.left", "key.mouse.middle", "key.mouse.right", "key.mouse.4"]);
  });
  it("distingue el formato antiguo", () => {
    expect(usesNamedKeys({ "key_key.jump": "57" })).toBe(false);
    expect(usesNamedKeys({ "key_key.jump": "key.keyboard.space" })).toBe(true);
  });
});
