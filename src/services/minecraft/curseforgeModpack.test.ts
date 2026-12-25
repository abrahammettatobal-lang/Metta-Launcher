import { describe, expect, it, vi } from "vitest";
vi.mock("../launchInstance", () => ({}));
import { missingText, tooManyMissing, modpackFileDest, parseModpackMeta, type CurseForgeModpackManifest } from "./curseforgeModpackService";

describe("modpacks de CurseForge", () => {
  it("cada archivo va a su carpeta", () => {
    expect(modpackFileDest({ fileName: "jei.jar", folder: "mods" })).toBe("mods/jei.jar");
    expect(modpackFileDest({ fileName: "viejo.zip", folder: "mods" })).toBe("mods/viejo.jar");
    expect(modpackFileDest({ fileName: "Faithful 32x.zip", folder: "resourcepacks" })).toBe("resourcepacks/Faithful 32x.zip");
    expect(modpackFileDest({ fileName: "../BSL.zip", folder: "shaderpacks" }, false)).toBe("shaderpacks/.._BSL.zip");
  });
  it("unos pocos archivos retirados no tiran el modpack entero", () => {
    expect([tooManyMissing(1, 1), tooManyMissing(2, 200), tooManyMissing(10, 200), tooManyMissing(11, 200), tooManyMissing(4, 20)]).toEqual([true, false, false, true, true]);
    expect(missingText(["A"])).toContain("• A\n\n");
    expect(missingText(Array.from({ length: 15 }, (_, i) => `M${i}`))).toContain("y 3 más");
  });
  it("los mods opcionales llegan desactivados", () => {
    expect(modpackFileDest({ fileName: "minimapa.jar", folder: "mods" }, false)).toBe("mods/minimapa.jar.disabled");
  });
  it("entiende el cargador y la memoria", () => {
    const pack = (id: string, ram?: number) => parseModpackMeta({ manifestType: "minecraftModpack", manifestVersion: 1, name: "P", version: "1", files: [], minecraft: { version: "1.20.1", recommendedRam: ram, modLoaders: [{ id, primary: true }] } } satisfies CurseForgeModpackManifest);
    expect(pack("forge-47.2.0")).toMatchObject({ loaderType: "forge", loaderVersion: "1.20.1-47.2.0", maxRamMb: 4096 });
    expect(pack("neoforge-21.1.1", 6000)).toMatchObject({ loaderType: "neoforge", loaderVersion: "21.1.1", maxRamMb: 6144 });
    expect(pack("fabric-0.16.0")).toMatchObject({ loaderType: "fabric", loaderVersion: "0.16.0" });
  });
});
