import { readFileSync, readdirSync } from "node:fs";
import { createElement, type ReactElement, type ReactNode } from "react";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { LANGUAGES, locale, pickLanguage, testDictionary } from ".";
import { translateProps } from "./children";
import { translator, type Dictionary } from "./translate";

const DICTIONARY: Dictionary = {
  Guardar: "Save",
  Mundos: "Worlds",
  "{0} mods activos": "{0} active mods",
  "Borrar «{0}»": "Delete “{0}”",
  "{0} de {1}": "{0} of {1}",
  "Quedan {0} mods.": "{0} mods left.",
  "Busca una versión": "Search for a version",
  "No se pudo abrir {0}: {1}": "Couldn't open {0}: {1}",
  "Falta el archivo.": "The file is missing.",
  hierro: "iron",
};
const t = translator(DICTIONARY);

describe("translator", () => {
  it("encuentra textos exactos y conserva los espacios de los lados", () => {
    expect(t("Guardar")).toBe("Save");
    expect(t("  Guardar ")).toBe("  Save ");
    expect(t("mundos")).toBe("worlds");
  });
  it("rellena los huecos", () => {
    expect(t("12 mods activos")).toBe("12 active mods");
    expect(t("No se pudo abrir a.zip: Falta el archivo.")).toBe("Couldn't open a.zip: The file is missing.");
  });
  it("no toca los nombres propios", () => {
    expect(t("Borrar «Mundos»")).toBe("Delete “Mundos”");
    expect(t("Casa de Eva")).toBe("Casa de Eva");
    expect(t("Mi granja")).toBe("Mi granja");
    expect(t("Falta la granja de hierro")).toBe("Falta la granja de hierro");
  });
  it("traduce por partes lo que viene unido", () => {
    expect(t("Guardar · 3 mods activos")).toBe("Save · 3 active mods");
    expect(t("mundos 1,9 GB · Guardar")).toBe("worlds 1,9 GB · Save");
  });
});

describe("translateProps", () => {
  beforeEach(() => testDictionary("en", DICTIONARY));
  afterEach(() => testDictionary("es", null));
  const children = (type: unknown, ...list: ReactNode[]) => translateProps(type, { children: list.length === 1 ? list[0] : list }).children;
  const b = createElement("b", null, 3);

  it("traduce etiquetas y atributos, no componentes propios ni código", () => {
    expect(children("p", "Guardar")).toBe("Save");
    expect(translateProps("input", { placeholder: "Busca una versión", value: "Guardar" })).toEqual({ placeholder: "Search for a version", value: "Guardar" });
    expect(children(() => null, "Guardar")).toBe("Guardar");
    expect(children("code", "Guardar")).toBe("Guardar");
    expect(translateProps("p", { translate: "no", children: "Guardar" }).children).toBe("Guardar");
  });
  it("trata como una sola frase el texto con elementos dentro", () => {
    const out = children("p", "Quedan ", b, " mods.") as ReactNode[];
    expect(out.map((c) => (typeof c === "object" && c ? "*" : (c ?? ""))).join("")).toBe("* mods left.");
    expect(out.find((c) => (c as ReactElement | null)?.type === "b")).toBe(b);
  });
  it("deja cada elemento en su sitio para no volver a crearlo", () => {
    const icon = createElement("i");
    expect(children("button", icon, " Guardar")).toEqual([icon, " Save"]);
  });
});

describe("idiomas", () => {
  it("elige el del sistema y, si no está, inglés", () => {
    expect(pickLanguage(["es-MX"])).toBe("es");
    expect(pickLanguage(["ko-KR", "pt-BR"])).toBe("pt");
    expect(pickLanguage(["ko-KR"])).toBe("en");
    expect(pickLanguage(["zh-Hans-CN"])).toBe("zh");
    expect(locale()).toBe("es");
  });
  it("cada archivo tiene los mismos huecos que el texto original", () => {
    const folder = new URL("./locales/", import.meta.url);
    const files = readdirSync(folder);
    expect(files.map((f) => f.replace(".json", "")).sort()).toEqual(LANGUAGES.map((l) => l.id).filter((l) => l !== "es").sort());
    const holes = (s: string) => [...new Set(s.match(/\{\d+\}/g) ?? [])].sort().join();
    for (const f of files) {
      const all = JSON.parse(readFileSync(new URL(f, folder), "utf8")) as Dictionary;
      expect(Object.entries(all).filter(([k, v]) => holes(k) !== holes(v) || !v.trim()).map(([k]) => `${f}: ${k}`)).toEqual([]);
    }
  });
});
