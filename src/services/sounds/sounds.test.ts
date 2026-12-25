import { describe, expect, it } from "vitest";
import { NO_CHANGE, type Sound } from "../api/sounds";
import { findSounds, groupOf, nameSounds, soundName } from "./names";
import { changeText, PRESETS, presetChanges, presetState } from "./presets";

const names = {
  "entity.minecraft.cat": "Gato",
  "block.minecraft.anvil": "Yunque",
  "biome.minecraft.jungle": "Jungla",
  "item.minecraft.music_disc_cat": "Disco (cat)",
};
const sound = (id: string, text: string | null = null): Sound => ({ id, text, variants: 1, loudest: 100 });

describe("nombres de los sonidos", () => {
  it("dice qué es y cuándo suena", () => {
    expect(soundName(names, "entity.cat.ambient")).toBe("Gato: sonido normal");
    expect(soundName(names, "block.anvil.land")).toBe("Yunque: al caer");
    expect(soundName(names, "block.wool.break")).toBe("Lana: al romperse");
    expect(soundName(names, "music.overworld.jungle")).toBe("Jungla");
    expect(soundName(names, "music_disc.cat")).toBe("Disco (cat)");
    expect(soundName(names, "entity.raro_nuevo.do_thing")).toBe("Raro nuevo: do thing");
    expect(soundName(names, "weather.rain")).toBe("Lluvia");
  });
  it("los agrupa", () => {
    expect(["entity.cat.hurt", "weather.rain", "music_disc.13", "enchant.thorns.hit"].map(groupOf)).toEqual(["entity", "ambient", "music", "other"]);
  });
  it("busca por nombre, subtítulo o identificador, sin acentos", () => {
    const all = nameSounds([sound("entity.cat.ambient", "Un gato maúlla"), sound("block.anvil.land")], names);
    expect(findSounds(all, "maulla").map((s) => s.id)).toEqual(["entity.cat.ambient"]);
    expect(findSounds(all, "anvil caer").map((s) => s.id)).toEqual(["block.anvil.land"]);
    expect(findSounds(all, "nada")).toEqual([]);
  });
});

describe("arreglos de un clic", () => {
  const all = ["weather.rain", "weather.rain.above", "entity.cat.ambient"].map((id) => sound(id));
  const rain = PRESETS.find((p) => p.id === "rain")!;
  it("se ponen y se quitan sin tocar lo demás", () => {
    const before = { "weather.rain": { ...NO_CHANGE, pitch: 80 } };
    const { ids, on } = presetState(rain, all, before);
    expect([ids.length, on]).toEqual([2, false]);
    const next = presetChanges(rain, ids, true, before);
    expect(next["weather.rain"]).toEqual({ volume: 30, pitch: 80, from: null, file: null });
    expect(presetState(rain, all, next).on).toBe(true);
    expect(presetChanges(rain, ids, false, next)["weather.rain"]).toEqual(before["weather.rain"]);
  });
  it("no se ofrecen como puestos si la versión no los tiene", () => {
    expect(presetState(PRESETS.find((p) => p.id === "phantom")!, all, {})).toEqual({ ids: [], on: false });
  });
  it("resume el cambio en una frase", () => {
    expect(changeText({ ...NO_CHANGE, volume: 0 }, String)).toBe("En silencio");
    expect(changeText({ volume: 50, pitch: 80, from: "vaca", file: null }, String)).toBe("Suena «vaca» · volumen al 50 % · más grave");
  });
});
