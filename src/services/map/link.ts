export interface MapTarget {
  world: string;
  name: string;
  /** Solo en mundos de una instancia: permite liberar espacio. */
  instance?: string;
  folder?: string;
  /** Página a la que vuelve la flecha. */
  from?: string;
}

export const mapLink = (t: MapTarget) =>
  `/map?${new URLSearchParams(Object.entries(t).filter((e): e is [string, string] => !!e[1]))}`;

export function readMapLink(q: URLSearchParams): MapTarget | null {
  const world = q.get("world");
  if (!world) return null;
  const from = q.get("from") ?? "";
  return {
    world,
    name: q.get("name") || world.split("/").pop() || "Mundo",
    instance: q.get("instance") ?? undefined,
    folder: q.get("folder") ?? undefined,
    // Solo rutas de la propia aplicación.
    from: /^\/[a-z]+$/.test(from) ? from : "/worlds",
  };
}
