import { describe, expect, it } from "vitest";
import { findTexts, insertCode, pieces, prepareTexts, slotsOf, textGroup } from "./texts";

const texts = prepareTexts([
  { key: "block.minecraft.stone_bricks", original: "Ladrillos de piedra", own: null },
  { key: "block.minecraft.stone", original: "Piedra", own: null },
  { key: "menu.quit", original: "Salir del juego", own: "Adiós" },
]);

describe("textos del juego", () => {
  it("los agrupa por la clave", () => {
    expect(["menu.quit", "death.attack.fall", "soundCategory.music", "loquesea.x"].map(textGroup)).toEqual(["menu", "death", "options", "other"]);
  });
  it("encuentra primero lo que coincide del todo, y también lo cambiado", () => {
    expect(findTexts(texts, "piedra").map((t) => t.original)).toEqual(["Piedra", "Ladrillos de piedra"]);
    expect(findTexts(texts, "ADIOS")).toHaveLength(1);
    expect(findTexts(texts, "menu.quit")).toHaveLength(1);
    expect(findTexts(texts, " ")).toHaveLength(3);
  });
  it("saca los huecos que rellena el juego", () => {
    expect(slotsOf("%1$s mató a %2$s con %1$s")).toEqual(["%1$s", "%2$s"]);
    expect(slotsOf("al 100%%s")).toEqual([]);
  });
  it("pinta los códigos como el juego", () => {
    const [a, b, c] = pieces("Hola §c§lrojo§a verde");
    expect([a!.text, a!.color]).toEqual(["Hola ", null]);
    expect([b!.color, b!.bold]).toEqual(["#ff5555", true]);
    expect([c!.color, c!.bold]).toEqual(["#55ff55", false]);
    expect(pieces("fin§")).toHaveLength(1);
  });
  it("mete el color solo en lo elegido", () => {
    expect(insertCode("un gato", 3, 7, "c")).toEqual({ text: "un §cgato§r", cursor: 9 });
    expect(insertCode("abc", 1, 1, "l")).toEqual({ text: "a§lbc", cursor: 3 });
  });
});
