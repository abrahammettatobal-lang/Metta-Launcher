import { describe, expect, it } from "vitest";
import { COMMANDS, parseLine, suggest } from "./commands";

describe("ayuda de la consola", () => {
  it("propone órdenes y jugadores", () => {
    expect(suggest("/ga", []).map((s) => s.value)).toEqual(["gamemode ", "gamerule "]);
    expect(suggest("", [])).toEqual([]);
    expect(suggest("list", [])).toEqual([]);
    expect(suggest("tp a", ["Ana", "Luis"])).toEqual([{ value: "tp Ana ", hint: "tp <jugador> <destino>" }]);
    expect(suggest("weather r", []).map((s) => s.value)).toEqual(["weather rain "]);
    expect(suggest("inventada x", ["Ana"])).toEqual([]);
  });
  it("no repite órdenes", () => {
    expect(new Set(COMMANDS.map((c) => c.name)).size).toBe(COMMANDS.length);
    for (const c of COMMANDS) expect(c.usage.startsWith(c.name)).toBe(true);
  });
});

describe("líneas de la consola", () => {
  const at = new Date(2026, 0, 1, 9, 5, 3).getTime();
  it.each([
    ["[12:00:01] [Server thread/INFO]: Ana joined the game", "12:00:01", "join", "Ana joined the game"],
    ["[12:00:01 INFO]: <Ana> hola: qué tal", "12:00:01", "chat", "<Ana> hola: qué tal"],
    ["[12:00:01] [Server thread/INFO] [minecraft/MinecraftServer]: [Not Secure] <Ana> hey", "12:00:01", "chat", "[Not Secure] <Ana> hey"],
    ["[12:00:01] [main/WARN]: cuidado", "12:00:01", "warn", "cuidado"],
    ["[12:00:01 ERROR]: mal", "12:00:01", "error", "mal"],
    ["\tat net.minecraft.Foo(Foo.java:1)", "09:05:03", "error", "\tat net.minecraft.Foo(Foo.java:1)"],
    ["[Metta] Se enciende otra vez.", "09:05:03", "metta", "Se enciende otra vez."],
    ["Starting net.minecraft.server.Main", "09:05:03", "info", "Starting net.minecraft.server.Main"],
  ])("%s", (raw, time, tone, text) => {
    expect(parseLine(raw, at)).toEqual({ time, tone, text });
  });
});
