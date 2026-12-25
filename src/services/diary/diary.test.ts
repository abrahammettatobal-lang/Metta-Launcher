import { describe, expect, it } from "vitest";
import type { DiaryEvent, DiarySession, EventKind } from "../api/diary";
import { asText, dimensionIn, worldAt, find, lasted, placeIn, placesOf, summary, totals } from "./diary";

const ev = (kind: EventKind, text: string, who: string | null = null, mine = false): DiaryEvent => ({ at: "2026-12-24T22:15:30", kind, who, text, mine });
const session: DiarySession = {
  id: "a", start: "2026-12-24T22:00:00", end: "2026-12-24T23:30:00", user: "Ana",
  events: [
    ev("world", "Casa"), ev("world", ""), ev("world", "Casa"), ev("advancement", "Ana ha conseguido el progreso [Edad de Piedra]", "Ana", true),
    ev("death", "Ana cayó desde muy alto", "Ana", true), ev("death", "Ana cayó desde muy alto", "Ana", true), ev("death", "Eco murió", "Eco"),
    ev("chat", "la aldea está en 120 64 -300", "Eco"), ev("message", "Partida guardada"),
  ],
};

describe("diario", () => {
  it("encuentra coordenadas escritas de cualquier forma", () => {
    for (const t of ["120 64 -300", "en x: 120, y: 64, z: -300 hay", "[120, 64, -300]", "120/64/-300", "/execute in minecraft:overworld run tp @s 120.50 64.00 -299.30 90.0 0.0", "XYZ: 120.500 / 64.00000 / -299.300"])
      expect(placeIn(t), t).toBe("120 64 -300");
  });
  it("no confunde otros números con un sitio", () => {
    for (const t of ["1 2 3", "tengo 64 diamantes", "24/12/2026", "a las 12:30:15 60 70", "100 900 200", "v1.21.11 2 3"]) expect(placeIn(t), t).toBeNull();
  });
  it("busca sin tildes y en cualquier orden", () => {
    expect(find([session], "300 ALDEA esta", "all")[0]!.events).toHaveLength(1);
    expect(find([session], "eco", "all")[0]!.events).toHaveLength(2);
    expect(find([session], "", "place")[0]!.events[0]!.who).toBe("Eco");
    expect(find([session], "nada", "all")).toEqual([]);
    expect(find([{ ...session, events: [] }], "", "all")).toEqual([]);
  });
  it("resume solo lo de quien jugaba", () => {
    expect(summary(session)).toBe("1 logro · 2 muertes");
    expect(placesOf(session)).toEqual(["Casa", "Un mundo"]);
    expect(totals([session, { ...session, events: [] }])).toEqual({ sessions: 1, advancements: 1, deaths: 2, worst: { text: "cayó desde muy alto", count: 2 } });
    expect(lasted(session)).toBe(5400);
  });
  it("sabe en qué mundo y dimensión se dijo", () => {
    expect(worldAt(session, session.events[7]!)).toBe("Casa");
    expect(worldAt(session, session.events[0]!)).toBeNull();
    const online = { ...session, events: [...session.events.slice(0, 4), ev("server", "x.net"), session.events[7]!] };
    expect(worldAt(online, session.events[7]!)).toBeNull();
    expect([dimensionIn("/execute in minecraft:the_end run tp"), dimensionIn("portal del Nether en 1"), dimensionIn("casa")]).toEqual(["minecraft:the_end", "minecraft:the_nether", "minecraft:overworld"]);
  });
  it("se guarda como texto", () => {
    const text = asText("Mi mundo", find([session], "", "chat"));
    expect(text).toContain("jueves, 24 de diciembre de 2026 · Casa, Un mundo");
    expect(text).toContain("  22:15  Eco: la aldea está en 120 64 -300");
  });
});
