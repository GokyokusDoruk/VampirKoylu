// docs/01 §13: Kurt Adam, Muhtar, Falcı, Medyum, Dedikoducu, Kaynana
import { describe, expect, it } from "vitest";
import { createGame, makeConfig, nextDeadline, reduce, shiftGame, upgradeGame } from "./game.ts";
import { viewFor } from "./view.ts";
import type { GameState, PlayerId, RoleId } from "./types.ts";

const CAST: Record<PlayerId, RoleId> = { v: "VAMPIR", w: "KURT_ADAM", m: "MUHTAR", f: "FALCI", y: "MEDYUM", g: "DEDIKODUCU", n: "KAYNANA", p: "POLIS", b: "BEKCI", a: "AVCI", k: "KOYLU", k2: "KOYLU" };
const newGame = (chaos = false) =>
  createGame({
    id: "g",
    playerIds: Object.keys(CAST),
    assignment: { roles: CAST, lovers: null, rng: 1 },
    config: makeConfig({ dayDurationMs: 120_000, nightTurnMaxMs: 30_000, nightTurnMinMs: 20_000, votingMode: "CLOSED", customRoles: null, chaos }),
    now: 0,
  }).state;

function until(state: GameState, pred: (s: GameState) => boolean): GameState {
  let s = state;
  for (let i = 0; i < 300 && !pred(s); i++) s = reduce(s, { type: "TICK", now: nextDeadline(s)! }).state;
  if (!pred(s)) throw new Error(JSON.stringify(s.phase));
  return s;
}
const t = (s: GameState) => s.phaseStartedAt;
const pick = (s: GameState, by: string, target: string) => reduce(s, { type: "NIGHT_PICK", by, target, now: t(s) }).state;
const vote = (s: GameState, by: string, target: string) => reduce(s, { type: "DAY_VOTE", by, target, now: t(s) }).state;
const turn = (k: string) => (s: GameState) => s.phase.kind === "NIGHT" && s.phase.turn === k && s.phase.stage === "ACT";
const day = (round: number) => (s: GameState) => s.phase.kind === "DAY" && s.phase.round === round && s.phase.stage === "OPEN";
const result = (s: GameState) => until(s, (x) => x.phase.kind === "VOTE_REVEAL" && ["SUSPENSE", "RESULT"].includes(x.phase.stage)).phase;

describe("Kurt Adam", () => {
  it("vampirlerle tanışır, birlikte avlanır, hedef alınamaz; Polis onu köylü görür", () => {
    let s = until(newGame(), (x) => x.phase.kind === "SETUP" && x.phase.step === "VAMPIRES_LOOK");
    expect(viewFor(s, "w")!.phase).toMatchObject({ reveal: ["v"] });
    expect(viewFor(s, "v")!.phase).toMatchObject({ reveal: ["w"] });
    s = until(s, turn("VAMPIR"));
    expect(() => pick(s, "v", "w")).toThrow("seçilemez");
    s = pick(pick(s, "v", "k"), "w", "k");
    s = pick(until(s, turn("POLIS")), "p", "w");
    expect(viewFor(s, "p")!.phase).toMatchObject({ myTurn: { result: { result: "KOYLU" } } });
  });

  it("ölünce KURT ADAM yazar; Avcı onu vurursa yaşar", () => {
    let s = until(newGame(), day(1));
    s = reduce(s, { type: "HUNTER_FIRE", by: "a", now: t(s) }).state;
    s = reduce(s, { type: "HUNTER_TARGET", by: "a", target: "w", now: t(s) }).state;
    expect(viewFor(s, "k")!.phase).toMatchObject({ frame: { kind: "ROLE", category: "KURT_ADAM" } });
    s = until(s, day(1));
    expect(s.players.a!.alive).toBe(true);
  });
});

