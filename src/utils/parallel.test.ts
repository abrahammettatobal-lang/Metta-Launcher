import { describe, expect, it } from "vitest";
import { inParallel } from "./parallel";

const wait = (ms: number) => new Promise((r) => setTimeout(r, ms));

describe("tareas en paralelo", () => {
  it("las hace todas sin pasarse del límite", async () => {
    let [now, most] = [0, 0];
    const done: number[] = [];
    await inParallel([1, 2, 3, 4, 5, 6, 7], 3, async (n) => {
      most = Math.max(most, ++now);
      await wait(2);
      now--;
      done.push(n);
    });
    expect([most, done.sort()]).toEqual([3, [1, 2, 3, 4, 5, 6, 7]]);
    await inParallel([], 3, async () => expect.unreachable());
  });
  it("si una falla, espera a las que iban y no empieza más", async () => {
    let [running, started] = [0, 0];
    const all = inParallel([0, 1, 2, 3, 4, 5], 2, async (n) => {
      started++;
      running++;
      try {
        await wait(n === 0 ? 1 : 12);
        if (n === 0) throw new Error("sin red");
      } finally {
        running--;
      }
    });
    await expect(all).rejects.toThrow("sin red");
    expect([running, started]).toEqual([0, 2]);
  });
});
