import { describe, expect, it } from "vitest";
import type { NetworkEndpoint, SystemDiagnostic } from "../bridge";
import { clockSkew, findProblems, javaLabel } from "./checks";

const diag: SystemDiagnostic = {
  os: "linux", arch: "x86_64", launcherRoot: "/home/ana/Metta", appDataDir: "/x", tauriVersion: "2", launcherVersion: "0.9.0", javaCandidates: [], writable: true, freeBytes: 200 * 1024 ** 3,
};
const point = (name: string, over: Partial<NetworkEndpoint> = {}): NetworkEndpoint => ({ name, url: "", ok: true, latencyMs: 20, error: null, clockSkew: 0, ...over });
const good = ["Modrinth", "Fabric", "Forge"].map((n) => point(n));
const titles = (over: Partial<SystemDiagnostic>, net: NetworkEndpoint[] | null = good, memoryMb = 16384) => findProblems({ diag: { ...diag, ...over }, net, memoryMb }).map((f) => f.title);

describe("diagnóstico", () => {
  it("no se queja si todo va bien", () => {
    expect(titles({})).toEqual([]);
    expect(titles({ freeBytes: null }, null)).toEqual([]);
  });
  it("avisa del disco, la carpeta y la memoria", () => {
    expect(titles({ freeBytes: 1024 ** 3 })).toEqual(["Quedan 1.0 GB libres en el disco"]);
    expect(titles({ writable: false, launcherRoot: "/mis juegos!/metta" })).toHaveLength(2);
    expect(titles({ launcherRoot: "C:\\Users\\Ana\\OneDrive\\Metta" })).toHaveLength(1);
    expect(titles({}, good, 4096)).toEqual(["Tu equipo tiene poca memoria"]);
  });
  it("distingue un servidor caído de no tener internet", () => {
    const one = titles({}, [point("Forge", { ok: false, error: "Tarda demasiado en responder", clockSkew: null }), ...good.slice(0, 2)]);
    expect(one).toEqual(["Forge: no responde"]);
    expect(titles({}, good.map((g) => ({ ...g, ok: false, clockSkew: null })))).toEqual(["No hay conexión a internet"]);
  });
  it("descubre un reloj mal puesto, pero no por un solo servidor raro", () => {
    expect(titles({}, good.map((g) => ({ ...g, clockSkew: 7300 })))).toEqual(["El reloj del equipo va 2 horas adelantado"]);
    expect(titles({}, good.map((g) => ({ ...g, clockSkew: -400 })))).toEqual(["El reloj del equipo va 7 minutos atrasado"]);
    expect(titles({}, [point("x", { clockSkew: 99999 }), ...good])).toEqual([]);
    expect(clockSkew([])).toBeNull();
  });
  it("primero lo que impide jugar", () => {
    const found = findProblems({ diag: { ...diag, writable: false }, net: good, memoryMb: 2048 });
    expect(found.map((f) => f.level)).toEqual(["bad", "warn"]);
  });
  it("resume la versión de Java", () => {
    expect(javaLabel('openjdk version "21.0.13.1" 2026-11-17 LTS')).toBe("Java 21.0.13.1");
    expect(javaLabel('java version "1.8.0_402"')).toBe("Java 8.0_402");
    expect(javaLabel("17")).toBe("Java 17");
    expect(javaLabel(null)).toBe("Java");
  });
});
