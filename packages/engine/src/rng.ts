/** mulberry32 — küçük, hızlı, tohumlanabilir. Durum `number` olarak GameState'te saklanır. */
export interface Rng {
  /** [0, 1) */
  next(): number;
  /** [0, n) tam sayı */
  int(n: number): number;
  pick<T>(items: readonly T[]): T;
  /** Yeni dizi döndürür (Fisher–Yates). */
  shuffle<T>(items: readonly T[]): T[];
  /** Kaydedilecek güncel durum. */
  readonly state: number;
}

export function createRng(state: number): Rng {
  let a = state | 0;
  const next = () => {
    a = (a + 0x6d2b79f5) | 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
  const int = (n: number) => Math.floor(next() * n);
  return {
    next,
    int,
    pick: (items) => {
      if (items.length === 0) throw new RangeError("Boş diziden seçim yapılamaz");
      return items[int(items.length)]!;
    },
    shuffle: (items) => {
      const out = [...items];
      for (let i = out.length - 1; i > 0; i--) {
        const j = int(i + 1);
        [out[i], out[j]] = [out[j]!, out[i]!];
      }
      return out;
    },
    get state() {
      return a;
    },
  };
}

/** Yeni oyun tohumu (motor dışında, sunucuda üretilir). */
export function randomSeed(): number {
  return crypto.getRandomValues(new Uint32Array(1))[0]! | 0;
}
