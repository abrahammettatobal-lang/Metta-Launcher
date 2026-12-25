import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { saveQueue, type SaveState } from "./useAutosave";

describe("guardado automático", () => {
  beforeEach(() => void vi.useFakeTimers());
  afterEach(() => void vi.useRealTimers());

  it("espera al último cambio y guarda una sola vez", async () => {
    const saved: number[] = [];
    const q = saveQueue<number>(async (n) => void saved.push(n), () => {}, 500);
    q.touch(1);
    q.touch(2);
    await vi.advanceTimersByTimeAsync(499);
    expect(saved).toEqual([]);
    await vi.advanceTimersByTimeAsync(1);
    expect(saved).toEqual([2]);
  });

  it("no empieza un guardado mientras otro sigue en marcha", async () => {
    const log: string[] = [];
    let state: SaveState = "saved";
    const save = async (n: number) => {
      log.push(`empieza ${n}`);
      await new Promise((r) => setTimeout(r, 1000));
      log.push(`acaba ${n}`);
    };
    const q = saveQueue(save, (s) => (state = s), 100);
    q.touch(1);
    await vi.advanceTimersByTimeAsync(150);
    q.touch(2);
    await vi.advanceTimersByTimeAsync(1000);
    expect(state).toBe("dirty");
    await vi.advanceTimersByTimeAsync(1000);
    expect(log).toEqual(["empieza 1", "acaba 1", "empieza 2", "acaba 2"]);
    expect(state).toBe("saved");
  });

  it("avisa si falla y sigue funcionando después", async () => {
    const states: SaveState[] = [];
    let fail = true;
    const q = saveQueue<number>(async () => { if (fail) throw new Error("disco lleno"); }, (s) => states.push(s), 10);
    q.touch(1);
    await q.settle();
    fail = false;
    q.touch(2);
    await q.settle();
    expect(states).toEqual(["dirty", "bad", "dirty", "saved"]);
  });
});
