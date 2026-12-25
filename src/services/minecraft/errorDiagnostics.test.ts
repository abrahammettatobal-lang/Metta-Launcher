import { describe, expect, it } from "vitest";
import { blamedMods, diagnoseLaunchFailure, missingDependencies } from "./errorDiagnostics";

const title = (text: string, code = 1) => diagnoseLaunchFailure(text.split("\n"), code)?.title;

describe("diagnóstico", () => {
  it("las líneas informativas no acusan a la gráfica", () => {
    const log = "[12:00:01] [Render thread/INFO]: OpenGL Version: 4.6\n[12:00:02] [main/ERROR]: Mixin apply for mod sodium failed";
    expect(title(log)).toBe("Un mod no encaja con esta versión");
  });
  it("con cuenta offline, el 401 no tapa el error real", () => {
    const auth = "[12:00:01] [Render thread/ERROR]: Failed to retrieve profile key pair\nStatus: 401";
    expect(title(auth + "\njava.lang.OutOfMemoryError: Java heap space")).toBe("Se acabó la memoria");
    expect(title(auth)).toBe("Sesión no válida");
  });
  it("dice qué Java hace falta", () => {
    const d = diagnoseLaunchFailure(["UnsupportedClassVersionError: X has been compiled (class file version 65.0)"], 1);
    expect(d?.cause).toContain("Java 21");
  });
  it("nombra el argumento que Java no admite", () => {
    expect(diagnoseLaunchFailure(["Unrecognized VM option 'ZGenerational'", "Error: Could not create the Java Virtual Machine."], 1)?.cause).toContain("ZGenerational");
  });
  it("un cierre sin error no tiene diagnóstico", () => {
    expect(diagnoseLaunchFailure(["[12:00:01] [Render thread/INFO]: Stopping!"], 0)).toBeNull();
  });
  it("sin explicación, muestra la última excepción", () => {
    const d = diagnoseLaunchFailure(["java.lang.IllegalStateException: raro", "\tat a.b.C", "Caused by: java.io.IOException: algo"], 1);
    expect(d?.details).toEqual(["java.io.IOException: algo"]);
    expect(title("", 137)).toBe("El sistema cerró Minecraft");
  });
});

describe("informes guardados", () => {
  const report = (body: string) => `---- Minecraft Crash Report ----\n${body}\n-- System Details --\nlibGL.so OpenGL context\nThere is not enough space on the disk`;
  it("cerrar despacio no es un fallo grave", () => {
    const d = diagnoseLaunchFailure(report("Description: Client shutdown\n\njava.lang.Error: Watchdog\n\tat knot//a.b.C").split("\n"), 1);
    expect([d?.title, d?.severity]).toEqual(["Tardó demasiado en cerrarse", "warn"]);
    expect(title(report("Description: Client shutdown from post-main\n\njava.lang.Error: Watchdog (Client shutdown from post-main)"))).toBe("Tardó demasiado en cerrarse");
  });
  it("enseña lo que dice cada mod de Forge", () => {
    const d = diagnoseLaunchFailure(report("Description: Mod loading error has occurred\njava.lang.Exception: Mod Loading has failed\n\tMod File: /C:/mods/yigd-2.jar\n\tFailure message: Mod yigd only supports accessories 1.0 or above").split("\n"), 1);
    expect(d?.title).toBe("Un mod falló al cargar");
    expect(d?.details).toEqual(["Mod yigd only supports accessories 1.0 or above", "yigd-2.jar"]);
  });
  it("no mira las bibliotecas de un error de Java", () => {
    const jvm = (frame: string) => `# A fatal error has been detected by the Java Runtime Environment:\n#\n#  SIGSEGV (0xb) at pc=0x0\n# Problematic frame:\n# C  [${frame}+0x1]\n#\nDynamic libraries:\n7f00 /usr/lib/libGL.so.1`;
    expect(title(jvm("libnvidia-glcore.so.550"))).toBe("Problema con la tarjeta gráfica");
    expect(title(jvm("libjemalloc.so"))).toContain("Se cerró solo");
  });
  it("sigue leyendo la consola tras el informe", () => {
    expect(title(report("java.lang.Error: x") + "\n[12:00:00] [main/ERROR]: java.lang.OutOfMemoryError: Java heap space")).toBe("Se acabó la memoria");
  });
});

describe("datos del registro", () => {
  it("dependencias de Fabric y Forge", () => {
    expect(
      missingDependencies(
        "\t - Mod 'Sodium Extra' (sodium-extra) 0.5.4 requires version 0.5.0 or later of sodium, which is missing!\n" +
          "Mod ID: 'jei', Requested by: 'jeresources', Expected range: '[15,)', Actual version: '[MISSING]'",
      ),
    ).toEqual(["Sodium Extra necesita sodium (0.5.0 or later)", "jeresources necesita jei [15,)"]);
  });
  it("mods señalados", () => {
    expect(blamedMods("Could not execute entrypoint stage 'main' due to errors, provided by 'lithium'!\nMod File: /x/mods/create-1.jar")).toEqual(["lithium", "create-1.jar"]);
  });
});
