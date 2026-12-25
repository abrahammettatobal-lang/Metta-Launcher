import { expect, it, vi } from "vitest";

vi.mock("../api/hosting", () => ({}));
import { mergeLines } from "./hostStore";

const lines = (...seqs: number[]) => seqs.map((seq) => ({ seq, at: 0, text: String(seq) }));
const seqs = (l: { seq: number }[]) => l.map((x) => x.seq);

it("une la consola sin repetir ni desordenar", () => {
  expect(seqs(mergeLines(lines(1, 2), lines(3, 4)))).toEqual([1, 2, 3, 4]);
  expect(seqs(mergeLines(lines(3, 4), lines(1, 2, 3, 4)))).toEqual([1, 2, 3, 4]);
  expect(seqs(mergeLines([], lines(1)))).toEqual([1]);
});

it("no guarda más de 2000 líneas", () => {
  const many = lines(...Array.from({ length: 2500 }, (_, i) => i + 1));
  const out = mergeLines(many.slice(0, 1500), many.slice(1500));
  expect([out.length, out[0]!.seq, out[1999]!.seq]).toEqual([2000, 501, 2500]);
});
