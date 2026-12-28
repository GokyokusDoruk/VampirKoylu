// docs/01 §18 "İsim renkleri" ve oyun sürerken ayrılma
import { describe, expect, it } from "vitest";
import { createGame, makeConfig, nextDeadline, reduce } from "./game.ts";
import { createRng } from "./rng.ts";
import type { GameState, PlayerId, RoleId } from "./types.ts";
import { musicFor, viewFor } from "./view.ts";

type Cast = Record<PlayerId, RoleId>;
const newGame = (cast: Cast, chaos = false, rng = 1) =>
  createGame({
    id: "g",
    playerIds: Object.keys(cast),
    assignment: { roles: cast, lovers: null, rng },
    config: makeConfig({ dayDurationMs: 120_000, nightTurnMaxMs: 30_000, nightTurnMinMs: 20_000, votingMode: "CLOSED", customRoles: null, chaos }),
    now: 0,
  }).state;
const tick = (s: GameState) => reduce(s, { type: "TICK", now: nextDeadline(s)! }).state;
function until(s: GameState, pred: (s: GameState) => boolean): GameState {
  for (let i = 0; i < 400 && !pred(s); i++) s = tick(s);
  if (!pred(s)) throw new Error(JSON.stringify(s.phase));
  return s;
}
const turn = (k: string, round = 1) => (s: GameState) => s.phase.kind === "NIGHT" && s.phase.turn === k && s.phase.stage === "ACT" && s.phase.round === round;
const day = (round: number) => (s: GameState) => s.phase.kind === "DAY" && s.phase.round === round && s.phase.stage === "OPEN";
const pick = (s: GameState, by: string, target: string) => reduce(s, { type: "NIGHT_PICK", by, target, now: s.phaseStartedAt }).state;
const sides = (s: GameState, id: string) => viewFor(s, id)!.me.sides;

const CAST: Cast = { v: "VAMPIR", w: "KURT_ADAM", b: "BUYUCU", p: "POLIS", y: "YEDEK_POLIS", m: "MEDYUM", c: "COBAN", k: "KOYLU", k2: "KOYLU", k3: "KOYLU" };

describe("isim renkleri", () => {
  it("vampir takımı arkadaşını kırmızı, herkesi yeşil görür; köylü hiçbir renk görmez", () => {
    const s = newGame(CAST);
    expect(sides(s, "v")).toEqual({ w: "VAMPIR", b: "KOYLU", p: "KOYLU", y: "KOYLU", m: "KOYLU", c: "KOYLU", k: "KOYLU", k2: "KOYLU", k3: "KOYLU" });
    expect(sides(s, "w").v).toBe("VAMPIR");
    for (const id of ["b", "p", "y", "m", "c", "k"]) expect(sides(s, id)).toEqual({}); // polisler henüz tanışmadı
  });

  it("Polis gördüğü rengi görür: Kurt Adam yeşil kalır, ölünce açıklanan takımıyla kırmızı olur", () => {
    let s = until(pick(until(newGame(CAST), turn("POLIS")), "p", "w"), day(2));
    expect(sides(s, "p")).toEqual({ w: "KOYLU", y: "KOYLU" });
    expect(sides(s, "y")).toEqual({ p: "KOYLU" });
    expect(sides(s, "k")).toEqual({});
    s = reduce(s, { type: "REMOVE_PLAYER", playerId: "w", now: s.phaseStartedAt }).state;
    expect(sides(s, "p").w).toBe("VAMPIR");
  });

  it("büyülenen köylüyü Polis kırmızı görür; doğrusu ona gönderilmez", () => {
    let s = pick(until(newGame(CAST), turn("BUYUCU")), "b", "k");
    s = pick(pick(until(s, turn("VAMPIR")), "v", "k2"), "w", "k2");
    s = until(pick(until(s, turn("POLIS")), "p", "k"), day(2));
    expect(sides(s, "p").k).toBe("VAMPIR");
  });

  it("Medyum konuştuğu ölünün rengini kalıcı görür", () => {
    let s = until(newGame(CAST), day(1));
    s = reduce(s, { type: "REMOVE_PLAYER", playerId: "w", now: s.phaseStartedAt }).state;
    s = until(pick(until(s, turn("MEDYUM")), "m", "w"), day(2));
    expect(sides(s, "m")).toEqual({ w: "VAMPIR" });
  });

  it("Çoban'ın açtığı kişinin rengini herkes görür", () => {
    let s = until(newGame(CAST), day(1));
    for (const by of ["v", "w", "b", "p", "y", "m", "k", "k2"]) if (day(1)(s)) s = reduce(s, { type: "DAY_VOTE", by, target: "c", now: s.phaseStartedAt }).state;
    s = until(s, (x) => x.phase.kind === "DEATH_CHAIN" && x.phase.chain.frame?.kind === "SHEPHERD_PICK");
    s = reduce(s, { type: "SHEPHERD_PICK", by: "c", target: "w", now: s.phaseStartedAt }).state;
    s = until(s, (x) => x.phase.kind === "NIGHT");
    expect(sides(s, "k")).toEqual({ w: "VAMPIR" });
    expect(sides(s, "k2")).toEqual({ w: "VAMPIR" });
  });
});

