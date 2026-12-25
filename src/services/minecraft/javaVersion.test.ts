import { describe, expect, it } from "vitest";
import {
  isForeignPath,
  isJavaMajorSuitable,
  javaMajorForPath,
  parseJavaMajor,
  parseJavaMajorFromPath,
  pickBestJava,
} from "./javaVersion";

describe("versión de Java", () => {
  it("lee la salida de java -version", () => {
    expect(parseJavaMajor('openjdk version "21.0.4" 2024-07-16')).toBe(21);
    expect(parseJavaMajor('java version "1.8.0_392"')).toBe(8);
    expect(parseJavaMajor('openjdk version "25" 2025-09-16')).toBe(25);
    expect(parseJavaMajor("17.0.9")).toBe(17);
    expect(parseJavaMajor("desconocida")).toBeNull();
    expect(parseJavaMajor(null)).toBeNull();
  });
  it("lee la ruta", () => {
    const cases: [string, number | null][] = [
      ["/usr/lib/jvm/java-21-openjdk-amd64/bin/java", 21],
      ["/usr/lib/jvm/java-1.8.0-openjdk/bin/java", 8],
      ["C:\\Program Files\\Java\\jdk1.8.0_392\\bin\\java.exe", 8],
      ["shared/java/temurin-17/jdk-17.0.9+9/bin/java", 17],
      ["shared/java/corretto-jdk-25/x/bin/java", 25],
      ["/usr/bin/java", null],
    ];
    for (const [path, major] of cases) expect(parseJavaMajorFromPath(path), path).toBe(major);
  });
  it("prefiere la versión detectada a la de la ruta", () => {
    const list = [{ path: "/opt/jdk-17/bin/java", version: 'openjdk version "21.0.1"' }];
    expect(javaMajorForPath("/opt/jdk-17/bin/java", list)).toBe(21);
  });
  it("Minecraft antiguo exige Java 8", () => {
    expect(isJavaMajorSuitable(8, 8)).toBe(true);
    expect(isJavaMajorSuitable(9, 8)).toBe(false);
    expect(isJavaMajorSuitable(17, 16)).toBe(true);
    expect(isJavaMajorSuitable(22, 21)).toBe(true);
    expect(isJavaMajorSuitable(23, 21)).toBe(false);
    expect(isJavaMajorSuitable(null, 21)).toBe(false);
  });
  it("elige la recomendada antes que la siguiente", () => {
    const j = (n: number) => ({ path: `/jvm/jdk-${n}/bin/java`, version: `openjdk version "${n}.0.1"` });
    expect(pickBestJava([j(22), j(21), j(17)], 21)?.path).toContain("jdk-21");
    expect(pickBestJava([j(22), j(17)], 21)?.path).toContain("jdk-22");
    expect(pickBestJava([j(17)], 21)).toBeNull();
  });
  it("detecta rutas de otro sistema", () => {
    expect(isForeignPath("C:\\Java\\bin\\java.exe", "linux")).toBe(true);
    expect(isForeignPath("/usr/bin/java", "linux")).toBe(false);
    expect(isForeignPath("/usr/bin/java", "windows")).toBe(true);
    expect(isForeignPath("shared/java/x/bin/java", "windows")).toBe(false);
  });
});
