/**
 * Prueba el Laboratorio con el Minecraft oficial: lo descarga, le aplica todos los
 * ajustes, comprueba que las listas salen y arranca sus piezas (sin ventana ni
 * partida) para ver que Java las acepta y que los límites se han movido.
 *
 * Uso: node scripts/lab-live.mjs 1.21.4 1.20.1 latest
 * El juego se queda en una carpeta temporal: no se guarda ni se sube a ningún sitio.
 */
import { execFileSync } from "node:child_process";
import { existsSync, mkdirSync, mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";

const root = path.resolve(import.meta.dirname, "..");
const json = async (url) => (await fetch(url)).json();
const save = async (url, file) => {
  if (existsSync(file)) return;
  const res = await fetch(url);
  if (!res.ok) throw new Error(`${res.status} ${url}`);
  mkdirSync(path.dirname(file), { recursive: true });
  writeFileSync(file, Buffer.from(await res.arrayBuffer()));
};
let failed = false;
const tell = (version, ok, text) => {
  if (!ok) failed = true;
  console.log(`::${ok ? "notice" : "error"} title=${version}::${text.replace(/\r?\n/g, "%0A")}`);
};
const cargo = (test, dir) => {
  try {
    return { ok: true, out: execFileSync("cargo", ["test", "--lib", "--manifest-path", "src-tauri/Cargo.toml", test, "--", "--ignored", "--nocapture"], { cwd: root, env: { ...process.env, METTA_LAB_DIR: dir }, encoding: "utf8", stdio: ["ignore", "pipe", "pipe"], maxBuffer: 1 << 28 }) };
  } catch (e) {
    return { ok: false, out: `${e.stdout}\n${String(e.stderr).slice(-1500)}` };
  }
};

/** Arranca las piezas del juego y pregunta por los límites. */
function start(java, dir, jar, libs) {
  const names = path.join(dir, "names.txt");
  const files = [path.join(dir, "client.jar"), path.join(dir, jar), ...(existsSync(names) ? [names] : [])];
  try {
    const out = execFileSync(java, ["-Xmx3G", "-Xverify:all", "-cp", [path.join(dir, jar), ...libs].join(path.delimiter), path.join(root, "scripts/LabCheck.java"), ...files], { cwd: dir, encoding: "utf8", stdio: ["ignore", "pipe", "pipe"], timeout: 300_000, maxBuffer: 1 << 28 });
    return { ok: true, out };
  } catch (e) {
    return { ok: false, out: `${e.stdout}\n${String(e.stderr).slice(-1800)}` };
  }
}

const manifest = await json("https://piston-meta.mojang.com/mc/game/version_manifest_v2.json");
const work = mkdtempSync(path.join(tmpdir(), "metta-lab-"));
for (const wanted of process.argv.slice(2)) {
  const version = wanted === "latest" ? manifest.latest.release : wanted;
  try {
    const info = await json(manifest.versions.find((v) => v.id === version).url);
    const dir = path.join(work, version);
    await save(info.downloads.client.url, path.join(dir, "client.jar"));
    if (info.downloads.client_mappings) await save(info.downloads.client_mappings.url, path.join(dir, "names.txt"));

    // Para preparar ajustes: METTA_LAB_SHOW="Gui.renderVignette,Creeper.*" enseña ese código.
    if (process.env.METTA_LAB_SHOW) console.log(`===== ${version}\n${cargo("live_show_code", dir).out}`);
    const lists = cargo("live_lists", dir);
    const rows = lists.out.split("\n").filter((l) => /entradas|panicked|ya no|cambió/.test(l));
    tell(version, lists.ok && !/^(attributes|blocks|items|rules|stats|creatures): 0/m.test(rows.join("\n")), `Listas\n${rows.join("\n") || lists.out.slice(-1500)}`);

    execFileSync("npx", ["vitest", "run", "src/services/codelab/tweaks.test.ts"], { cwd: root, env: { ...process.env, METTA_LAB_DIR: dir } });
    const tweaks = cargo("live_catalogue", dir);
    tell(version, tweaks.ok, `Ajustes\n${tweaks.out.split("\n").filter((l) => /NO ESTÁ|cambios|panicked|no se pueden/.test(l)).join("\n")}`);
    if (!tweaks.ok) continue;

    const major = info.javaVersion?.majorVersion ?? 8;
    const java = path.join(process.env[`JAVA_HOME_${major}_X64`] ?? process.env[`JAVA_HOME_${major <= 17 ? 17 : major <= 21 ? 21 : 25}_X64`] ?? "/usr", "bin/java");
    const libs = [];
    for (const l of info.libraries) {
      const a = l.downloads?.artifact;
      if (!a || (l.rules && !l.rules.some((r) => r.action === "allow" && (!r.os || r.os.name === "linux")))) continue;
      const file = path.join(work, "libraries", a.path);
      await save(a.url, file);
      libs.push(file);
    }
    for (const jar of ["client.jar", "limits.jar", "catalogue0.jar", "catalogue1.jar"]) {
      const r = start(java, dir, jar, libs);
      const said = r.out.split("\n").filter((l) => l.startsWith("LAB ")).map((l) => l.slice(4));
      tell(version, r.ok, `${jar}\n${r.ok ? said.join("\n") : r.out.slice(-2500)}`);
    }
  } catch (e) {
    tell(version, false, String(e.stack ?? e).slice(0, 1500));
  }
}
process.exit(failed ? 1 : 0);
