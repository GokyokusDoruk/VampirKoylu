// docs/01 §5.2 zincir senaryoları (Z1–Z9) ve §7 kazanma önceliği.
import { describe, expect, it } from "vitest";
import { checkWin, createGame, makeConfig, nextDeadline, reduce } from "./game.ts";
import { viewFor } from "./view.ts";
import type { GameState, PlayerId, RoleId, RoomSettings } from "./types.ts";

const SETTINGS: RoomSettings = { dayDurationMs: 120_000, nightTurnMaxMs: 30_000, nightTurnMinMs: 20_000, votingMode: "CLOSED", customRoles: null };

function newGame(roles: Record<PlayerId, RoleId>) {
  const ids = Object.keys(roles);
  const lovers = ids.filter((id) => roles[id] === "SEVGILI");
  return createGame({
    id: "g",
    playerIds: ids,
    assignment: { roles, lovers: lovers.length === 2 ? [lovers[0]!, lovers[1]!] : null, rng: 1 },
    config: makeConfig(SETTINGS),
    now: 0,
  }).state;
}

function until(state: GameState, pred: (s: GameState) => boolean, max = 300): GameState {
  let s = state;
  for (let i = 0; i < max && !pred(s); i++) {
    const d = nextDeadline(s);
    if (d === null) break;
    s = reduce(s, { type: "TICK", now: d }).state;
  }
  if (!pred(s)) throw new Error(`Koşul sağlanmadı; faz: ${JSON.stringify(s.phase)}`);
  return s;
}

const t = (s: GameState) => s.phaseStartedAt;
const dayOpen = (s: GameState) => s.phase.kind === "DAY" && s.phase.stage === "OPEN";
const revengeOf = (id: string) => (s: GameState) => s.phase.kind === "DEATH_CHAIN" && s.phase.chain.activeRevenge === id;
const alive = (s: GameState) => Object.values(s.players).filter((p) => p.alive).map((p) => p.id).sort();
const ev = (s: GameState, e: Parameters<typeof reduce>[1]) => reduce(s, e).state;

/** Gece 1'de vampir `target`'ı öldürür, sabaha kadar ilerler. */
function nightKill(s: GameState, target: string): GameState {
  s = until(s, (x) => x.phase.kind === "NIGHT" && x.phase.turn === "VAMPIR" && x.phase.stage === "ACT");
  return ev(s, { type: "NIGHT_PICK", by: "v", target, now: t(s) });
}

/** Gündüz herkes `target`'a oy verir (target hariç). */
function lynch(s: GameState, target: string): GameState {
  s = until(s, dayOpen);
  for (const id of s.order) {
    const p = s.players[id]!;
    if (p.alive && id !== target && s.day?.drunk !== id) s = ev(s, { type: "DAY_VOTE", by: id, target, now: t(s) });
  }
  return s;
}

// Geniş kadro: vampirler hızla eşitlenmesin.
const CAST: Record<PlayerId, RoleId> = {
  v: "VAMPIR", e: "KUCUK_ENISTE", a: "AVCI", d: "DUKTUR", p: "POLIS",
  l1: "SEVGILI", l2: "SEVGILI", k1: "KOYLU", k2: "KOYLU", k3: "KOYLU", k4: "KOYLU",
};