describe("oyun sürerken ayrılma", () => {
  const BIG: Cast = { ...CAST, a: "AVCI", e: "KUCUK_ENISTE", d: "DUKTUR", f: "FEDAI", h: "KAHVECI", l: "AVUKAT", o: "POSTACI", r: "BERBER", t: "TARIKATCI", g: "KUMARBAZ" };
  for (const chaos of [false, true]) {
    it(`oyuncular rastgele anlarda ayrılsa da oyun takılmadan biter (${chaos ? "kaos" : "sıralı"})`, () => {
      for (let seed = 1; seed <= 60; seed++) {
        const rng = createRng(seed);
        let s = newGame(BIG, chaos, seed);
        for (let i = 0; i < 3000 && s.phase.kind !== "GAME_OVER"; i++) {
          const now = s.phaseStartedAt;
          const alive = s.order.filter((id) => s.players[id]!.alive);
          if (s.phase.kind === "DAY" && s.phase.stage === "OPEN") {
            const target = rng.pick(alive);
            for (const by of alive) {
              const p = viewFor(s, by)!.phase;
              if (by !== target && p.kind === "DAY" && p.canVote && p.defended !== target) s = reduce(s, { type: "DAY_VOTE", by, target, now }).state;
            }
          }
          if (rng.next() < 0.06) {
            // Ölmekte olan ya da seçim sırası gelen de ayrılabilir.
            s = reduce(s, { type: "REMOVE_PLAYER", playerId: rng.pick(alive), now: s.phaseStartedAt }).state;
            if ((s.phase.kind as string) === "GAME_OVER") break;
          }
          s = tick(s);
          for (const id of s.order) viewFor(s, id);
        }
        expect(s.phase.kind, `tohum ${seed}`).toBe("GAME_OVER");
      }
    });
  }
});

describe("beraberlik sesi", () => {
  it("BERABERLİK VAR yazısında değil, sonuç açıklanınca çalar ve sonuna kadar sığar", () => {
    let s = until(newGame(CAST), day(1));
    const votes: [string, string][] = [["v", "k"], ["w", "k"], ["k", "k2"], ["k2", "k3"], ["b", "k2"], ["p", "k3"], ["y", "k3"], ["m", "k2"], ["c", "k"]];
    for (const [by, target] of votes) s = reduce(s, { type: "DAY_VOTE", by, target, now: s.phaseStartedAt }).state;
    const stage = (name: string) => (x: GameState) => x.phase.kind === "VOTE_REVEAL" && x.phase.stage === name;
    s = until(s, stage("VERDICT"));
    expect(s.phase).toMatchObject({ verdict: { tied: ["k", "k2", "k3"] } });
    expect(musicFor(s)).toBeNull();
    s = tick(s);
    expect(["SUSPENSE", "RESULT"]).toContain((s.phase as { stage: string }).stage);
    expect(musicFor(s)?.fx?.cue).toBe("TIE_DRAW");
    expect(nextDeadline(s)! - s.phaseStartedAt).toBeGreaterThanOrEqual(5_600);
  });
});

describe("Yarasa'nın öğrendiği rol", () => {
  for (const chaos of [false, true]) {
    it(`ertesi geceden itibaren bütün vampirlerin gündüz ve gecesinde kalıcı yazar (${chaos ? "kaos" : "sıralı"})`, () => {
      const night = (round: number) => (x: GameState) =>
        chaos ? x.phase.kind === "NIGHT_CHAOS" && x.phase.stage === "ACT" && x.phase.round === round : turn("VAMPIR", round)(x);
      const scout = (s: GameState, victim: string, target: string) => pick(pick(s, "a", victim), "a", target);
      const seen = (s: GameState, id: string) => viewFor(s, id)!.me.scouted;
      let s = until(newGame({ ...CAST, a: "YARASA", k4: "KOYLU", k5: "KOYLU" }, chaos), night(1));
      s = pick(pick(scout(s, "k4", "p"), "v", "k4"), "w", "k4");
      s = until(s, day(2));
      expect(seen(s, "a")).toEqual({ p: "POLIS" });
      for (const id of ["v", "w"]) expect(seen(s, id)).toEqual({}); // ertesi geceye kadar yalnızca Yarasa bilir
      s = until(s, night(2));
      for (const id of ["v", "w", "a"]) expect(seen(s, id)).toEqual({ p: "POLIS" });
      s = pick(pick(scout(s, "k5", "m"), "v", "k5"), "w", "k5");
      s = until(s, day(3));
      expect(seen(s, "v")).toEqual({ p: "POLIS" });
      expect(seen(until(s, night(3)), "v")).toEqual({ p: "POLIS", m: "MEDYUM" });
      for (const id of ["p", "k", "m"]) expect(seen(s, id)).toEqual({});
    });
  }
});
