import { expect, it } from "vitest";
import { importedSummary } from "./bedrockWorlds";

it("resume lo importado en una frase", () => {
  expect(importedSummary([{ kind: "world", name: "a" }])).toBe("1 mundo");
  expect(
    importedSummary([
      { kind: "behavior", name: "a" },
      { kind: "resource", name: "b" },
      { kind: "behavior", name: "c" },
    ]),
  ).toBe("1 paquete de texturas y 2 complementos");
  expect(importedSummary([])).toBe("");
});
