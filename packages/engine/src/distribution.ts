import { ROLES } from "./roles.ts";
import type { RoleCounts, RoleId } from "./types.ts";

export const MIN_PLAYERS = 4;
export const MAX_PLAYERS = 20;

/** 12 kişiden itibaren sabit kalan özel roller (Vampir ve Köylü hariç). */
const FULL_SPECIALS: RoleCounts = {
  DUKTUR: 1, POLIS: 1, YEDEK_POLIS: 1, KUCUK_ENISTE: 1, BEKCI: 1, SARHOS: 1, AVCI: 1, SEVGILI: 2,
};

/** docs/01 §1 — düzeltilmiş varsayılan tablo. */
const TABLE: Record<number, RoleCounts> = {
  4:  { VAMPIR: 1, DUKTUR: 1, POLIS: 1, KOYLU: 1 },
  5:  { VAMPIR: 1, DUKTUR: 1, POLIS: 1, KUCUK_ENISTE: 1, KOYLU: 1 },
  6:  { VAMPIR: 1, DUKTUR: 1, POLIS: 1, KUCUK_ENISTE: 1, BEKCI: 1, KOYLU: 1 },
  7:  { VAMPIR: 2, DUKTUR: 1, POLIS: 1, KUCUK_ENISTE: 1, BEKCI: 1, SARHOS: 1 },
  8:  { VAMPIR: 2, DUKTUR: 1, POLIS: 1, KUCUK_ENISTE: 1, BEKCI: 1, SARHOS: 1, AVCI: 1 },
  9:  { VAMPIR: 2, DUKTUR: 1, POLIS: 1, KUCUK_ENISTE: 1, BEKCI: 1, SARHOS: 1, AVCI: 1, KOYLU: 1 },
  10: { VAMPIR: 2, DUKTUR: 1, POLIS: 1, KUCUK_ENISTE: 1, BEKCI: 1, SARHOS: 1, AVCI: 1, SEVGILI: 2 },
  11: { VAMPIR: 2, ...FULL_SPECIALS },
  12: { VAMPIR: 3, ...FULL_SPECIALS },
};

export function defaultRoleCounts(playerCount: number): RoleCounts {
  if (!Number.isInteger(playerCount) || playerCount < MIN_PLAYERS || playerCount > MAX_PLAYERS) {
    throw new RangeError(`Oyuncu sayısı ${MIN_PLAYERS}–${MAX_PLAYERS} arasında olmalı: ${playerCount}`);
  }
  const fixed = TABLE[playerCount];
  if (fixed) return { ...fixed };
  const vampires = playerCount <= 16 ? 3 : 4;
  return { VAMPIR: vampires, ...FULL_SPECIALS, KOYLU: playerCount - vampires - 9 };
}

export function totalRoles(counts: RoleCounts): number {
  return Object.values(counts).reduce((sum, n) => sum + (n ?? 0), 0);
}

export type RoleSetError =
  | "TOPLAM_UYUSMUYOR"
  | "VAMPIR_YOK"
  | "VAMPIR_AZINLIK_DEGIL"
  | "SEVGILI_0_VEYA_2_OLMALI"
  | "NEGATIF_SAYI";

/** Host'un özelleştirdiği (veya varsayılan) rol setini doğrular. Boş dizi = geçerli. */
export function validateRoleCounts(counts: RoleCounts, playerCount: number): RoleSetError[] {
  const errors: RoleSetError[] = [];
  const get = (r: RoleId) => counts[r] ?? 0;
  if (Object.values(counts).some((n) => (n ?? 0) < 0 || !Number.isInteger(n ?? 0))) errors.push("NEGATIF_SAYI");
  if (totalRoles(counts) !== playerCount) errors.push("TOPLAM_UYUSMUYOR");
  if (get("VAMPIR") < 1) errors.push("VAMPIR_YOK");
  if (get("VAMPIR") * 2 >= playerCount) errors.push("VAMPIR_AZINLIK_DEGIL");
  if (get("SEVGILI") !== 0 && get("SEVGILI") !== 2) errors.push("SEVGILI_0_VEYA_2_OLMALI");
  return errors;
}

export const ROLE_SET_ERROR_TEXT: Record<RoleSetError, string> = {
  TOPLAM_UYUSMUYOR: "Rol sayısı oyuncu sayısına eşit olmalı",
  VAMPIR_YOK: "En az 1 vampir olmalı",
  VAMPIR_AZINLIK_DEGIL: "Vampirler oyuncuların yarısından az olmalı",
  SEVGILI_0_VEYA_2_OLMALI: "Sevgili 0 ya da 2 olmalı",
  NEGATIF_SAYI: "Rol sayıları geçersiz",
};

/** Lobide ayarlanan taslak: bilinen roller ve makul tam sayılar (toplam, oyun başlarken doğrulanır). */
export function isRoleCountsDraft(value: unknown): value is RoleCounts {
  if (typeof value !== "object" || value === null || Array.isArray(value)) return false;
  return Object.entries(value).every(([role, n]) => Object.hasOwn(ROLES, role) && Number.isInteger(n) && n >= 0 && n <= MAX_PLAYERS);
}
