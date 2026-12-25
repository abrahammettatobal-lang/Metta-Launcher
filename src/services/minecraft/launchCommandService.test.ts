import { describe, expect, it } from "vitest";
import { applyPreset, JVM_PRESETS } from "./jvmPresets";
import { parseGameArgs, parseJvmArgs } from "./launchArgs";
import { buildLaunchCommand, filterLaunchArgsForJava, needsLog4jPatch, resolveCollector, type LaunchReplacements } from "./launchCommandService";
import type { McVersionJson } from "./libraryService";

const rep = (over: Partial<LaunchReplacements> = {}): LaunchReplacements => ({
  auth_player_name: "Steve", auth_uuid: "u", auth_access_token: "t", auth_xuid: "", version_type: "release", user_type: "legacy",
  version_name: "1.21.1", game_directory: "/j/Mis juegos/x", assets_root: "/j/Mis juegos/assets", assets_index_name: "17",
  launcher_name: "MettaLauncher", launcher_version: "1", classpath: "/l/a.jar:/l/a.jar:/v/1.21.1.jar", library_directory: "/l",
  natives_directory: "/n", primary_jar: "/v/1.21.1.jar", clientid: "metta", minecraft_version: "1.21.1", ...over,
});
const modern: McVersionJson = {
  id: "1.21.1", mainClass: "net.minecraft.client.main.Main", libraries: [],
  arguments: {
    jvm: ["-Djava.library.path=${natives_directory}", { rules: [{ action: "allow", os: { name: "osx" } }], value: "-XstartOnFirstThread" }, "-cp", "${classpath}"],
    game: ["--username", "${auth_player_name}", "--xuid", "${auth_xuid}", "--clientId", "${clientid}", "--gameDir", "${game_directory}",
      { rules: [{ action: "allow", features: { is_demo_user: true } }], value: "--demo" }],
  },
};
const build = (v: McVersionJson, jvm: string[] = [], game: string[] = []) => buildLaunchCommand(v, "linux", rep(), jvm, game, 1024, 4096);
const lines = (id: string) => applyPreset("", JVM_PRESETS.find((p) => p.id === id)!).split("\n").filter(Boolean);

describe("comando de lanzamiento", () => {
  it("monta el orden que espera Java", () => {
    const argv = build(modern, [], ["--width", "800"]);
    expect(argv.slice(0, 3)).toEqual(["-Xms1024M", "-Xmx4096M", "-Djava.library.path=/n"]);
    const main = argv.indexOf(modern.mainClass);
    expect(argv.slice(main - 2, main)).toEqual(["-cp", "/l/a.jar:/v/1.21.1.jar"]);
    expect(argv.slice(-2)).toEqual(["--width", "800"]);
    expect(argv).not.toContain("--demo");
    expect(argv).not.toContain("-XstartOnFirstThread");
  });

  it("lo de los equipos de 32 bits no pisa lo que elige la persona", () => {
    const v: McVersionJson = { ...modern, arguments: { jvm: [{ rules: [{ action: "allow", os: { arch: "x86" } } as never], value: "-Xss1M" }], game: [] } };
    expect(build(v, ["-Xss4M"]).filter((a) => a.startsWith("-Xss"))).toEqual(["-Xss4M"]);
  });

  it("un valor vacío no se come el argumento siguiente", () => {
    const argv = build(modern);
    expect(argv.slice(argv.indexOf("--xuid"), argv.indexOf("--xuid") + 4)).toEqual(["--xuid", "", "--clientId", "metta"]);
  });

  it("las versiones antiguas admiten carpetas con espacios", () => {
    const old: McVersionJson = { id: "1.8.9", mainClass: "M", libraries: [], minecraftArguments: "--gameDir ${game_directory} --assetsDir ${assets_root}" };
    expect(build(old).slice(-4)).toEqual(["--gameDir", "/j/Mis juegos/x", "--assetsDir", "/j/Mis juegos/assets"]);
  });

  it("rellena lo que piden las versiones antiguas", () => {
    const old = (minecraftArguments: string) => build({ id: "x", mainClass: "M", libraries: [], minecraftArguments });
    expect(old("--userProperties ${user_properties} --userType ${user_type}").slice(-4)).toEqual(["--userProperties", "{}", "--userType", "legacy"]);
    expect(old("${auth_player_name} ${auth_session} --assetsDir ${game_assets}").slice(-4)).toEqual(["Steve", "token:t:u", "--assetsDir", "/j/Mis juegos/assets"]);
  });

  it("una carpeta con símbolos raros llega intacta", () => {
    const argv = buildLaunchCommand(modern, "linux", rep({ game_directory: "/j/a$&b$$" }), [], [], 8192, 4096);
    expect(argv).toContain("/j/a$&b$$");
    expect(argv[0]).toBe("-Xms4096M");
  });

  it("tapa Log4Shell solo donde hace falta", () => {
    const log = (id: string) => ({ client: { file: { id } } });
    const yes = ["1.7.10", "1.8.9", "1.12.2", "1.16.5", "1.17.1", "1.18", "21w37a"].map((v) => needsLog4jPatch(v, log("client-1.12.xml")));
    expect(yes.every(Boolean)).toBe(true);
    expect(["1.18.1", "1.20.1", "1.21.11", "26.2"].some((v) => needsLog4jPatch(v, log("client-1.12.xml")))).toBe(false);
    expect([needsLog4jPatch("25w14a", log("client-1.21.2.xml")), needsLog4jPatch("1.12.2", {}), needsLog4jPatch("1.6.4", undefined)]).toEqual([false, false, false]);
  });

  it("los ajustes de rendimiento llegan a Java", () => {
    for (const id of ["g1", "zgc", "shenandoah", "low"]) expect(build(modern, lines(id)), id).toEqual(expect.arrayContaining(lines(id)));
  });
});

