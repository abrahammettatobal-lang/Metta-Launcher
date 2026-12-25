import { getJson } from "../../utils/net";

export async function fetchFabricLoaderVersions(): Promise<string[]> {
  const rows = await getJson<{ version: string; stable: boolean }[]>("https://meta.fabricmc.net/v2/versions/loader", "Fabric");
  const stable = rows.filter((r) => r.stable).map((r) => r.version);
  if (stable.length) return stable;
  return rows.slice(0, 40).map((r) => r.version);
}

export async function fetchFabricLoaderVersionsForMc(mcVersion: string): Promise<string[]> {
  const rows = await getJson<{ loader: { version: string; stable: boolean } }[]>(
    `https://meta.fabricmc.net/v2/versions/loader/${encodeURIComponent(mcVersion)}`,
    "Fabric",
  );
  const stable: string[] = [];
  const unstable: string[] = [];
  for (const row of rows) {
    const v = row.loader.version;
    if (row.loader.stable) stable.push(v);
    else unstable.push(v);
  }
  const seen = new Set<string>();
  const out: string[] = [];
  for (const v of [...stable, ...unstable]) {
    if (seen.has(v)) continue;
    seen.add(v);
    out.push(v);
  }
  return out;
}

export async function validateFabricLoaderForMc(
  mcVersion: string,
  loaderVersion: string,
): Promise<void> {
  const list = await fetchFabricLoaderVersionsForMc(mcVersion);
  if (!list.length) throw new Error(`Fabric todavía no existe para Minecraft ${mcVersion}.`);
  if (!list.includes(loaderVersion)) throw new Error(`Fabric ${loaderVersion} no está disponible para Minecraft ${mcVersion}.`);
}
