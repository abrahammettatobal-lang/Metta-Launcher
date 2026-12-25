import { expect, it } from "vitest";
import { parseResolution } from "./launchArgs";

it("lee resoluciones escritas de varias formas", () => {
  expect(parseResolution("1920x1080")).toEqual({ width: 1920, height: 1080 });
  expect(parseResolution(" 1280 × 720 ")).toEqual({ width: 1280, height: 720 });
  for (const bad of ["", null, undefined, "x", "1920x", "abcxdef", "1x1", "1920x1080x2", "pantalla"]) {
    expect(parseResolution(bad)).toBeNull();
  }
});
