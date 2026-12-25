import { afterEach, describe, expect, it, vi } from "vitest";
import { getJson } from "./net";

describe("peticiones", () => {
  afterEach(() => vi.unstubAllGlobals());
  it("devuelve los datos", async () => {
    vi.stubGlobal("fetch", async () => new Response('{"a":1}'));
    expect(await getJson("x", "Fabric")).toEqual({ a: 1 });
  });
  it("explica los fallos sin tecnicismos", async () => {
    vi.stubGlobal("fetch", async () => {
      throw new TypeError("Load failed");
    });
    await expect(getJson("x", "Fabric")).rejects.toThrow("No se pudo conectar con Fabric");
    vi.stubGlobal("fetch", async () => new Response("", { status: 503 }));
    await expect(getJson("x", "Mojang")).rejects.toThrow("error 503");
  });
});
