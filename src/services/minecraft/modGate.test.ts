import { beforeEach, describe, expect, it, vi } from "vitest";

const modsCheck = vi.hoisted(() => vi.fn());
vi.mock("../bridge", () => ({ modsCheck }));
import type { ModProblem } from "../bridge";
import { acceptProblems, blockingProblems, describeProblems, signature } from "./modGate";

const problem = (over: Partial<ModProblem>): ModProblem =>
  ({ severity: "error", kind: "missing", fileName: "a.jar", message: "Falta X.", otherId: "x", ...over }) as ModProblem;
const row = { id: "i", instancePath: "instances/i", loaderType: "fabric" as const, minecraftVersion: "1.21.11" };

describe("revisión de mods antes de jugar", () => {
  beforeEach(() => {
    const store = new Map<string, string>();
    vi.stubGlobal("localStorage", {
      getItem: (k: string) => store.get(k) ?? null,
      setItem: (k: string, v: string) => void store.set(k, v),
    });
    modsCheck.mockReset();
  });

  it("solo detiene por problemas graves y no pregunta dos veces lo mismo", async () => {
    const a = problem({});
    const b = problem({ fileName: "b.jar", kind: "conflict" });
    modsCheck.mockResolvedValue([a, b, problem({ severity: "warning" })]);
    expect(await blockingProblems(row)).toEqual([a, b]);
    acceptProblems("i", [b, a]);
    expect(await blockingProblems(row)).toEqual([]);
    // Un problema nuevo sí vuelve a avisar.
    modsCheck.mockResolvedValue([a, b, problem({ fileName: "c.jar" })]);
    expect(await blockingProblems(row)).toHaveLength(3);
  });

  it("no estorba en vanilla ni si la revisión falla", async () => {
    expect(await blockingProblems({ ...row, loaderType: "vanilla" })).toEqual([]);
    expect(modsCheck).not.toHaveBeenCalled();
    vi.spyOn(console, "warn").mockImplementation(() => {});
    modsCheck.mockRejectedValue(new Error("disco"));
    expect(await blockingProblems(row)).toEqual([]);
  });

  it("resume la lista", () => {
    const many = Array.from({ length: 6 }, (_, i) => problem({ message: `P${i}` }));
    expect(describeProblems(many)).toBe("• P0\n• P1\n• P2\n• P3\n• y 2 más");
    expect(signature([many[0]!])).toBe("missing|a.jar|x");
  });
});
