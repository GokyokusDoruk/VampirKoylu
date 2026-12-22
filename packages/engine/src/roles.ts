import type { NightTurnKind, RevealCategory, RoleId, SeerResult, Team } from "./types.ts";

export interface RoleMeta {
  /** Ekranda görünen ad. */
  label: string;
  team: Team;
  /** Ölünce ekranda yazan kategori (S1). */
  reveal: RevealCategory;
  /** Polis'in gördüğü. */
  seer: SeerResult;
  /** Gece turu varsa hangisi. */
  nightTurn: NightTurnKind | null;
}

export const ROLES: Record<RoleId, RoleMeta> = {
  VAMPIR:       { label: "Vampir",       team: "VAMPIR", reveal: "VAMPIR",       seer: "VAMPIR", nightTurn: "VAMPIR" },
  KURT_ADAM:    { label: "Kurt Adam",    team: "VAMPIR", reveal: "VAMPIR",       seer: "KOYLU",  nightTurn: "VAMPIR" },
  YARASA:       { label: "Yarasa",       team: "VAMPIR", reveal: "VAMPIR",       seer: "VAMPIR", nightTurn: "VAMPIR" },
  KOYLU:        { label: "Köylü",        team: "KOYLU",  reveal: "KOYLU",        seer: "KOYLU",  nightTurn: null },
  MUHTAR:       { label: "Muhtar",       team: "KOYLU",  reveal: "KOYLU",        seer: "KOYLU",  nightTurn: null },
  DUKTUR:       { label: "Duktur",       team: "KOYLU",  reveal: "KOYLU",        seer: "KOYLU",  nightTurn: "DUKTUR" },
  FEDAI:        { label: "Fedai",        team: "KOYLU",  reveal: "KOYLU",        seer: "KOYLU",  nightTurn: "FEDAI" },
  POLIS:        { label: "Polis",        team: "KOYLU",  reveal: "KOYLU",        seer: "KOYLU",  nightTurn: "POLIS" },
  YEDEK_POLIS:  { label: "Yedek Polis",  team: "KOYLU",  reveal: "KOYLU",        seer: "KOYLU",  nightTurn: null },
  KUCUK_ENISTE: { label: "Küçük Enişte", team: "KOYLU",  reveal: "KUCUK_ENISTE", seer: "KOYLU",  nightTurn: null },
  BEKCI:        { label: "Bekçi",        team: "KOYLU",  reveal: "KOYLU",        seer: "KOYLU",  nightTurn: "BEKCI" },
  SARHOS:       { label: "Sarhoş",       team: "KOYLU",  reveal: "KOYLU",        seer: "KOYLU",  nightTurn: "SARHOS" },
  FALCI:        { label: "Falcı",        team: "KOYLU",  reveal: "KOYLU",        seer: "KOYLU",  nightTurn: "FALCI" },
  MEDYUM:       { label: "Medyum",       team: "KOYLU",  reveal: "KOYLU",        seer: "KOYLU",  nightTurn: "MEDYUM" },
  DEDIKODUCU:   { label: "Dedikoducu",   team: "KOYLU",  reveal: "KOYLU",        seer: "KOYLU",  nightTurn: "DEDIKODUCU" },
  KAYNANA:      { label: "Kaynana",      team: "KOYLU",  reveal: "KOYLU",        seer: "KOYLU",  nightTurn: "KAYNANA" },
  TURKUCU:      { label: "Türkücü",      team: "KOYLU",  reveal: "KOYLU",        seer: "KOYLU",  nightTurn: "TURKUCU" },
  KELEPCECI:    { label: "Kelepçeci",    team: "KOYLU",  reveal: "KOYLU",        seer: "KOYLU",  nightTurn: "KELEPCECI" },
  AVCI:         { label: "Avcı",         team: "KOYLU",  reveal: "KOYLU",        seer: "KOYLU",  nightTurn: null },
  SEVGILI:      { label: "Sevgili",      team: "KOYLU",  reveal: "SEVGILI",      seer: "KOYLU",  nightTurn: null },
  KUMARBAZ:     { label: "Kumarbaz",     team: "TEK",    reveal: "KOYLU",        seer: "KOYLU",  nightTurn: null },
};

export const REVEAL_LABELS: Record<RevealCategory, string> = {
  VAMPIR: "VAMPİR",
  KOYLU: "KÖYLÜ",
  SEVGILI: "SEVGİLİ",
  KUCUK_ENISTE: "KÜÇÜK ENİŞTE",
  AVCI: "AVCI",
};

/** Vampir takımı (Vampir, Kurt Adam ve Yarasa). */
export const isEvil = (role: RoleId): boolean => ROLES[role].team === "VAMPIR";

/** Oyunun sayımdaki ağırlığı: Muhtar'ın oyu 2 sayılır. */
export const voteWeight = (role: RoleId): number => (role === "MUHTAR" ? 2 : 1);

/** Gece turlarının sabit sırası (docs/01 §3.6). */
export const NIGHT_TURN_ORDER: readonly NightTurnKind[] = ["VAMPIR", "DUKTUR", "FEDAI", "POLIS", "FALCI", "MEDYUM", "SARHOS", "DEDIKODUCU", "KAYNANA", "TURKUCU", "KELEPCECI", "BEKCI"];

/** Sevgililerin tek başına kazandığı canlı sayısı eşiği (başlangıç sayısına göre). */
export function loversThreshold(startingCount: number): number {
  if (startingCount <= 7) return 3;
  if (startingCount <= 12) return 4;
  if (startingCount <= 16) return 5;
  return 6;
}

/** Kumarbaz'ın kazanması için gereken doğru tahmin (oyun başındaki kişi sayısına göre). */
export function gambleTarget(startingCount: number): number {
  if (startingCount <= 9) return 2;
  if (startingCount <= 15) return 3;
  return 4;
}
