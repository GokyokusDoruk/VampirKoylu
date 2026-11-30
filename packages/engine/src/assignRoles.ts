import { createRng } from "./rng.ts";
import { totalRoles } from "./distribution.ts";
import type { PlayerId, RoleCounts, RoleId } from "./types.ts";

export interface RoleAssignment {
  roles: Record<PlayerId, RoleId>;
  /** Sevgili çifti (sette Sevgili yoksa null). */
  lovers: [PlayerId, PlayerId] | null;
  rng: number;
}

/**
 * Rolleri rastgele dağıtır.
 * @param forcedPolis Önceki oyunda Polis öldüyse Yedek Polis olan oyuncu (docs/01 §2).
 */
export function assignRoles(
  playerIds: readonly PlayerId[],
  counts: RoleCounts,
  rngState: number,
  forcedPolis: PlayerId | null = null,
): RoleAssignment {
  if (totalRoles(counts) !== playerIds.length) {
    throw new RangeError(`Rol sayısı (${totalRoles(counts)}) oyuncu sayısına (${playerIds.length}) eşit değil`);
  }
  const rng = createRng(rngState);
  const deck: RoleId[] = [];
  for (const [role, n] of Object.entries(counts) as [RoleId, number][]) {
    for (let i = 0; i < n; i++) deck.push(role);
  }

  const roles: Record<PlayerId, RoleId> = {};
  let pool = [...playerIds];
  if (forcedPolis !== null && pool.includes(forcedPolis)) {
    const k = deck.indexOf("POLIS");
    if (k !== -1) {
      deck.splice(k, 1);
      roles[forcedPolis] = "POLIS";
      pool = pool.filter((p) => p !== forcedPolis);
    }
  }

  const shuffled = rng.shuffle(deck);
  pool.forEach((p, i) => {
    roles[p] = shuffled[i]!;
  });

  const loverIds = playerIds.filter((p) => roles[p] === "SEVGILI");
  const lovers = loverIds.length === 2 ? ([loverIds[0]!, loverIds[1]!] as [PlayerId, PlayerId]) : null;
  return { roles, lovers, rng: rng.state };
}
