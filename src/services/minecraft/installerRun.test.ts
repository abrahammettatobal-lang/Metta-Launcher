import { expect, it, vi } from "vitest";

const disk = vi.hoisted(() => new Set<string>());
vi.mock("../bridge", () => ({
  pathExists: async (p: string) => disk.has(p),
  writeTextFile: async (p: string) => void disk.add(p),
  removeFileCmd: async (p: string) => void disk.delete(p),
}));
import { installWasInterrupted, runInstaller } from "./installerRun";

it("recuerda una instalación cortada hasta que otra termina bien", async () => {
  await expect(runInstaller("w", () => Promise.reject(new Error("apagón")))).rejects.toThrow("apagón");
  expect(await installWasInterrupted("w")).toBe(true);
  expect(await runInstaller("w", async () => 7)).toBe(7);
  expect(await installWasInterrupted("w")).toBe(false);
});
