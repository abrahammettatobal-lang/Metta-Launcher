import { describe, expect, it } from "vitest";
import { canInstallOver } from "./updateService";

describe("actualizaciones", () => {
  it("un .deb no se puede actualizar con un AppImage", () => {
    const only = { platforms: { "linux-x86_64": {}, "windows-x86_64": {} } };
    expect(canInstallOver("deb", only)).toBe(false);
    expect(canInstallOver("rpm", only)).toBe(false);
    expect(canInstallOver("appimage", only)).toBe(true);
    expect(canInstallOver("nsis", only)).toBe(true);
    expect(canInstallOver(null, only)).toBe(true);
    expect(canInstallOver("deb", { platforms: { "linux-x86_64": {}, "linux-x86_64-deb": {} } })).toBe(true);
    expect(canInstallOver("deb", {})).toBe(false);
  });
});
