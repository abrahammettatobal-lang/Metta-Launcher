/** Los slimes nacen bajo tierra en uno de cada diez chunks, según la semilla. */

const MULT = 0x5deece66dn;
const MASK = (1n << 48n) - 1n;
const int = (n: bigint) => BigInt.asIntN(32, n);

/** `new java.util.Random(seed).nextInt(10)` */
function firstOfTen(seed: bigint): number {
  let state = (BigInt.asUintN(64, seed) ^ MULT) & MASK;
  for (;;) {
    state = (state * MULT + 0xbn) & MASK;
    const bits = Number(state >> 17n);
    const value = bits % 10;
    // Java repite el sorteo en los últimos números para que todos salgan igual de veces.
    if (bits - value + 9 < 2 ** 31) return value;
  }
}

export function isSlimeChunk(seed: bigint, chunkX: number, chunkZ: number): boolean {
  const x = BigInt(chunkX);
  const z = BigInt(chunkZ);
  const mixed =
    seed + int(int(x * x) * 0x4c1906n) + int(x * 0x5ac0dbn) + int(z * z) * 0x4307a7n + int(z * 0x5f24fn);
  return firstOfTen(BigInt.asIntN(64, mixed) ^ 0x3ad8025fn) === 0;
}

const cache = new Map<string, Uint8Array>();

/** Los 32×32 chunks de una región, calculados una sola vez. */
export function slimeRegion(seed: string, rx: number, rz: number): Uint8Array {
  const key = `${seed}|${rx}|${rz}`;
  const known = cache.get(key);
  if (known) return known;
  const s = BigInt(seed);
  const out = new Uint8Array(1024);
  for (let i = 0; i < 1024; i++) out[i] = isSlimeChunk(s, rx * 32 + (i % 32), rz * 32 + (i >> 5)) ? 1 : 0;
  if (cache.size > 400) cache.clear();
  cache.set(key, out);
  return out;
}
