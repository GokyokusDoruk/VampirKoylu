// Hayaletler: ölenler gündüz tartışmasında isimleri yeşile (KÖYLÜ) ya da kırmızıya (VAMPİR) boyar.
// Yalnızca tahmindir; oyunun durumunu değiştirmez ve kaydedilmez.
import type { GameState, Millis, PlayerId } from "./types.ts";

export type GhostColor = "KOYLU" | "VAMPIR";

/** −1 (kıpkırmızı) … 0 (renksiz) … 1 (yemyeşil) */
export type GhostHeat = Record<PlayerId, number>;

/** Bir dokunuşun etkisi: saniyede ~3–4 dokunuş rengi tam canlandırır. */
const TAP = 0.1;
/** Dokunulmayınca renk bu sürede yarıya iner. */
const HALF_LIFE_MS = 2_500;
/** Bunun altı artık görünmez. */
const FAINT = 0.02;
/** Aynı oyuncunun iki dokunuşu arası en az bu kadar (otomatik tıklayıcıya karşı). */
const MIN_GAP_MS = 80;

/** Son dokunuştan `elapsedMs` sonra kalan canlılık. */
export const ghostHeat = (heat: number, elapsedMs: Millis): number => {
  const left = heat * 0.5 ** (Math.max(0, elapsedMs) / HALF_LIFE_MS);
  return Math.abs(left) < FAINT ? 0 : left;
};

export class GhostBoard {
  private marks = new Map<PlayerId, { heat: number; at: Millis }>();
  private lastTap = new Map<PlayerId, Millis>();

  /** Kabul edildiyse true. Yalnızca ölüler, yalnızca gündüz tartışmasında, yalnızca yaşayanları boyar. */
  tap(game: GameState, by: PlayerId, target: PlayerId, color: GhostColor, now: Millis): boolean {
    if (game.phase.kind !== "DAY" || game.phase.stage !== "OPEN") return false;
    if (color !== "KOYLU" && color !== "VAMPIR") return false;
    if (!game.order.includes(by) || game.players[by]!.alive) return false;
    if (!game.order.includes(target) || !game.players[target]!.alive) return false;
    if (now - (this.lastTap.get(by) ?? -Infinity) < MIN_GAP_MS) return false;
    this.lastTap.set(by, now);
    const old = this.marks.get(target);
    const heat = (old ? ghostHeat(old.heat, now - old.at) : 0) + (color === "KOYLU" ? TAP : -TAP);
    this.marks.set(target, { heat: Math.max(-1, Math.min(1, heat)), at: now });
    return true;
  }

  /** Şu an görünen renkler (sönenler listede yok). */
  heat(now: Millis): GhostHeat {
    return Object.fromEntries([...this.marks].map(([id, m]) => [id, ghostHeat(m.heat, now - m.at)] as const).filter(([, h]) => h !== 0));
  }
}
