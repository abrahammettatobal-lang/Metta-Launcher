import { describe, expect, it } from "vitest";
import type { ConfigFile, Setting } from "../api/configs";
import { explainSetting, sectionTitle } from "./explain";
import { bySection, factoryValue, groupFiles, limits, numberProblem, words } from "./groups";

const file = (path: string, world: string | null = null): ConfigFile => ({ path, world, changed: false });
const setting = (over: Partial<Setting>): Setting => ({ section: [], key: "x", kind: "int", value: "1", list: [], comment: "", default: null, min: null, max: null, options: [], secret: false, ...over });

describe("ajustes de los mods", () => {
  it("junta los archivos de cada mod", () => {
    const g = groupFiles([
      file("config/create-client.toml"),
      file("config/create-common.toml"),
      file("saves/Casa/serverconfig/create-server.toml", "Casa"),
      file("config/jei/jei-client.ini"),
      file("config/jei/world/colors.ini"),
      file("config/sodium-options.json"),
      file("config/sodium-mixins.properties"),
      file("config/iris.properties"),
      file("config/client.json5"),
    ]);
    expect(g.map((x) => [x.name, x.files.map((f) => f.label)])).toEqual([
      ["Client", ["General"]],
      ["Create", ["En tu juego", "General", "Mundo Casa"]],
      ["Iris", ["General"]],
      ["JEI", ["En tu juego", "World › Colors"]],
      ["Sodium", ["Options", "Mixins"]],
    ]);
  });
  it("distingue archivos que se llamarían igual", () => {
    const [g] = groupFiles([file("config/mod.toml"), file("config/mod.json")]);
    expect(new Set(g!.files.map((f) => f.label)).size).toBe(2);
  });
  it("hace legibles las claves", () => {
    expect(["fanParticleDensity", "showFPSCounter", "use_fog_occlusion", "Enable Attributes GUI", "MAX_SIZE", "inWorldHUD"].map(words)).toEqual([
      "Fan particle density", "Show FPS counter", "Use fog occlusion", "Enable attributes GUI", "Max size", "In world HUD",
    ]);
  });
  it("explica en español lo que conoce y si no usa lo que dice el mod", () => {
    expect(explainSetting("sodium", setting({ key: "use_fog_occlusion" })).title).toBe("No dibujar lo que tapa la niebla");
    expect(explainSetting("otro", setting({ key: "maxRange", comment: "Description: Max range." }))).toEqual({ title: "Max range", help: "Max range." });
    expect(explainSetting("jei", setting({ key: "zz", comment: "Name: Toast Reflow\nDescription: Leaves room." }))).toEqual({ title: "Toast reflow", help: "Leaves room." });
    expect(sectionTitle("Quality › Extra")).toBe("Calidad › Extra");
  });
  it("agrupa por sección sin perder la posición", () => {
    const s = bySection([setting({ section: ["a"] }), setting({ section: ["b", "2"] }), setting({ section: ["a"] })]);
    expect(s.map((x) => [x.title, x.items.map((i) => i.index)])).toEqual([["A", [0, 2]], ["B › n.º 2", [1]]]);
  });
  it("solo ofrece volver al valor de fábrica si es distinto", () => {
    expect(factoryValue(setting({ default: "1" }))).toBeNull();
    expect(factoryValue(setting({ default: "5" }))).toBe("5");
    expect(factoryValue(setting({ kind: "float", value: "1.0", default: "1" }))).toBeNull();
    expect(factoryValue(setting({ kind: "bool", value: "true", default: "varies" }))).toBeNull();
  });
  it("comprueba los números", () => {
    const s = setting({ min: 0, max: 64 });
    expect(limits(s).slider).toBe(true);
    expect(limits(setting({ min: -2147483648, max: 2147483647 }))).toEqual({ min: null, max: null, slider: false });
    expect([numberProblem(s, "64"), numberProblem(s, "65"), numberProblem(s, "-1"), numberProblem(s, "1.5"), numberProblem(s, "")]).toEqual([
      null, "El máximo es 64.", "El mínimo es 0.", "Tiene que ser un número entero.", "Escribe un número.",
    ]);
    expect(numberProblem(setting({ kind: "float" }), "0,5")).toBeNull();
  });
});
