import { describe, expect, it } from "vitest";
import { sessionOutcome, sessionSeconds, weekTrend } from "./format";
import { dayBars } from "../../pages/StatsPage";
import { niceTop } from "../../ui/charts/BarChart";
import { formatDuration } from "../../utils/format";

const row = (over: object) => ({
  id: 1,
  instanceId: "a",
  instanceName: "A",
  startedAt: "2026-06-01T10:00:00Z",
  finishedAt: "2026-06-01T11:30:00Z",
  exitCode: 0,
  success: true,
  ...over,
});

describe("partidas", () => {
  it("duración", () => {
    expect(sessionSeconds(row({}))).toBe(5400);
    expect(sessionSeconds(row({ finishedAt: null }))).toBeNull();
    expect(sessionSeconds(row({ finishedAt: "2026-06-01T10:00:00Z" }))).toBeNull();
    expect(sessionSeconds(row({ finishedAt: "roto" }))).toBeNull();
  });
  it("resultado", () => {
    expect(sessionOutcome(row({})).tone).toBe("ok");
    expect(sessionOutcome(row({ finishedAt: null })).text).toBe("En curso");
    expect(sessionOutcome(row({ success: false, exitCode: 1 })).text).toBe("Error (código 1)");
    expect(sessionOutcome(row({ success: false, exitCode: null })).text).toBe("Interrumpida");
  });
  it("tendencia", () => {
    expect(weekTrend(7200, 3600)).toBe("1 h más que la anterior");
    expect(weekTrend(0, 3600)).toBe("1 h menos que la anterior");
    expect(weekTrend(3600, 3610)).toBe("Igual que la anterior");
    expect(weekTrend(0, 0)).toBe("Sin jugar en 14 días");
  });
});

describe("formato y escala", () => {
  it("formatDuration", () => {
    expect([0, 59, 60, 3599, 3600, 12000, 400000].map(formatDuration)).toEqual([
      "0 s", "59 s", "1 min", "1 h", "1 h", "3 h 20 min", "111 h",
    ]);
  });
  it("niceTop contiene siempre el máximo", () => {
    for (const s of [0, 1, 599, 601, 5000, 86400, 86401, 1e6]) expect(niceTop(s)).toBeGreaterThanOrEqual(s);
  });
});

describe("barras del periodo", () => {
  const days = (n: number) =>
    Array.from({ length: n }, (_, i) => ({
      date: new Date(Date.UTC(2026, 0, 1 + i)).toISOString().slice(0, 10),
      seconds: 60,
    }));
  it("una por día hasta un mes", () => {
    expect(dayBars(days(7))).toHaveLength(7);
    expect(dayBars(days(30)).filter((b) => b.tick)).toHaveLength(6);
  });
  it("por semanas en periodos largos, sin perder tiempo", () => {
    const bars = dayBars(days(365));
    expect(bars).toHaveLength(53);
    expect(bars.reduce((n, b) => n + b.value, 0)).toBe(365 * 60);
    expect(bars.at(-1)!.value).toBe(7 * 60);
  });
});
