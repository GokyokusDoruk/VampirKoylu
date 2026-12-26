// docs/01 §13: Kurt Adam, Muhtar, Falcı, Medyum, Dedikoducu, Kaynana
import { describe, expect, it } from "vitest";
import { validateRoleCounts } from "./distribution.ts";
import { createGame, makeConfig, nextDeadline, reduce, shiftGame, upgradeGame } from "./game.ts";
import { publicStatus, viewFor } from "./view.ts";
import { gambleTarget } from "./roles.ts";
import type { GameState, PlayerId, RoleId } from "./types.ts";

const CAST: Record<PlayerId, RoleId> = { v: "VAMPIR", w: "KURT_ADAM", m: "MUHTAR", f: "FALCI", y: "MEDYUM", g: "DEDIKODUCU", n: "KAYNANA", p: "POLIS", b: "BEKCI", a: "AVCI", k: "KOYLU", k2: "KOYLU" };
const newGame = (chaos = false, cast: Record<PlayerId, RoleId> = CAST) =>
  createGame({
    id: "g",
    playerIds: Object.keys(cast),
    assignment: { roles: cast, lovers: null, rng: 1 },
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

  it("ölünce VAMPİR yazar, Kurt Adam olduğu belli olmaz; Avcı onu vurursa yaşar", () => {
    let s = until(newGame(), day(1));
    s = reduce(s, { type: "HUNTER_FIRE", by: "a", now: t(s) }).state;
    s = reduce(s, { type: "TICK", now: nextDeadline(s)! }).state; // "AVCIYDI" ekranı
    s = reduce(s, { type: "HUNTER_TARGET", by: "a", target: "w", now: t(s) }).state;
    s = reduce(s, { type: "TICK", now: nextDeadline(s)! }).state; // 3 sn son sayım
    expect(viewFor(s, "k")!.phase).toMatchObject({ frame: { kind: "ROLE", category: "VAMPIR" } });
    expect(publicStatus(s).w).toEqual({ alive: false, revealed: "VAMPIR" });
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
    expect(nextDeadline(s)! - t(s)).toBeLessThanOrEqual(10_000);
    s = until(s, (x) => x.phase.kind === "NIGHT_CHAOS" && x.phase.stage === "RESULT");
    expect(["g", "n"]).toContain(s.night!.watches.b!.seen);
  });

  it("yeni rollerden önce kaydedilmiş oyun sürer", () => {
    const s = until(newGame(), turn("DEDIKODUCU"));
    const { lastGossip: _a, lastSilence: _b, lastSong: _c, lastCuffs: _d, gambleHits: _e, ...old } = structuredClone(s);
    for (const key of ["guards", "gossips", "silences", "fortuneFirst", "fortunes", "spirits", "songs", "cuffs", "scouts"]) delete (old.night as unknown as Record<string, unknown>)[key];
    expect(until(pick(upgradeGame(old as GameState), "g", "k"), (x) => x.phase.kind === "DAWN").lastGossip).toEqual({ g: "k" });
  });
});

