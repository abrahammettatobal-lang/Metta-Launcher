import { describe, expect, it } from "vitest";
import type { HostTask } from "../api/hosting";
import { actionText, defaultAction, IDEAS, spanText, taskProblem, tidyTask, whenText } from "./tasks";

const task = (over: Partial<HostTask> = {}): HostTask => ({ id: "x", enabled: true, onlyWithPlayers: false, when: { kind: "every", minutes: 60 }, action: { kind: "say", lines: ["hola"] }, ...over });

describe("tareas del servidor", () => {
  it("se leen como una frase", () => {
    expect(spanText(1530)).toBe("1 día, 1 hora y 30 minutos");
    expect(whenText({ kind: "every", minutes: 60 })).toBe("Cada hora");
    expect(whenText({ kind: "daily", at: "05:00", days: [] })).toBe("Todos los días a las 05:00");
    expect(whenText({ kind: "daily", at: "05:00", days: [6, 5] })).toBe("Los fines de semana a las 05:00");
    expect(whenText({ kind: "daily", at: "05:00", days: [0, 2, 6] })).toBe("Los lunes, miércoles y domingos a las 05:00");
    expect(actionText({ kind: "commands", lines: ["/weather clear"] })).toBe("Orden: /weather clear");
  });
  it("todas las ideas se pueden guardar", () => {
    for (const i of IDEAS) expect(taskProblem({ id: "x", ...i.task }), i.title).toBeNull();
  });
  it("avisa de lo que no tiene sentido", () => {
    expect(taskProblem(task({ when: { kind: "ready" }, action: { kind: "restart", warn: 0 } }))).toMatch(/nunca/);
    expect(taskProblem(task({ when: { kind: "every", minutes: 5 }, action: { kind: "restart", warn: 0 } }))).toMatch(/media hora/);
    expect(taskProblem(task({ when: { kind: "daily", at: "", days: [] } }))).toMatch(/hora/);
    expect(taskProblem(task({ action: { kind: "say", lines: [" "] } }))).toMatch(/mensaje/);
    expect(taskProblem(task({ when: { kind: "empty", minutes: 10 }, onlyWithPlayers: true }))).toMatch(/contradicen/);
  });
  it("limpia lo escrito y conserva las líneas al cambiar de acción", () => {
    expect(tidyTask(task({ action: { kind: "commands", lines: ["/say a", "", " kill @e "] } })).action).toEqual({ kind: "commands", lines: ["say a", "kill @e"] });
    expect(defaultAction("commands", { kind: "say", lines: ["a"] })).toEqual({ kind: "commands", lines: ["a"] });
    expect(defaultAction("stop", { kind: "restart", warn: 10 })).toEqual({ kind: "stop", warn: 10 });
  });
});
