import { beforeEach, describe, expect, it, vi } from "vitest";

const api = vi.hoisted(() => ({ modrinthVersions: vi.fn(), modrinthInstall: vi.fn() }));
vi.mock("../api/content", () => api);
import { installStarterMods, STARTER_MODS, starterModsFor, suggestName } from "./starterMods";

const target = { instancePath: "/i", loader: "fabric" as const, gameVersion: "1.21.11" };

describe("mods para empezar", () => {
  beforeEach(() => {
    vi.resetAllMocks();
    vi.spyOn(console, "warn").mockImplementation(() => {});
  });

  it("no repite mods y los explica todos", () => {
    expect(new Set(STARTER_MODS.map((m) => m.slug)).size).toBe(STARTER_MODS.length);
    for (const m of STARTER_MODS) expect(m.what.endsWith("."), m.slug).toBe(true);
    expect(starterModsFor("vanilla")).toEqual([]);
    // Sodium y Embeddium no pueden convivir.
    for (const loader of ["fabric", "forge", "neoforge"] as const) {
      const slugs = starterModsFor(loader).map((m) => m.slug);
      expect(slugs.includes("sodium") && slugs.includes("embeddium")).toBe(false);
    }
  });

  it("prefiere versiones estables y sigue si una falla", async () => {
    api.modrinthVersions.mockImplementation((slug: string) =>
      Promise.resolve(slug === "iris" ? [] : [{ id: `${slug}-beta`, versionType: "beta" }, { id: `${slug}-ok`, versionType: "release" }]),
    );
    api.modrinthInstall.mockImplementation((t: { versionId: string }) =>
      t.versionId.startsWith("lithium") ? Promise.reject(new Error("red")) : Promise.resolve({}),
    );
    const steps: string[] = [];
    const r = await installStarterMods(target, ["sodium", "lithium", "iris", "embeddium"], (n, i, t) => steps.push(`${n} ${i}/${t}`));
    expect(r).toEqual({ installed: ["Sodium"], skipped: ["Lithium", "Iris"] });
    expect(steps).toEqual(["Sodium 0/3", "Lithium 1/3", "Iris 2/3"]);
    expect(api.modrinthInstall.mock.calls[0][0]).toMatchObject({ versionId: "sodium-ok", kind: "mod", loader: "fabric" });
  });

  it("propone un nombre libre", () => {
    expect(suggestName("fabric", "1.21.11", [])).toBe("Fabric 1.21.11");
    expect(suggestName("fabric", "1.21.11", ["fabric 1.21.11 ", "Fabric 1.21.11 (2)"])).toBe("Fabric 1.21.11 (3)");
    expect(suggestName("vanilla", "", [])).toBe("Minecraft");
  });
});
