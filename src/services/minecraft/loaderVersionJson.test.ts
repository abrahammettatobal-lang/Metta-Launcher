import { describe, expect, it } from "vitest";
import { isFolderOfForge } from "./loaderVersionJson";

describe("carpetas de Forge", () => {
  it("reconoce la misma versión con cualquier nombre", () => {
    expect(isFolderOfForge("1.20.1-forge-47.4.0", "1.20.1-47.4.0")).toBe(true);
    expect(isFolderOfForge("1.7.10-Forge10.13.4.1614-1.7.10", "1.7.10-10.13.4.1614-1.7.10")).toBe(true);
    expect(isFolderOfForge("1.8.9-forge1.8.9-11.15.1.2318-1.8.9", "1.8.9-11.15.1.2318-1.8.9")).toBe(true);
  });
  it("no toma otra versión del mismo Minecraft", () => {
    expect(isFolderOfForge("1.20.1-forge-47.2.0", "1.20.1-47.4.0")).toBe(false);
    expect(isFolderOfForge("1.20.1-forge-47.4.0", "1.20.1-47.4")).toBe(false);
    expect(isFolderOfForge("1.20.1", "1.20.1-47.4.0")).toBe(false);
    expect(isFolderOfForge("1.20.1-forge-47.4.0", "1.20.1")).toBe(false);
  });
});
