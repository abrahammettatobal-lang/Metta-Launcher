import { describe, expect, it, vi } from "vitest";

const store = new Map<string, string>();
vi.mock("./bridge", () => ({
  settingGet: async (k: string) => store.get(k) ?? null,
  settingSet: async (k: string, v: string) => void store.set(k, v),
}));
vi.stubGlobal("window", { dispatchEvent: () => true });

import { changedKeys, DEFAULTS, loadSettings, parseSetting, saveSettings } from "./settings";

describe("ajustes", () => {
  it("lee cada tipo y no se rompe con valores raros", () => {
    expect([parseSetting("verboseGameLogs", null), parseSetting("verboseGameLogs", "false"), parseSetting("closeOnLaunch", "quizá")]).toEqual([true, false, false]);
    expect([parseSetting("globalMaxRamMb", "8192"), parseSetting("globalMaxRamMb", "mucho"), parseSetting("globalMaxRamMb", "")]).toEqual([8192, 4096, 4096]);
  });
  it("guarda solo lo que cambia", async () => {
    store.clear();
    store.set("curseforgeApiKey", "clave");
    const before = await loadSettings();
    expect(before.curseforgeApiKey).toBe("clave");
    const after = { ...before, closeOnLaunch: true, javaPath: "  " };
    expect(changedKeys(before, after)).toEqual(["closeOnLaunch"]);
    await saveSettings(before, after);
    expect([...store]).toEqual([
      ["curseforgeApiKey", "clave"],
      ["closeOnLaunch", "true"],
    ]);
    expect(changedKeys(DEFAULTS, { ...DEFAULTS })).toEqual([]);
  });
});
