import { mapTile, TILE, type MapStructure, type MapView } from "../api/map";

export interface Tile {
  state: "waiting" | "ready" | "failed";
  /** Tamaño completo; se descarta si hace falta memoria. */
  full: HTMLCanvasElement | null;
  /** Miniatura que siempre queda. */
  small: HTMLCanvasElement | null;
  structures: MapStructure[];
  /** Zona guardada pero sin nada terminado de generar. */
  empty: boolean;
  used: number;
}

export const SMALL = 128;
/** Cada imagen completa ocupa 1 MB. */
const KEEP_FULL = 72;
const PARALLEL = 3;

function canvas(size: number) {
  const c = document.createElement("canvas");
  c.width = c.height = size;
  return c;
}

/** Un chunk son 16 bloques: basta mirar uno de cada ocho. */
export function isEmpty(pixels: Uint8ClampedArray): boolean {
  for (let z = 4; z < TILE; z += 8) for (let x = 4; x < TILE; x += 8) if (pixels[(z * TILE + x) * 4 + 3]) return false;
  return true;
}

/** Pide las imágenes de las zonas a la vista y recuerda las ya dibujadas. */
export class TileStore {
  private tiles = new Map<string, Tile>();
  private queue: [number, number][] = [];
  private busy = 0;
  private clock = 0;
  private closed = false;

  constructor(
    readonly view: MapView,
    private readonly changed: () => void,
  ) {}

  /** Lo último pedido manda: lo que ya no se ve sale de la cola. */
  want(regions: [number, number][], sharp: boolean) {
    this.clock++;
    this.queue = regions.filter(([x, z]) => {
      const t = this.tiles.get(`${x},${z}`);
      if (t) t.used = this.clock;
      return !t || (sharp && t.state === "ready" && !t.full);
    });
    this.pump();
  }

  get(x: number, z: number) {
    return this.tiles.get(`${x},${z}`);
  }

  all(): Tile[] {
    return [...this.tiles.values()];
  }

  get pending() {
    return this.busy + this.queue.length;
  }

  close() {
    this.closed = true;
    this.queue = [];
    this.tiles.clear();
  }

  private pump() {
    while (this.busy < PARALLEL && this.queue.length && !this.closed) {
      const [x, z] = this.queue.shift()!;
      const key = `${x},${z}`;
      const tile: Tile = this.tiles.get(key) ?? { state: "waiting", full: null, small: null, structures: [], empty: false, used: this.clock };
      this.tiles.set(key, tile);
      this.busy++;
      mapTile(this.view, x, z)
        .then((data) => {
          if (this.closed) return;
          const full = canvas(TILE);
          full.getContext("2d")!.putImageData(new ImageData(data.pixels, TILE, TILE), 0, 0);
          if (!tile.small) {
            tile.small = canvas(SMALL);
            const g = tile.small.getContext("2d")!;
            g.imageSmoothingQuality = "high";
            g.drawImage(full, 0, 0, SMALL, SMALL);
          }
          Object.assign(tile, { state: "ready", full, structures: data.structures, empty: isEmpty(data.pixels), used: this.clock } satisfies Partial<Tile>);
          this.trim();
        })
        .catch((e: unknown) => {
          console.warn("[mapa]", key, e);
          tile.state = "failed";
        })
        .finally(() => {
          this.busy--;
          if (this.closed) return;
          this.pump();
          this.changed();
        });
    }
  }

  private trim() {
    const full = this.all().filter((t) => t.full);
    if (full.length <= KEEP_FULL) return;
    full.sort((a, b) => a.used - b.used);
    for (const t of full.slice(0, full.length - KEEP_FULL)) {
      // Las que están a la vista no se tocan: se volverían a pedir sin fin.
      if (t.used < this.clock) t.full = null;
    }
  }
}
