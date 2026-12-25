import { describe, expect, it } from "vitest";
import { libraryArtifactRef, nativeArtifactForOs, type LibraryEntry } from "./libraryService";

describe("librerías", () => {
  it("las nativas sin enlaces se sacan del nombre", () => {
    const lib: LibraryEntry = { name: "org.lwjgl.lwjgl:lwjgl-platform:2.9.0", natives: { linux: "natives-linux", windows: "natives-windows-${arch}" } };
    expect(libraryArtifactRef(lib, "linux")).toBeNull();
    const at = "org/lwjgl/lwjgl/lwjgl-platform/2.9.0/lwjgl-platform-2.9.0-natives-linux.jar";
    expect(nativeArtifactForOs(lib, "linux")).toEqual({ relPath: at, url: `https://libraries.minecraft.net/${at}` });
    expect(nativeArtifactForOs(lib, "windows")?.relPath).toContain("natives-windows-64.jar");
    expect(nativeArtifactForOs(lib, "osx")).toBeNull();
  });
  it("con enlaces manda lo que diga la ficha", () => {
    const file = { path: "a.jar", sha1: "1", size: 1, url: "u" };
    const lib: LibraryEntry = { name: "a:b:1", natives: { linux: "natives-linux" }, downloads: { artifact: file, classifiers: { "natives-linux": { ...file, path: "n.jar" } } } };
    expect(libraryArtifactRef(lib, "linux")?.relPath).toBe("a.jar");
    expect(nativeArtifactForOs(lib, "linux")?.relPath).toBe("n.jar");
    expect(nativeArtifactForOs({ ...lib, downloads: { artifact: file } }, "linux")).toBeNull();
  });
});
