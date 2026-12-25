import { describe, expect, it } from "vitest";
import { hideHome, systemReport } from "../services/diagnostics/report";
import { rank } from "./rank";

const list = ["Jugar a Tecnología", "Almacenamiento", "Mundos", "Tecnología", "Otro mundo"].map((label) => ({ label }));
const labels = (q: string) => rank(list, q).map((x) => x.label);

describe("búsqueda rápida", () => {
  it("pone delante lo que empieza igual y olvida las tildes", () => {
    expect(labels("tecnologia")).toEqual(["Tecnología", "Jugar a Tecnología"]);
    expect(labels("mundo")).toEqual(["Mundos", "Otro mundo"]);
    expect(labels("jug tec")).toEqual(["Jugar a Tecnología"]);
    expect(labels("cena")).toEqual(["Almacenamiento"]);
    expect(labels("zzz")).toEqual([]);
    expect(labels("  ")).toHaveLength(list.length);
  });
});

describe("informe del equipo", () => {
  it("no lleva el nombre de usuario", () => {
    expect(hideHome("/home/ana/.local/x")).toBe("~/.local/x");
    expect(hideHome("/Users/ana/x")).toBe("~/x");
    expect(hideHome("C:\\Users\\Ana López\\x")).toBe("~\\x");
    expect(hideHome("/usr/bin/java")).toBe("/usr/bin/java");
    const text = systemReport(
      {
        os: "linux", arch: "x86_64", launcherRoot: "/home/ana/m", appDataDir: "/home/ana/d", tauriVersion: "2", launcherVersion: "0.9.0", writable: true, freeBytes: 5 * 1024 ** 3,
        javaCandidates: [{ path: "/home/ana/jdk/bin/java", version: "21" }],
      },
      [{ name: "Modrinth", url: "", ok: false, latencyMs: null, error: "Sin respuesta", clockSkew: null }],
      16384,
      3,
    );
    expect(text).not.toContain("ana");
    expect(text).toContain("Memoria: 16.0 GB");
    expect(text).toContain("Espacio libre: 5.0 GB");
    expect(text).toContain("sin acceso a Modrinth (Sin respuesta)");
  });
});