describe("oyunu durdurup sürdürme", () => {
  it("hangi anda durursa dursun kalan süreler ve oyunun gidişi aynı kalır", () => {
    const GAP = 987_654;
    const FULL: Record<PlayerId, RoleId> = { ...CAST, y2: "YARASA", t: "TURKUCU", c: "KELEPCECI", z: "KUMARBAZ", k3: "KOYLU", k4: "KOYLU" };
    for (const [chaos, cast] of [[false, CAST], [true, CAST], [false, FULL], [true, FULL]] as const) {
      let s = newGame(chaos, cast);
      for (let i = 0; i < 400 && s.phase.kind !== "GAME_OVER"; i++) {
        const at = nextDeadline(s)!;
        // Her oyuncu fırsat buldukça ilk seçeneğine dokunur ki tüm sahneler (ölüm zinciri dahil) oluşsun.
        for (const id of s.order) {
          const p = viewFor(s, id)!.phase;
          if ((p.kind === "NIGHT" || p.kind === "NIGHT_CHAOS") && p.myTurn && !p.myTurn.done && p.myTurn.options[0]) s = pick(s, id, p.myTurn.options[0]);
          else if (p.kind === "DAY" && p.bet && !p.bet.night) s = reduce(s, { type: "BET", by: id, target: p.bet.options[0]!, now: t(s) }).state;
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

describe("Yarasa", () => {
  const CAST2: Record<PlayerId, RoleId> = { v: "VAMPIR", y: "YARASA", p: "POLIS", m: "MEDYUM", b: "BEKCI", d: "DUKTUR", k: "KOYLU", k2: "KOYLU", k3: "KOYLU" };
  const start = (chaos = false) => newGame(chaos, CAST2);

  it("önce kurbana oy verir, sonra bir kişinin gerçek rolünü o gece yalnızca kendisi öğrenir", () => {
    let s = until(start(), turn("VAMPIR"));
    s = pick(pick(s, "v", "k"), "y", "k");
    expect(viewFor(s, "y")!.phase).toMatchObject({ myTurn: { done: false, firstPick: "k", result: null } });
    const waiting = (s.phase as { endsAt: number }).endsAt;
    s = pick(s, "y", "p");
    expect((s.phase as { endsAt: number }).endsAt).toBeLessThan(waiting); // ikisi de seçince tur biter
    expect(viewFor(s, "y")!.phase).toMatchObject({ myTurn: { done: true, result: { kind: "SCOUT", target: "p", role: "POLIS" } } });
    expect(JSON.stringify(viewFor(s, "v"))).not.toContain("POLIS");
    s = until(s, turn("DUKTUR"));
    expect(s.night).toMatchObject({ vampireTarget: "k" });
    expect(viewFor(s, "y")!.me.note).toMatchObject({ kind: "SCOUT", target: "p", role: "POLIS" });
  });

  it("öğrendiği rolü ertesi gece bütün vampir takımı görür, başkası görmez", () => {
    const cast: Record<PlayerId, RoleId> = { ...CAST2, w: "KURT_ADAM", y2: "YARASA", k4: "KOYLU", k5: "KOYLU" };
    for (const chaos of [false, true]) {
      const act = (round: number) => (s: GameState) => s.round === round && (chaos ? s.phase.kind === "NIGHT_CHAOS" && s.phase.stage === "ACT" : turn("VAMPIR")(s));
      let s = until(newGame(chaos, cast), act(1));
      for (const by of ["v", "w", "y", "y2"]) s = pick(s, by, "k");
      s = pick(pick(s, "y", "p"), "y2", "p");
      for (const id of ["v", "w"]) expect(viewFor(s, id)!.phase).toMatchObject({ myTurn: { teamIntel: [] } }); // aynı gece henüz görünmez
      s = until(s, act(2));
      for (const id of ["v", "w", "y", "y2"]) expect(viewFor(s, id)!.phase).toMatchObject({ myTurn: { teamIntel: [{ target: "p", role: "POLIS" }] } });
      for (const id of ["d", "k2", "b"]) expect(JSON.stringify(viewFor(s, id))).not.toContain("POLIS");
      s = until(s, act(3)); // bu gece kimseye bakılmadı: eski bilgi kalkar
      expect(viewFor(s, "v")!.phase).toMatchObject({ myTurn: { teamIntel: [] } });
    }
  });

  it("Polis onu vampir görür, Bekçi uğradığını görür, ölünce VAMPİR yazar", () => {
    let s = until(start(), turn("VAMPIR"));
    s = pick(pick(pick(s, "v", "k"), "y", "k"), "y", "k2");
    s = pick(until(s, turn("POLIS")), "p", "y");
    expect(viewFor(s, "p")!.phase).toMatchObject({ myTurn: { result: { result: "VAMPIR" } } });
    s = pick(until(s, turn("BEKCI")), "b", "k2");
    expect(viewFor(s, "b")!.phase).toMatchObject({ myTurn: { result: { seen: "y" } } });
    let d = until(start(), day(1));
    d = until(vote(d, "k", "y"), (x) => x.phase.kind === "DEATH_CHAIN");
    expect(publicStatus(d).y).toEqual({ alive: false, revealed: "VAMPIR" });
  });

  it("kaos gecesinde de iki seçimini yapar", () => {
    let s = until(start(true), (x) => x.phase.kind === "NIGHT_CHAOS" && x.phase.stage === "ACT");
    s = pick(pick(s, "y", "k"), "y", "d");
    expect(viewFor(s, "y")!.phase).toMatchObject({ myTurn: { result: { kind: "SCOUT", role: "DUKTUR" } } });
  });
});

describe("Polis ve Yedek Polis", () => {
  const cast: Record<PlayerId, RoleId> = { v: "VAMPIR", p: "POLIS", r: "YEDEK_POLIS", b: "BEKCI", k: "KOYLU", k2: "KOYLU", k3: "KOYLU" };
  const mates = (s: GameState, id: string) => (viewFor(s, id)!.phase as { policeMates: { id: PlayerId; role: RoleId }[] | null }).policeMates;

  it("Polis turunda birbirini tanır, Polis Yedek Polis'i seçemez, başkası bilmez", () => {
    for (const chaos of [false, true]) {
      const s = until(newGame(chaos, cast), chaos ? (x) => x.phase.kind === "NIGHT_CHAOS" && x.phase.stage === "ACT" : turn("POLIS"));
      expect(mates(s, "p")).toEqual([{ id: "r", role: "YEDEK_POLIS" }]);
      expect(mates(s, "r")).toEqual([{ id: "p", role: "POLIS" }]);
      for (const id of ["v", "b", "k"]) expect(mates(s, id)).toBeNull();
      expect(viewFor(s, "p")!.phase).toMatchObject({ myTurn: { options: ["v", "b", "k", "k2", "k3"].filter((id) => s.players[id]!.alive) } });
      expect(() => pick(s, "p", "r")).toThrow();
    }
    expect(mates(until(newGame(false, cast), turn("BEKCI")), "r")).toBeNull(); // yalnızca kendi turlarında
  });

  it("biri ölünce diğeri onu artık görmez; ölen de kimseyi görmez", () => {
    let s = pick(until(newGame(false, cast), turn("VAMPIR")), "v", "p");
    s = until(s, (x) => x.round === 2 && turn("POLIS")(x));
    expect(mates(s, "r")).toEqual([]);
    expect(mates(s, "p")).toBeNull();
  });
});

describe("Türkücü ve Kelepçeci", () => {
  const CAST3: Record<PlayerId, RoleId> = { v: "VAMPIR", t: "TURKUCU", c: "KELEPCECI", s: "SARHOS", d: "DUKTUR", m: "MUHTAR", k: "KOYLU", k2: "KOYLU", k3: "KOYLU" };
  /** Gece 1: vampir k3'ü öldürür, Türkücü k'yi, Kelepçeci a–b'yi seçer. */
  const toDay2 = (a: string, b: string, drunk?: string) => {
    let s = pick(until(newGame(false, CAST3), turn("VAMPIR")), "v", "k3");
    if (drunk) s = pick(until(s, turn("SARHOS")), "s", drunk);
    s = pick(until(s, turn("TURKUCU")), "t", "k");
    s = pick(until(s, turn("KELEPCECI")), "c", a);
    expect(viewFor(s, "c")!.phase).toMatchObject({ myTurn: { done: false, firstPick: a } });
    return until(pick(s, "c", b), day(2));
  };

  it("etkilenenler ertesi gün gösterilir (kelepçe yalnızca ilgililere), aynı kişiler üst üste seçilemez", () => {
    let s = toDay2("k", "k2");
    for (const id of ["c", "k", "k2"]) expect(viewFor(s, id)!.phase).toMatchObject({ singers: ["k"], cuffs: [["k", "k2"]] });
    // Kelepçelenenleri yalnızca Kelepçeci ve kelepçelenenler bilir.
    for (const id of ["v", "t", "s", "d", "m", "k3"]) expect(viewFor(s, id)!.phase).toMatchObject({ singers: ["k"], cuffs: [] });
    s = until(s, turn("TURKUCU"));
    expect(() => pick(s, "t", "k")).toThrow("seçilemez");
    s = until(s, turn("KELEPCECI"));
    expect(() => pick(s, "c", "k2")).toThrow("seçilemez");
    expect(viewFor(until(s, day(3)), "k")!.phase).toMatchObject({ singers: [], cuffs: [] });
  });

  it("ilk oy veren kelepçelinin oyunu da belirler; birbirlerine oy veremezler", () => {
    let s = toDay2("k", "k2");
    expect(() => vote(s, "k", "k2")).toThrow("Kelepçeli");
    s = vote(s, "k2", "v");
    expect(s.day!.votes).toEqual({ k2: "v", k: "v" });
    expect(viewFor(s, "k")!.phase).toMatchObject({ canVote: false, myVote: "v", votedCount: 2 });
    expect(() => vote(s, "k", "d")).toThrow("zaten");
  });

  it("kelepçeli sarhoşun oyu yine sayılmaz", () => {
    const s = vote(toDay2("k", "k2", "k2"), "k", "v");
    expect(s.day!.votes).toEqual({ k: "v" });
  });

  it("kelepçelilerden biri gece öldüyse kelepçe çözülür", () => {
    const s = vote(toDay2("k", "k3"), "k", "v");
    for (const id of ["c", "k", "k3"]) expect(viewFor(s, id)!.phase).toMatchObject({ cuffs: [] });
    expect(s.day!.votes).toEqual({ k: "v" });
  });
});

describe("Kumarbaz", () => {
  const CAST4: Record<PlayerId, RoleId> = { v: "VAMPIR", v2: "VAMPIR", g: "KUMARBAZ", d: "DUKTUR", k: "KOYLU", k2: "KOYLU", k3: "KOYLU", k4: "KOYLU", k5: "KOYLU" };
  const betting = (round: number) => (s: GameState) => s.phase.kind === "DAY" && s.phase.round === round && s.phase.stage === "BET";
  const bet = (s: GameState, by: string, target: string) => reduce(s, { type: "BET", by, target, now: t(s) }).state;
  const kill = (s: GameState, target: string) => pick(pick(until(s, turn("VAMPIR")), "v", target), "v2", target);

  it("gereken doğru sayısı kişi sayısına göre 2, 3, 4", () => {
    expect([4, 9, 10, 15, 16, 20].map(gambleTarget)).toEqual([2, 2, 3, 3, 4, 4]);
    expect(validateRoleCounts({ VAMPIR: 1, KUMARBAZ: 2, KOYLU: 3 }, 6)).toEqual(["OZEL_ROL_EN_FAZLA_1"]);
  });

  it("herkes aynı kumar ekranını görür; canlı herkes tahmin edince biter", () => {
    let s = until(newGame(false, CAST4), betting(1));
    const body = (id: string) => ({ ...(viewFor(s, id)!.phase as { bet: object }).bet, options: null });
    expect(body("g")).toEqual(body("k"));
    expect(viewFor(s, "k")!.me.gamble).toBeNull();
    expect(viewFor(s, "g")!.me.gamble).toEqual({ hits: 0, need: 2 });
    expect(() => bet(s, "g", "g")).toThrow("seçilemez");
    for (const id of s.order) s = bet(bet(s, id, id === "k" ? "k2" : "k"), id, id === "k3" ? "k4" : "k3");
    expect(() => bet(s, "g", "k")).toThrow("değiştiremezsin");
    expect(nextDeadline(s)! - t(s)).toBe(3_000);
    s = until(s, day(1));
    expect(viewFor(s, "k")!.phase).toMatchObject({ bet: null });
  });

  it("asılanı ve gece öleni bilirse sayısı artar; hedefe ulaşınca oyunu tek başına kazanır", () => {
    let s = bet(bet(until(newGame(false, CAST4), betting(1)), "g", "k"), "g", "k2");
    s = until(vote(until(s, day(1)), "d", "k"), turn("VAMPIR"));
    expect(s.gambleHits).toBe(1);
    s = until(kill(s, "k2"), (x) => x.phase.kind === "GAME_OVER");
    expect(s.phase).toMatchObject({ result: { winner: "KUMARBAZ", winners: ["g"] } });
  });

  it("yanlış tahmin, başkasının doğru tahmini ve ölü Kumarbaz sayılmaz", () => {
    let s = bet(until(newGame(false, CAST4), betting(1)), "k3", "k"); // köylünün tahmini
    s = bet(bet(s, "g", "k4"), "g", "k5");
    s = until(vote(until(s, day(1)), "d", "k"), turn("VAMPIR"));
    expect(s.gambleHits).toBe(0);
    s = until(kill(s, "g"), betting(2)); // Kumarbaz öldü: ekran yine açılır, KÖYLÜ olarak açıklanır
    expect(publicStatus(s).g).toEqual({ alive: false, revealed: "KOYLU" });
    expect(() => bet(s, "g", "k3")).toThrow("Ölüler");
    expect(viewFor(s, "g")!.phase).toMatchObject({ bet: null });
  });

  it("köylüler kazanınca Kumarbaz kazananlar arasında değildir", () => {
    let s = until(newGame(false, { v: "VAMPIR", g: "KUMARBAZ", k: "KOYLU", k2: "KOYLU", k3: "KOYLU" }), day(1));
    s = until(vote(s, "k", "v"), (x) => x.phase.kind === "GAME_OVER");
    expect(s.phase).toMatchObject({ result: { winner: "KOYLU", winners: ["k", "k2", "k3"] } });
  });
});