describe("Muhtar", () => {
  it("oyu 2 sayılır ama hiçbir ekranda 2 görünmez", () => {
    let s = until(newGame(), day(1));
    s = vote(vote(s, "m", "v"), "k", "p");
    for (const id of ["k2", "m"]) expect(viewFor(s, id)!.phase).toMatchObject({ tally: { v: 1, p: 1 }, votedCount: 2 });
    s = until(s, (x) => x.phase.kind === "VOTE_REVEAL" && x.phase.stage === "SUSPENSE");
    expect(s.phase).toMatchObject({ result: { kind: "ELIMINATED", target: "v", counts: { v: 2, p: 1 } } });
    expect(viewFor(s, "k2")!.phase).toMatchObject({ result: { target: "v", counts: {} } });
    const open = { ...s, config: { ...s.config, votingMode: "OPEN" as const } };
    expect(viewFor(open, "k2")!.phase).toMatchObject({ result: { target: "v", counts: { v: 1, p: 1 } } });
  });
});

describe("oylama kararı", () => {
  const verdict = (votes: [string, string][]) => {
    let s = until(newGame(), day(1));
    for (const [by, to] of votes) s = vote(s, by, to);
    s = until(s, (x) => x.phase.kind === "VOTE_REVEAL" && x.phase.stage === "VERDICT");
    const view = viewFor(s, "k2")!.phase;
    expect(view).toMatchObject({ result: { kind: "NO_VOTES" } }); // ölecek kişi henüz gönderilmez
    return { verdict: (view as { verdict: unknown }).verdict, end: result(s) };
  };

  it("gerçek beraberlikte eşit çıkanlar yazılır", () => {
    const r = verdict([["k", "v"], ["k2", "p"]]);
    expect(r.verdict).toEqual({ tied: ["v", "p"], muhtar: null });
    expect(r.end).toMatchObject({ verdict: r.verdict, result: { kind: "ELIMINATED", drawn: true } });
    expect(verdict([["k", "v"], ["k2", "__SKIP__"]]).verdict).toEqual({ tied: ["v", "__SKIP__"], muhtar: null });
  });

  it("ekranda eşitken Muhtar'ın oyu ayırdıysa beraberliği o bozmuştur", () => {
    const r = verdict([["m", "v"], ["k", "p"]]);
    expect(r.verdict).toEqual({ tied: [], muhtar: "BROKE_TIE" });
    expect(r.end).toMatchObject({ result: { kind: "ELIMINATED", target: "v" } });
  });

  it("fark ekranda da görünüyorsa Muhtar'dan söz edilmez", () => {
    expect(verdict([["k", "v"], ["k2", "v"], ["p", "g"]]).verdict).toEqual({ tied: [], muhtar: null });
    expect(verdict([["m", "v"], ["k", "v"], ["p", "g"]]).verdict).toEqual({ tied: [], muhtar: null });
  });

  it("ekranda fark varken Muhtar eşitlediyse bu yazılır", () => {
    expect(verdict([["m", "v"], ["k", "p"], ["k2", "p"]]).verdict).toEqual({ tied: ["v", "p"], muhtar: "MADE_TIE" });
  });

  it("hiç oy yoksa karar ekranı atlanır", () => {
    expect(result(until(newGame(), day(1)))).toMatchObject({ stage: "RESULT", verdict: null, result: { kind: "NO_VOTES" } });
  });
});

describe("Falcı", () => {
  it("iki kişi seçer ve gerçek takıma göre aynı mı öğrenir (Kurt Adam vampirle aynı)", () => {
    let s = until(newGame(), turn("FALCI"));
    s = pick(s, "f", "w");
    expect(viewFor(s, "f")!.phase).toMatchObject({ myTurn: { firstPick: "w", done: false, result: null } });
    expect(() => pick(s, "f", "w")).toThrow("seçilemez");
    expect(viewFor(pick(s, "f", "v"), "f")!.phase).toMatchObject({ myTurn: { done: true, result: { kind: "FORTUNE", targets: ["w", "v"], same: true } } });
    expect(viewFor(pick(s, "f", "k"), "f")!.phase).toMatchObject({ myTurn: { result: { same: false } } });
    expect(viewFor(pick(s, "f", "k"), "k")!.phase).toMatchObject({ myTurn: null });
  });
});