describe("ölüm zinciri senaryoları", () => {
  it("Z1: vampir Sevgili'yi öldürür → sabah partner de ölür", () => {
    let s = nightKill(newGame(CAST), "l1");
    s = until(s, (x) => x.phase.kind === "DAY");
    expect(s.players.l1!.death?.cause).toBe("VAMPIR");
    expect(s.players.l2!.death?.cause).toBe("UZUNTU");
  });

  it("Z2: Enişte linç edilir → açıklanır, intikam seçer, hedef ölür, sonra geceye geçilir", () => {
    let s = lynch(newGame(CAST), "e");
    s = until(s, revengeOf("e"));
    expect(viewFor(s, "e")!.phase).toMatchObject({ kind: "DEATH_CHAIN", revenge: { enisteId: "e", amEniste: true } });
    expect(viewFor(s, "k1")!.phase).toMatchObject({ revenge: { enisteId: "e", amEniste: false } });
    expect(() => ev(s, { type: "REVENGE_PICK", by: "k1", target: "v", now: t(s) })).toThrow();
    s = ev(s, { type: "REVENGE_PICK", by: "e", target: "k1", now: t(s) + 3_000 });
    expect(viewFor(s, "k2")!.phase).toMatchObject({ revealing: { playerId: "k1" } });
    s = until(s, (x) => x.phase.kind === "NIGHT");
    expect(s.players.k1!.death?.cause).toBe("INTIKAM");
  });

  it("Z3: Enişte intikamla Sevgili'yi seçer → iki sevgili de ölür", () => {
    let s = lynch(newGame(CAST), "e");
    s = until(s, revengeOf("e"));
    s = ev(s, { type: "REVENGE_PICK", by: "e", target: "l1", now: t(s) });
    s = until(s, (x) => x.phase.kind === "NIGHT");
    expect(s.players.l1!.death?.cause).toBe("INTIKAM");
    expect(s.players.l2!.death?.cause).toBe("UZUNTU");
  });

  it("Z4: Duktur'un koruması intikama karşı işlemez", () => {
    let s = until(newGame(CAST), (x) => x.phase.kind === "NIGHT" && x.phase.turn === "VAMPIR" && x.phase.stage === "ACT");
    s = ev(s, { type: "NIGHT_PICK", by: "v", target: "e", now: t(s) });
    s = until(s, (x) => x.phase.kind === "NIGHT" && x.phase.turn === "DUKTUR" && x.phase.stage === "ACT");
    s = ev(s, { type: "NIGHT_PICK", by: "d", target: "k2", now: t(s) });
    s = until(s, revengeOf("e"));
    s = ev(s, { type: "REVENGE_PICK", by: "e", target: "k2", now: t(s) });
    s = until(s, (x) => x.phase.kind === "DAY");
    expect(s.players.k2!.alive).toBe(false);
  });

  it("Z5: Avcı Enişte'yi vurur → Enişte ve Avcı ölür, sonra Enişte (ölü Avcı'yı değil) canlı birini seçer", () => {
    let s = until(newGame(CAST), dayOpen);
    s = ev(s, { type: "HUNTER_FIRE", by: "a", now: t(s) });
    s = ev(s, { type: "HUNTER_TARGET", by: "a", target: "e", now: t(s) });
    s = until(s, revengeOf("e"));
    expect(s.players.a!.alive).toBe(false);
    const opts = (viewFor(s, "e")!.phase as { revenge: { options: string[] } }).revenge.options;
    expect(opts).not.toContain("a");
    expect(opts).not.toContain("e");
    s = ev(s, { type: "REVENGE_PICK", by: "e", target: "k3", now: t(s) });
    s = until(s, dayOpen);
    expect(alive(s)).not.toContain("k3");
  });

  it("Z6: Avcı Sevgili'yi vurur → Sevgili, Avcı ve partner ölür", () => {
    let s = until(newGame(CAST), dayOpen);
    s = ev(s, { type: "HUNTER_FIRE", by: "a", now: t(s) });
    s = ev(s, { type: "HUNTER_TARGET", by: "a", target: "l2", now: t(s) });
    s = until(s, dayOpen);
    expect(["a", "l1", "l2"].map((id) => s.players[id]!.alive)).toEqual([false, false, false]);
  });

  it("Z7: gece ölen Enişte son vampiri götürürse köylüler kazanır (ara adımdaki eşitlik sayılmaz)", () => {
    // v + e + 2 köylü: vampir e'yi öldürünce ara adımda 1 vampir / 2 köylü; intikam v'yi alır.
    let s = nightKill(newGame({ v: "VAMPIR", e: "KUCUK_ENISTE", k1: "KOYLU", k2: "KOYLU" }), "e");
    s = until(s, revengeOf("e"));
    s = ev(s, { type: "REVENGE_PICK", by: "e", target: "v", now: t(s) });
    s = until(s, (x) => x.phase.kind === "GAME_OVER");
    expect(s.phase).toMatchObject({ result: { winner: "KOYLU" } });
  });

  it("Z7b: intikam beklenirken vampir eşitliği oluşsa bile oyun hemen bitmez", () => {
    // v + e + k: vampir e'yi öldürünce 1 vampir / 1 köylü (eşit) ama önce intikam sorulur.
    let s = nightKill(newGame({ v: "VAMPIR", e: "KUCUK_ENISTE", k: "KOYLU", d: "DUKTUR" }), "e");
    s = until(s, revengeOf("e"));
    expect(s.phase.kind).toBe("DEATH_CHAIN");
  });

  it("Z8: Enişte süre içinde seçmezse kimse ölmez (S5)", () => {
    let s = lynch(newGame(CAST), "e");
    s = until(s, revengeOf("e"));
    const before = alive(s);
    s = until(s, (x) => x.phase.kind === "NIGHT");
    expect(alive(s)).toEqual(before);
  });

  it("Z9: zincir sonunda herkes ölürse berabere", () => {
    // Kalan v, a, e: Avcı Enişte'yi vurur (ikisi de ölür), Enişte intikamla son vampiri götürür → kimse kalmaz.
    let s = until(newGame({ v: "VAMPIR", a: "AVCI", e: "KUCUK_ENISTE", k: "KOYLU" }), dayOpen);
    s = ev(s, { type: "REMOVE_PLAYER", playerId: "k", now: t(s) });
    s = ev(s, { type: "HUNTER_FIRE", by: "a", now: t(s) });
    s = ev(s, { type: "HUNTER_TARGET", by: "a", target: "e", now: t(s) });
    s = until(s, revengeOf("e"));
    s = ev(s, { type: "REVENGE_PICK", by: "e", target: "v", now: t(s) });
    s = until(s, (x) => x.phase.kind === "GAME_OVER");
    expect(s.phase).toMatchObject({ result: { winner: "BERABERE", winners: [] } });
  });

  it("oyundan çıkarılan Enişte intikam alamaz (S9) ama Sevgili zinciri işler", () => {
    let s = until(newGame({ ...CAST, e: "KUCUK_ENISTE" }), dayOpen);
    s = ev(s, { type: "REMOVE_PLAYER", playerId: "e", now: t(s) });
    expect(s.phase.kind).toBe("DAY");
    s = ev(s, { type: "REMOVE_PLAYER", playerId: "l1", now: t(s) });
    expect(s.players.l2!.alive).toBe(false);
  });
});

