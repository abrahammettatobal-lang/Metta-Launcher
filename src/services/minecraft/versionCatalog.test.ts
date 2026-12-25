import { expect, it, vi } from "vitest";

vi.mock("./versionManifestService", () => ({ fetchVersionManifest: vi.fn() }));
import { categorizeVersion, filterCatalog, type VersionCatalog } from "./versionCatalogService";

const entry = (id: string, type: string) => ({ id, type, releaseTime: "", category: categorizeVersion(id, type) });

it("clasifica las versiones", () => {
  expect(categorizeVersion("1.21.11", "release")).toBe("release");
  expect(categorizeVersion("1.21.11-rc3", "snapshot")).toBe("prerelease");
  expect(categorizeVersion("24w14a", "snapshot")).toBe("snapshot");
  expect(categorizeVersion("b1.7.3", "old_beta")).toBe("beta");
  expect(categorizeVersion("rd-132211", "old_alpha")).toBe("alpha");
});

it("al buscar mira en todas las categorías", () => {
  const groups = [
    { id: "release" as const, label: "Estables", versions: [entry("1.7.10", "release"), entry("1.21", "release")] },
    { id: "beta" as const, label: "Beta", versions: [entry("b1.7.3", "old_beta")] },
  ];
  const catalog: VersionCatalog = { latestRelease: "1.21", latestSnapshot: "", groups, all: groups.flatMap((g) => g.versions) };
  const ids = (q: string) => filterCatalog(catalog, q, "release").flatMap((g) => g.versions.map((v) => v.id));
  expect(ids("")).toEqual(["1.7.10", "1.21"]);
  expect(ids(" B1.7 ")).toEqual(["b1.7.3"]);
  expect(ids("1.7")).toEqual(["1.7.10", "b1.7.3"]);
  expect(ids("9.9")).toEqual([]);
});