describe("Fedai", () => {
  const cast = { v: "VAMPIR", d: "DUKTUR", f: "FEDAI", b: "BEKCI", k: "KOYLU", k2: "KOYLU" } as const;
  const night = (attack: string, protect: string | null, guard: string | null) => {
    let s = createGame({
      id: "g",
      playerIds: Object.keys(cast),
      assignment: { roles: cast, lovers: null, rng: 1 },
      config: makeConfig({ dayDurationMs: 120_000, nightTurnMaxMs: 30_000, nightTurnMinMs: 20_000, votingMode: "CLOSED", customRoles: null, chaos: false }),
      now: 0,
    }).state;
    s = pick(until(s, turn("VAMPIR")), "v", attack);
    if (protect) s = pick(until(s, turn("DUKTUR")), "d", protect);
    s = until(s, turn("FEDAI"));
    expect(() => pick(s, "f", "f")).toThrow("seçilemez");
    if (guard) s = pick(s, "f", guard);
    s = until(s, (x) => x.phase.kind === "DAWN");
    const p = s.phase as Extract<GameState["phase"], { kind: "DAWN" }>;
    return { dead: p.deaths.map((x) => x.playerId), saved: p.doctorSaved, note: s.notes?.f };
  };

  it("koruduğu kişiye saldırılırsa onun yerine ölür", () => {
    expect(night("k", null, "k")).toEqual({ dead: ["f"], saved: false, note: { kind: "SACRIFICE", round: 1, target: "k" } });
    expect(night("k", null, "k2")).toMatchObject({ dead: ["k"], note: undefined });
    expect(night("f", null, "k")).toMatchObject({ dead: ["f"] });
  });

  it("Duktur hedefi ya da Fedai'yi koruduysa kimse ölmez", () => {
    expect(night("k", "k", "k")).toMatchObject({ dead: [], saved: true, note: undefined });
    expect(night("k", "f", "k")).toMatchObject({ dead: [], saved: true });
  });
});

describe("Medyum", () => {
  it("ölen yokken turu kısa sürer; ölenin gerçek rolünü öğrenir", () => {
    let s = until(newGame(), turn("MEDYUM"));
    expect(viewFor(s, "y")!.phase).toMatchObject({ myTurn: { options: [] } });
    expect(nextDeadline(s)! - t(s)).toBeLessThanOrEqual(12_000);
    s = until(newGame(), day(1));
    for (const id of ["k", "k2"]) s = vote(s, id, "p");
    s = until(s, turn("MEDYUM"));
    expect(viewFor(s, "k")!.phase).toMatchObject({ myTurn: null });
    expect(() => pick(s, "y", "k")).toThrow("seçilemez");
    s = pick(s, "y", "p");
    expect(viewFor(s, "y")!).toMatchObject({ phase: { myTurn: { result: { kind: "SPIRIT", target: "p", role: "POLIS" } } }, me: { note: { kind: "SPIRIT" } } });
  });
});

