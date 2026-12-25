import { describe, expect, it } from "vitest";
import { progressAssets, progressLibraries, progressPreparing, resetLaunchProgress, subscribeLaunchProgress } from "./launchProgress";

describe("progreso al abrir", () => {
  it("la barra no retrocede dentro de un lanzamiento", () => {
    const seen: (number | null)[] = [];
    resetLaunchProgress();
    const off = subscribeLaunchProgress((p) => void seen.push(p.percent));
    progressPreparing();
    progressLibraries("a", 1, 1);
    progressAssets(10, 10);
    progressLibraries("las del cargador", 0, 4);
    resetLaunchProgress();
    progressPreparing();
    off();
    expect(seen).toEqual([null, 2, 30, 85, 85, null, 2]);
  });
});
