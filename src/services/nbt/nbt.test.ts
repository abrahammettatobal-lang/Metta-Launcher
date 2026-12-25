import { describe, expect, it } from "vitest";
import type { NbtEdit } from "../api/nbt";
import { pathAfter, pushEdit } from "./edits";
import { fileName, groupOf, meaningOf, pathText, sizeText, ticksText } from "./explain";

describe("datos del mundo", () => {
  it("explica cada dato según dónde está", () => {
    expect(meaningOf(["Data", "raining"], "level.dat")?.yesNo).toBe(true);
    expect(meaningOf(["Data", "Player", "Health"], "level.dat")?.title).toBe("Vida");
    expect(meaningOf(["Data", "Player"], "level.dat")?.title).toBe("Tú");
    expect(meaningOf(["XpLevel"], "playerdata/a.dat")?.title).toBe("Nivel de experiencia");
    expect(meaningOf(["Pos", 1], "playerdata/a.dat")?.title).toBe("Altura");
    expect(meaningOf(["Inventory", 0, "id"], "playerdata/a.dat")?.title).toBe("Qué es");
    expect(meaningOf(["constructor"], "level.dat")).toBeNull();
    expect(pathText(["Data", "Player", "Inventory", 2, "raro"], "level.dat")).toBe("Data › Tú › Inventario › n.º 3 › raro");
  });
  it("pone nombre a los archivos", () => {
    const name = (path: string, player: string | null = null) => fileName({ path, player });
    expect([name("level.dat"), name("playerdata/x.dat", "Ana"), name("data/map_3.dat"), name("DIM1/data/raids_end.dat")]).toEqual(["Datos del mundo", "Ana", "Mapa n.º 3", "Invasiones del End"]);
    expect([groupOf("players/data/x.dat"), groupOf("data/minecraft/maps/2.dat"), groupOf("data/idcounts.dat")]).toEqual(["players", "maps", "other"]);
  });
  it("cuenta y mide", () => {
    expect([sizeText("list", 0), sizeText("compound", 1), sizeText("intArray", 4)]).toEqual(["vacía", "1 dato", "4 números"]);
    expect([ticksText("24000"), ticksText("5"), ticksText("1728020")]).toEqual(["20 min", null, "1 d 1 s"]);
  });
  it("junta cambios seguidos en el mismo sitio", () => {
    const set = (value: string, key = "a"): NbtEdit => ({ op: "set", path: [key], value });
    const two = pushEdit(pushEdit([], set("1")), set("2"));
    expect(two).toEqual([set("2")]);
    expect(pushEdit(two, set("3", "b"))).toHaveLength(2);
  });
  it("no se queda mirando algo que ya no está", () => {
    expect(pathAfter(["Data", "x", 0], { op: "remove", path: ["Data", "x"] })).toEqual(["Data"]);
    expect(pathAfter(["Data", "x", 0], { op: "rename", path: ["Data", "x"], name: "y" })).toEqual(["Data", "y", 0]);
    expect(pathAfter(["Data"], { op: "remove", path: ["Data", "x"] })).toEqual(["Data"]);
  });
});