describe("Dedikoducu ve Kaynana", () => {
  const toDay2 = () => {
    let s = until(newGame(), turn("VAMPIR"));
    s = pick(pick(s, "v", "k2"), "w", "k2");
    s = pick(until(s, turn("DEDIKODUCU")), "g", "k");
    s = pick(until(s, turn("KAYNANA")), "n", "m");
    return until(s, day(2));
  };

  it("dedikodu 1 oy ekler ama tek başına kimseyi astırmaz; susturulan oy verebilir", () => {
    const s = toDay2();
    expect(viewFor(s, "b")!.phase).toMatchObject({ gossiped: ["k"], silenced: ["m"], tally: { k: 1 }, votedCount: 0 });
    expect(result(s)).toMatchObject({ result: { kind: "NO_VOTES" } });
    const voted = vote(vote(s, "b", "k"), "p", "v");
    expect(result(voted)).toMatchObject({ result: { kind: "ELIMINATED", target: "k", counts: { k: 2, v: 1 } } });
    expect(() => vote(s, "m", "v")).not.toThrow();
  });

  it("üst üste aynı kişi seçilemez; etki tek gün sürer", () => {
    let s = until(toDay2(), turn("DEDIKODUCU"));
    expect(() => pick(s, "g", "k")).toThrow("seçilemez");
    s = until(s, turn("KAYNANA"));
    expect(() => pick(s, "n", "m")).toThrow("seçilemez");
    s = until(s, (x) => day(3)(x) || x.phase.kind === "GAME_OVER");
    if (s.phase.kind === "DAY") expect(viewFor(s, "b")!.phase).toMatchObject({ gossiped: [], silenced: [] });
  });
});

describe("yeni roller: kaos ve Bekçi", () => {
  it("kaosta herkes seçince biter; ölen yoksa Medyum beklenmez", () => {
    let s = until(newGame(true), (x) => x.phase.kind === "NIGHT_CHAOS" && x.phase.stage === "ACT");
    for (const [by, to] of [["v", "k"], ["w", "k"], ["p", "v"], ["f", "v"], ["f", "k"], ["g", "a"], ["n", "a"], ["b", "a"]] as const) s = pick(s, by, to);
    expect(nextDeadline(s)! - t(s)).toBeLessThanOrEqual(8_000);
    s = until(s, (x) => x.phase.kind === "NIGHT_CHAOS" && x.phase.stage === "RESULT");
    expect(["g", "n"]).toContain(s.night!.watches.b!.seen);
  });

  it("yeni rollerden önce kaydedilmiş oyun sürer", () => {
    const s = until(newGame(), turn("DEDIKODUCU"));
    const { lastGossip: _a, lastSilence: _b, ...old } = structuredClone(s);
    for (const key of ["guards", "gossips", "silences", "fortuneFirst", "fortunes", "spirits"]) delete (old.night as unknown as Record<string, unknown>)[key];
    expect(until(pick(upgradeGame(old as GameState), "g", "k"), (x) => x.phase.kind === "DAWN").lastGossip).toEqual({ g: "k" });
  });
});

describe("oyunu durdurup sürdürme", () => {
  it("hangi anda durursa dursun kalan süreler ve oyunun gidişi aynı kalır", () => {
    const GAP = 987_654;
    for (const chaos of [false, true]) {
      let s = newGame(chaos);
      for (let i = 0; i < 400 && s.phase.kind !== "GAME_OVER"; i++) {
        const at = nextDeadline(s)!;
        // Her oyuncu fırsat buldukça ilk seçeneğine dokunur ki tüm sahneler (ölüm zinciri dahil) oluşsun.
        for (const id of s.order) {
          const p = viewFor(s, id)!.phase;
          if ((p.kind === "NIGHT" || p.kind === "NIGHT_CHAOS") && p.myTurn && !p.myTurn.done && p.myTurn.options[0]) s = pick(s, id, p.myTurn.options[0]);
          else if (p.kind === "DAY" && p.canVote && !p.myVote) s = vote(s, id, s.order.find((x) => x !== id && s.players[x]!.alive)!);
        }
        const next = reduce(s, { type: "TICK", now: Math.max(at, nextDeadline(s)!) }).state;
        const later = reduce(shiftGame(s, GAP), { type: "TICK", now: Math.max(at, nextDeadline(s)!) + GAP }).state;
        expect(later).toEqual(shiftGame(next, GAP));
        expect(nextDeadline(shiftGame(next, GAP)) ?? 0).toBe(nextDeadline(next) === null ? 0 : nextDeadline(next)! + GAP);
        s = next;
      }
      expect(s.phase.kind).toBe("GAME_OVER");
    }
  });
});
