import { expect, it, vi } from "vitest";
import type { InstanceRow } from "../bridge";

vi.mock("../api/hosting", () => ({}));
vi.mock("../minecraft/javaManager", () => ({}));
import { installerJava, isPrivateAddress, isVpnAddress, joinable, modsSummary, shareAddress, usesMods } from "./hostActions";

const row = (id: string, loaderType: string, minecraftVersion: string) => ({ id, loaderType, minecraftVersion }) as InstanceRow;

it("propone primero la instancia que mejor encaja", () => {
  const rows = [row("n", "neoforge", "1.21"), row("v", "vanilla", "1.21"), row("f", "fabric", "1.21"), row("x", "vanilla", "1.20")];
  expect(joinable({ version: "1.21", kind: "fabric" }, rows).map((r) => r.id)).toEqual(["f", "v", "n"]);
  expect(joinable({ version: "1.21", kind: "paper" }, rows).map((r) => r.id)).toEqual(["v", "f", "n"]);
  expect(joinable({ version: "1.19", kind: "paper" }, rows)).toEqual([]);
  // En NeoForge y Forge no se puede entrar con otra cosa.
  expect(joinable({ version: "1.21", kind: "neoforge" }, rows).map((r) => r.id)).toEqual(["n"]);
  expect(joinable({ version: "1.21", kind: "forge" }, rows)).toEqual([]);
});

it("cuenta qué mods se copiaron y cuáles no", () => {
  expect(modsSummary({ copied: ["a"], skipped: [], unsure: false })).toEqual({ title: "1 mod copiado", detail: undefined });
  const r = modsSummary({ copied: ["a", "b"], skipped: ["1", "2", "3", "4", "5"], unsure: true });
  expect(r.title).toBe("2 mods copiados");
  expect(r.detail).toContain("1, 2, 3, 4 y 1 más.");
  expect(r.detail).toContain("Modrinth");
});

it("solo prepara Java antes de crear si hay instalador", async () => {
  expect(await installerJava("paper", "1.21", () => {})).toBeNull();
  expect(["vanilla", "paper", "fabric", "forge", "neoforge", "quilt"].map(usesMods)).toEqual([false, false, true, true, true, false]);
});

it("distingue direcciones de casa, de VPN y públicas", () => {
  expect(shareAddress("192.168.1.4", 25565)).toBe("192.168.1.4");
  expect(shareAddress("192.168.1.4", 25570)).toBe("192.168.1.4:25570");
  expect(["10.0.0.1", "172.16.0.1", "172.32.0.1", "8.8.8.8"].map(isPrivateAddress)).toEqual([true, true, false, false]);
  expect(["100.64.0.1", "100.128.0.1", "26.1.2.3"].map(isVpnAddress)).toEqual([true, false, true]);
});
