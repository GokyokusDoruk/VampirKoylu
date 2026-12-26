import { createRng } from "./rng.ts";
import { totalRoles } from "./distribution.ts";
import type { PlayerId, RoleCounts, RoleId } from "./types.ts";

export interface RoleAssignment {
  roles: Record<PlayerId, RoleId>;
  /** Sevgili çifti (sette Sevgili yoksa null). */
  lovers: [PlayerId, PlayerId] | null;
  rng: number;
}

/** Rolleri rastgele dağıtır. */
export function assignRoles(
  playerIds: readonly PlayerId[],
  counts: RoleCounts,
  rngState: number,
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
  const shuffled = rng.shuffle(deck);
  playerIds.forEach((p, i) => {
    roles[p] = shuffled[i]!;
  });

  const loverIds = playerIds.filter((p) => roles[p] === "SEVGILI");
  const lovers = loverIds.length === 2 ? ([loverIds[0]!, loverIds[1]!] as [PlayerId, PlayerId]) : null;
  return { roles, lovers, rng: rng.state };
}