describe("un solo recolector de memoria", () => {
  const collectors = (args: string[]) => args.filter((a) => /^-XX:\+Use\w+GC$/.test(a));

  it("sin elección se respeta el de la versión", () => {
    expect(resolveCollector(["-Dx=1"], ["-XX:+UseG1GC"])).toEqual({ extra: ["-Dx=1"], version: ["-XX:+UseG1GC"] });
  });
  it("el elegido aparta al de Mojang con sus ajustes", () => {
    const r = resolveCollector(["-XX:+UseZGC", "-XX:+ZGenerational"], ["-XX:+UseG1GC", "-XX:G1HeapRegionSize=8M", "-Da=b"]);
    expect(r).toEqual({ extra: ["-XX:+UseZGC", "-XX:+ZGenerational"], version: ["-Da=b"] });
  });
  it("el de la instancia gana al global", () => {
    const r = resolveCollector([...lines("g1"), "-Dmio=1", ...lines("zgc")], []);
    expect(collectors(r.extra)).toEqual(["-XX:+UseZGC"]);
    expect(r.extra.some((a) => a.includes("G1"))).toBe(false);
    expect(r.extra).toContain("-Dmio=1");
  });
  it("el mismo dos veces cuenta como uno", () => {
    expect(collectors(resolveCollector([...lines("g1"), ...lines("g1")], []).extra)).toEqual(["-XX:+UseG1GC"]);
  });
});

it("quita lo que cada Java no conoce", () => {
  const args = ["--enable-native-access=ALL-UNNAMED", "--sun-misc-unsafe-memory-access=allow", "-XX:+ZGenerational", "-Da"];
  expect(filterLaunchArgsForJava(args, 8)).toEqual(["-Da"]);
  expect(filterLaunchArgsForJava(args, 17)).toEqual(["--enable-native-access=ALL-UNNAMED", "-Da"]);
  expect(filterLaunchArgsForJava(args, 25)).toEqual([args[0], args[1], "-Da"]);
  expect(filterLaunchArgsForJava(args, null)).toHaveLength(3);
});

describe("argumentos escritos a mano", () => {
  it("valen uno por línea o todos seguidos", () => {
    expect(parseJvmArgs("-XX:+UseG1GC -Dfoo=bar\n\n  -Xss2M ")).toEqual(["-XX:+UseG1GC", "-Dfoo=bar", "-Xss2M"]);
    expect(parseJvmArgs('--add-opens java.base/java.lang=ALL-UNNAMED -Da="uno dos" -Db=1')).toEqual(["--add-opens", "java.base/java.lang=ALL-UNNAMED", "-Da=uno dos", "-Db=1"]);
    expect(parseJvmArgs("--add-opens\njava.base/java.lang=ALL-UNNAMED")).toEqual(["--add-opens", "java.base/java.lang=ALL-UNNAMED"]);
  });
  it("una ruta con espacios no se parte", () => {
    expect(parseJvmArgs("-Dfile=/mis cosas/a b.txt -Dx=1")).toEqual(["-Dfile=/mis cosas/a b.txt", "-Dx=1"]);
  });
  it("los del juego llevan su valor aparte", () => {
    expect(parseGameArgs("--server mi.host --port 25565 --demo")).toEqual(["--server", "mi.host", "--port", "25565", "--demo"]);
    expect(parseGameArgs("--server\nmi.host\n--x -5 --title Mi juego")).toEqual(["--server", "mi.host", "--x", "-5", "--title", "Mi juego"]);
  });
  it("una comilla suelta no se pierde", () => expect(parseJvmArgs('-Da="x')).toEqual(['-Da="x']));
});