describe("kazanma önceliği (docs/01 §7)", () => {
  const game = (alivePlayers: Record<PlayerId, RoleId>, dead: Record<PlayerId, RoleId> = {}) => {
    const s = newGame({ ...alivePlayers, ...dead });
    for (const id of Object.keys(dead)) s.players[id]!.alive = false;
    return s;
  };

  it("herkes ölüyse berabere", () => {
    expect(checkWin(game({}, { v: "VAMPIR", k: "KOYLU", d: "DUKTUR", p: "POLIS" }), 0)?.winner).toBe("BERABERE");
  });

  it("Sevgililer eşiğe ulaşınca vampir eşitliğinden önce kazanır", () => {
    // 4 kişilik başlangıç → eşik 3. Kalan: v, l1, l2 → vampir 1 < 2 ama Sevgililer önce.
    const s = game({ v: "VAMPIR", l1: "SEVGILI", l2: "SEVGILI" }, { k: "KOYLU" });
    expect(checkWin(s, 0)).toMatchObject({ winner: "SEVGILILER", winners: ["l1", "l2"] });
  });

  it("son vampir ölürken eşik de sağlanırsa Sevgililer kazanır", () => {
    const s = game({ l1: "SEVGILI", l2: "SEVGILI", k: "KOYLU" }, { v: "VAMPIR" });
    expect(checkWin(s, 0)?.winner).toBe("SEVGILILER");
  });

  it("eşik sağlanmadıysa vampirsiz köy kazanır ve Sevgililer de kazananlardadır", () => {
    const s = game({ l1: "SEVGILI", l2: "SEVGILI", k: "KOYLU", d: "DUKTUR", p: "POLIS" }, { v: "VAMPIR", x: "KOYLU", y: "KOYLU" });
    const r = checkWin(s, 0)!;
    expect(r.winner).toBe("KOYLU");
    expect(r.winners).toEqual(expect.arrayContaining(["l1", "l2"]));
  });

  it("vampirler sayıca eşitlenince kazanır; Polis öldüyse seerDied", () => {
    const s = game({ v: "VAMPIR", k: "KOYLU" }, { p: "POLIS", d: "DUKTUR" });
    expect(checkWin(s, 0)).toMatchObject({ winner: "VAMPIR", seerDied: true });
  });
});
