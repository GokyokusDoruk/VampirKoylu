import type { NightTurnKind, RevealCategory, RoleId, SeerResult, Team } from "./types.ts";

export interface RoleMeta {
  /** Ekranda görünen ad. */
  label: string;
  team: Team;
  /** Ölünce ekranda yazan kategori (S1). */
  reveal: RevealCategory;
  /** Kahin'in gördüğü. */
  seer: SeerResult;
  /** Gece turu varsa hangisi. */
  nightTurn: NightTurnKind | null;
}

export const ROLES: Record<RoleId, RoleMeta> = {
  VAMPIR:       { label: "Vampir",       team: "VAMPIR", reveal: "VAMPIR",       seer: "VAMPIR", nightTurn: "VAMPIR" },
  KOYLU:        { label: "Köylü",        team: "KOYLU",  reveal: "KOYLU",        seer: "KOYLU",  nightTurn: null },
  DUKTUR:       { label: "Duktur",       team: "KOYLU",  reveal: "KOYLU",        seer: "KOYLU",  nightTurn: "DUKTUR" },
  KAHIN:        { label: "Kahin",        team: "KOYLU",  reveal: "KOYLU",        seer: "KOYLU",  nightTurn: "KAHIN" },
  YEDEK_KAHIN:  { label: "Yedek Kahin",  team: "KOYLU",  reveal: "KOYLU",        seer: "KOYLU",  nightTurn: null },
  KUCUK_ENISTE: { label: "Küçük Enişte", team: "KOYLU",  reveal: "KUCUK_ENISTE", seer: "KOYLU",  nightTurn: null },
  BEKCI:        { label: "Bekçi",        team: "KOYLU",  reveal: "KOYLU",        seer: "KOYLU",  nightTurn: "BEKCI" },
  SARHOS:       { label: "Sarhoş",       team: "KOYLU",  reveal: "KOYLU",        seer: "KOYLU",  nightTurn: "SARHOS" },
  AVCI:         { label: "Avcı",         team: "KOYLU",  reveal: "KOYLU",        seer: "KOYLU",  nightTurn: null },
  SEVGILI:      { label: "Sevgili",      team: "KOYLU",  reveal: "SEVGILI",      seer: "KOYLU",  nightTurn: null },
};

export const REVEAL_LABELS: Record<RevealCategory, string> = {
  VAMPIR: "VAMPİR",
  KOYLU: "KÖYLÜ",
  SEVGILI: "SEVGİLİ",
  KUCUK_ENISTE: "KÜÇÜK ENİŞTE",
};

/** Gece turlarının sabit sırası (docs/01 §3.6). */
export const NIGHT_TURN_ORDER: readonly NightTurnKind[] = ["VAMPIR", "DUKTUR", "KAHIN", "SARHOS", "BEKCI"];

/** Sevgililerin tek başına kazandığı canlı sayısı eşiği (başlangıç sayısına göre). */
export function loversThreshold(startingCount: number): number {
  if (startingCount <= 7) return 3;
  if (startingCount <= 12) return 4;
  if (startingCount <= 16) return 5;
  return 6;
}
