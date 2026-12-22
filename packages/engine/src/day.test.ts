import { describe, expect, it } from "vitest";
import { createGame, makeConfig, nextDeadline, reduce } from "./game.ts";
import { musicFor, publicStatus, viewFor } from "./view.ts";
import type { GameState, PlayerId, RoleId, RoomSettings } from "./types.ts";

const base: RoomSettings = { dayDurationMs: 120_000, nightTurnMaxMs: 30_000, nightTurnMinMs: 20_000, votingMode: "CLOSED", customRoles: null };

function newGame(roles: Record<PlayerId, RoleId>, settings: Partial<RoomSettings> = {}) {
  const ids = Object.keys(roles);
  const lovers = ids.filter((id) => roles[id] === "SEVGILI");
  return createGame({
    id: "g",
    playerIds: ids,
    assignment: { roles, lovers: lovers.length === 2 ? [lovers[0]!, lovers[1]!] : null, rng: 1 },
    config: makeConfig({ ...base, ...settings }),
    now: 0,
  }).state;
}

function until(state: GameState, pred: (s: GameState) => boolean, max = 200): GameState {
  let s = state;
  for (let i = 0; i < max && !pred(s); i++) {
    const d = nextDeadline(s);
    if (d === null) break;
    s = reduce(s, { type: "TICK", now: d }).state;
  }
  if (!pred(s)) throw new Error(`Koşul sağlanmadı; faz: ${JSON.stringify(s.phase)}`);
  return s;
}

const dayOpen = (round = 1) => (s: GameState) => s.phase.kind === "DAY" && s.phase.round === round && s.phase.stage === "OPEN";
const t = (s: GameState) => s.phaseStartedAt;
const vote = (s: GameState, by: string, target: string, now = t(s)) => reduce(s, { type: "DAY_VOTE", by, target, now }).state;

// 8 kişi: vampir azınlıkta kalsın diye kalabalık.
const ROLES8: Record<PlayerId, RoleId> = { v: "VAMPIR", w: "VAMPIR", a: "AVCI", d: "DUKTUR", p: "POLIS", k1: "KOYLU", k2: "KOYLU", k3: "KOYLU" };

describe("gündüz oylaması", () => {
  it("en çok oyu alan tek kişi gerilim adımından sonra ölür ve rolü açıklanır", () => {
    let s = until(newGame(ROLES8), dayOpen());
    s = vote(s, "a", "v");
    s = vote(s, "d", "v");
    s = vote(s, "k1", "k2");
    s = until(s, (x) => x.phase.kind === "VOTE_REVEAL");
    expect(s.phase).toMatchObject({ stage: "CLOSED" });
    expect(viewFor(s, "k1")!.phase).toMatchObject({ result: { kind: "NO_VOTES" } }); // sonuç henüz sızmaz
    s = until(s, (x) => x.phase.kind === "VOTE_REVEAL" && ["SUSPENSE", "RESULT"].includes(x.phase.stage));
    expect(s.phase).toMatchObject({ stage: "SUSPENSE", result: { kind: "ELIMINATED", target: "v" } });
    expect(musicFor(s)).toMatchObject({ bed: null, fx: { cue: "DOCTOR_THEME", loop: false, maxMs: 6_000 } });
    expect(s.players.v!.alive).toBe(true); // gerilim sürerken henüz ölmedi
    s = until(s, (x) => x.phase.kind === "DEATH_CHAIN");
    // Linçte "Öldürülen oyuncu" gerilim adımında gösterildi; zincir "…" ile başlar.
    const frames: unknown[] = [];
    while (s.phase.kind === "DEATH_CHAIN") {
      frames.push(s.phase.chain.frame);
      s = reduce(s, { type: "TICK", now: nextDeadline(s)! }).state;
    }
    expect(frames).toEqual([
      { kind: "ROLE", playerId: "v", category: "VAMPIR", intro: false },
      expect.objectContaining({ kind: "FAREWELL", playerIds: ["v"], vampiresLeft: 1 }),
    ]);
    s = until(s, (x) => x.phase.kind === "NIGHT");
    expect(s.players.v!.death?.cause).toBe("LINC");
  });

  it("eşitlikte eşit oyu alanlar arasından biri kurayla seçilir ve ölür", () => {
    let s = until(newGame(ROLES8), dayOpen());
    s = vote(s, "a", "v");
    s = vote(s, "d", "k1");
    s = until(s, (x) => x.phase.kind === "VOTE_REVEAL" && ["SUSPENSE", "RESULT"].includes(x.phase.stage));
    expect(s.phase).toMatchObject({ stage: "SUSPENSE", result: { kind: "ELIMINATED", drawn: true } });
    const target = (s.phase as { result: { target: string } }).result.target;
    expect(["v", "k1"]).toContain(target);
    s = until(s, (x) => x.phase.kind === "NIGHT");
    expect(s.players[target]!.alive).toBe(false);
  });

  it("eşitlikte kura herkese eşit şans verir", () => {
    const hits: Record<string, number> = { v: 0, k1: 0 };
    for (let i = 0; i < 200; i++) {
      let s = until({ ...newGame(ROLES8), rng: i * 7919 + 1 }, dayOpen());
      s = vote(s, "a", "v");
      s = vote(s, "d", "k1");
      s = until(s, (x) => x.phase.kind === "VOTE_REVEAL" && ["SUSPENSE", "RESULT"].includes(x.phase.stage));
      hits[(s.phase as { result: { target: string } }).result.target]!++;
    }
    expect(hits.v!).toBeGreaterThan(60);
    expect(hits.k1!).toBeGreaterThan(60);
  });

  it("oy geri alınamaz, kendine oy verilemez, ölüler oy veremez", () => {
    let s = until(newGame(ROLES8), dayOpen());
    expect(() => vote(s, "a", "a")).toThrow();
    s = vote(s, "a", "v");
    expect(() => vote(s, "a", "w")).toThrow("geri alınamaz");
    s = reduce(s, { type: "REMOVE_PLAYER", playerId: "k3", now: t(s) }).state;
    expect(() => vote(s, "k3", "v")).toThrow("Ölüler");
  });

  it("herkes oy verince sayaç 3 saniyeye iner", () => {
    let s = until(newGame({ v: "VAMPIR", d: "DUKTUR", p: "POLIS", k: "KOYLU" }), dayOpen());
    const now = t(s) + 5_000;
    s = vote(s, "v", "k", now);
    s = vote(s, "d", "k", now);
    s = vote(s, "p", "v", now);
    expect(viewFor(s, "p")!.phase).toMatchObject({ lastCall: false });
    s = vote(s, "k", "v", now);
    expect(s.phase).toMatchObject({ kind: "DAY", endsAt: now + 3_000 });
    expect(viewFor(s, "p")!.phase).toMatchObject({ lastCall: true, votedCount: 4, eligibleCount: 4 });
  });

  it("oy vermeyen varken son 10 saniyede uyarı çıkar; süre bitince oy vermeyen çekimser sayılır", () => {
    let s = until(newGame(ROLES8), dayOpen());
    const end = (s.phase as { endsAt: number }).endsAt;
    s = vote(s, "a", "v");
    expect(nextDeadline(s)).toBe(end - 10_000);
    s = reduce(s, { type: "TICK", now: end - 10_000 }).state;
    expect(viewFor(s, "k1")!.phase).toMatchObject({ kind: "DAY", lastCall: true, canVote: true });
    s = until(s, (x) => x.phase.kind === "VOTE_REVEAL");
    expect(s.phase).toMatchObject({ result: { kind: "ELIMINATED", target: "v" } });
  });

  it("sarhoş oyuncu oy veremez ve oy verebilecekler sayılmaz", () => {
    let s = until(newGame({ ...ROLES8, k3: "SARHOS" }), (x) => x.phase.kind === "NIGHT" && x.phase.turn === "VAMPIR" && x.phase.stage === "ACT");
    s = reduce(s, { type: "NIGHT_PICK", by: "v", target: "k2", now: t(s) }).state; // rastgele kurban sarhoşu öldürmesin
    s = until(s, (x) => x.phase.kind === "NIGHT" && x.phase.turn === "SARHOS" && x.phase.stage === "ACT");
    s = reduce(s, { type: "NIGHT_PICK", by: "k3", target: "k1", now: t(s) }).state;
    s = until(s, dayOpen(2));
    expect(viewFor(s, "k1")!.phase).toMatchObject({ drunk: true, canVote: false, eligibleCount: 6 }); // 8 kişi − ölen k2 − sarhoş k1
    expect(() => vote(s, "k1", "v")).toThrow("Sarhoş");
  });

  it("açık oylamada oylar görünür, kapalıda görünmez (sonuç sayıları dahil)", () => {
    let open = until(newGame(ROLES8, { votingMode: "OPEN" }), dayOpen());
    open = vote(open, "a", "v");
    expect(viewFor(open, "k1")!.phase).toMatchObject({ votes: { a: "v" } });
    let closed = until(newGame(ROLES8), dayOpen());
    closed = vote(closed, "a", "v");
    expect(viewFor(closed, "k1")!.phase).toMatchObject({ votes: null, votedCount: 1 });
    closed = vote(closed, "d", "k1");
    closed = until(closed, (x) => x.phase.kind === "VOTE_REVEAL" && ["SUSPENSE", "RESULT"].includes(x.phase.stage));
    expect(viewFor(closed, "k1")!.phase).toMatchObject({ result: { kind: "ELIMINATED", drawn: true, counts: {} } });
  });
});

describe("sonuç kesinleşince oylama erken biter", () => {
  const left = (s: GameState) => (s.phase as { endsAt: number }).endsAt - t(s);
  const cast = (roles: Record<PlayerId, RoleId>, votes: [string, string][]) =>
    votes.reduce((s, [by, target]) => vote(s, by, target), until(newGame(roles), dayOpen()));

  it("kalan oylar farkı kapatamıyorsa 3 sn sayılır; beraberlik ihtimali varsa beklenir", () => {
    let s = cast(ROLES8, [["a", "v"], ["d", "v"], ["p", "v"], ["k1", "v"]]); // 4–0, 4 oy kaldı: eşitlenebilir
    expect(left(s)).toBe(120_000);
    expect(viewFor(s, "k2")!.phase).toMatchObject({ decided: false });
    s = vote(s, "k2", "v"); // 5–0, 3 oy kaldı
    expect(left(s)).toBe(3_000);
    expect(viewFor(s, "k3")!.phase).toMatchObject({ decided: true, canVote: true });
    s = until(s, (x) => x.phase.kind === "VOTE_REVEAL");
    expect(s.phase).toMatchObject({ result: { kind: "ELIMINATED", target: "v" } });
  });

  it("'Kimse ölmesin' kesinleşince de biter", () => {
    expect(left(cast(ROLES8, ["a", "d", "p", "k1", "k2"].map((id) => [id, "__SKIP__"])))).toBe(3_000);
  });

  it("Muhtar varken bir oy pay bırakılır: kime oy verdiği bitişten anlaşılmaz", () => {
    const M: Record<PlayerId, RoleId> = { ...ROLES8, d: "MUHTAR", k4: "KOYLU" };
    const others: [string, string][] = [["a", "v"], ["p", "v"], ["k1", "v"], ["k2", "v"]];
    expect(left(cast({ ...M, d: "DUKTUR" }, [...others, ["d", "v"]]))).toBe(3_000); // Muhtar yoksa 5–0, 4 oy kala kesin
    // 5–0, 4 oy kaldı: Muhtar oy vermiş olsun olmasın aynı anda biter.
    expect(left(cast(M, [...others, ["d", "v"]]))).toBe(120_000);
    expect(left(cast(M, [...others, ["k3", "v"]]))).toBe(120_000);
    expect(left(cast(M, [...others, ["d", "v"], ["k3", "v"]]))).toBe(3_000);
    expect(left(cast(M, [...others, ["w", "v"], ["k3", "v"]]))).toBe(3_000);
  });
});

describe("Avcı", () => {
  const fire = (s: GameState) => reduce(s, { type: "HUNTER_FIRE", by: "a", now: t(s) + 30_000 }).state;
  const aim = (s: GameState) => {
    const f = fire(s);
    return reduce(f, { type: "TICK", now: nextDeadline(f)! }).state;
  };
  const shoot = (s: GameState, target: string) => reduce(s, { type: "HUNTER_TARGET", by: "a", target, now: t(s) + 2_000 }).state;
  const left = (s: GameState) => (s.phase as { endsAt: number }).endsAt - t(s);

  it("önce Avcı olduğu herkese açıklanır, sonra hedef seçer", () => {
    let s = fire(until(newGame(ROLES8), dayOpen()));
    expect(viewFor(s, "k1")!.phase).toMatchObject({ kind: "HUNTER_AIM", stage: "REVEAL", hunterId: "a" });
    expect(() => shoot(s, "v")).toThrow("nişan");
    s = reduce(s, { type: "TICK", now: nextDeadline(s)! }).state;
    expect(viewFor(s, "a")!.phase).toMatchObject({ stage: "AIM", amHunter: true });
    expect(publicStatus(s).a).toEqual({ alive: true, revealed: "AVCI" });
  });

  it("nişan için 20 sn vardır; hedefi seçince 3 sn sayılır, sonra ateş edilir", () => {
    let s = aim(until(newGame(ROLES8), dayOpen()));
    expect(left(s)).toBe(20_000);
    s = shoot(s, "k1");
    expect(left(s)).toBe(5_000); // 2 sn'de seçti + 3 sn sayım
    expect(s.players.k1!.alive).toBe(true);
    expect(viewFor(s, "a")!.phase).toMatchObject({ target: "k1" });
    expect(viewFor(s, "k1")!.phase).toMatchObject({ target: null }); // hedef yalnızca Avcı'da görünür
    expect(() => shoot(s, "v")).toThrow("değiştiremezsin");
    expect(reduce(s, { type: "TICK", now: nextDeadline(s)! }).state.phase.kind).toBe("DEATH_CHAIN");
    // Sayım sırasında hedef oyundan çıkarılırsa atış olmaz, gündüz sürer.
    const gone = reduce(s, { type: "REMOVE_PLAYER", playerId: "k1", now: t(s) + 3_000 }).state;
    const after = reduce(gone, { type: "TICK", now: nextDeadline(gone)! }).state;
    expect(after.phase).toMatchObject({ kind: "DAY", stage: "OPEN" });
    expect(after.players.a!.alive).toBe(true);
  });

  it("ateş edince tüm oylar silinir ve süre baştan başlar; vampiri vuran Avcı yaşar, mermisi biter", () => {
    let s = until(newGame(ROLES8), dayOpen());
    s = vote(vote(vote(s, "k1", "v"), "k2", "d"), "k3", "__SKIP__");
    s = until(shoot(aim(s), "v"), dayOpen());
    expect(s.players.v!.alive).toBe(false);
    expect(s.players.a!.alive).toBe(true);
    expect(s.day!.votes).toEqual({});
    expect(left(s)).toBe(120_000);
    for (const id of ["k1", "k2", "k3"]) expect(viewFor(s, id)!.phase).toMatchObject({ canVote: true, myVote: null, lastCall: false });
    expect(viewFor(s, "a")!.phase).toMatchObject({ canFire: false, canVote: true });
    expect(() => fire(s)).toThrow("Mermin kalmadı");
  });

  it("son saniyelerde bile ateş edebilir; süre yine baştan başlar", () => {
    let s = until(newGame(ROLES8), dayOpen());
    const end = (s.phase as { endsAt: number }).endsAt;
    s = reduce(s, { type: "HUNTER_FIRE", by: "a", now: end - 1_000 }).state;
    s = reduce(s, { type: "TICK", now: nextDeadline(s)! }).state;
    s = until(shoot(s, "k1"), dayOpen());
    expect(left(s)).toBe(120_000);
  });

  it("vampir olmayanı vurursa ikisi de ölür; Avcı için yeniden köylü yazılmaz", () => {
    let s = until(newGame(ROLES8), dayOpen());
    s = shoot(aim(s), "k1");
    s = until(s, (x) => x.phase.kind === "DEATH_CHAIN" && x.phase.chain.frame?.kind === "FAREWELL");
    expect(s.phase).toMatchObject({ chain: { frame: { labels: { k1: "KOYLU", a: "AVCI" } } } });
    s = until(s, dayOpen());
    expect(s.players.k1!.death?.cause).toBe("AVCI_ATISI");
    expect(s.players.a!.death?.cause).toBe("AVCI_BEDELI");
  });

  it("süre içinde hedef seçmezse mermisi boşa gider; oylar durur, gündüz kalan süreyle sürer", () => {
    let s = vote(until(newGame(ROLES8), dayOpen()), "k1", "v");
    const before = (s.phase as { endsAt: number }).endsAt - (t(s) + 30_000);
    s = until(aim(s), dayOpen());
    expect(left(s)).toBe(before);
    expect(s.day!.votes).toEqual({ k1: "v" });
    expect(viewFor(s, "a")!.phase).toMatchObject({ canFire: false });
  });

  it("oylama bittikten sonra ateş edemez; asılırsa KÖYLÜYDÜ yazar", () => {
    let s = vote(until(newGame(ROLES8), dayOpen()), "k1", "a");
    s = until(s, (x) => x.phase.kind === "VOTE_REVEAL");
    expect(() => reduce(s, { type: "HUNTER_FIRE", by: "a", now: t(s) })).toThrow("oylama bitmeden");
    s = until(s, (x) => x.phase.kind === "DEATH_CHAIN");
    expect(s.phase).toMatchObject({ chain: { frame: { kind: "ROLE", playerId: "a", category: "KOYLU" } } });
  });

  it("Avcı olmayan ateş edemez; gece ateş edilemez", () => {
    const s = until(newGame(ROLES8), dayOpen());
    expect(() => reduce(s, { type: "HUNTER_FIRE", by: "k1", now: t(s) })).toThrow();
    const n = until(s, (x) => x.phase.kind === "NIGHT");
    expect(() => reduce(n, { type: "HUNTER_FIRE", by: "a", now: t(n) })).toThrow("oylama bitmeden");
  });

  it("son vampiri vurunca oyun hemen biter", () => {
    let s = until(newGame({ v: "VAMPIR", a: "AVCI", d: "DUKTUR", p: "POLIS", k: "KOYLU" }), dayOpen());
    s = shoot(aim(s), "v");
    s = until(s, (x) => x.phase.kind === "GAME_OVER");
    expect(s.phase).toMatchObject({ result: { winner: "KOYLU" } });
  });
});

describe("Kimse ölmesin oyu", () => {
  const SKIP = "__SKIP__";
  const reveal = (s: GameState) => until(s, (x) => x.phase.kind === "VOTE_REVEAL" && ["SUSPENSE", "RESULT"].includes(x.phase.stage));

  it("çoğunluk kimse ölmesin derse kimse ölmez ve geceye geçilir", () => {
    let s = until(newGame(ROLES8), dayOpen());
    s = vote(s, "a", SKIP);
    s = vote(s, "d", SKIP);
    s = vote(s, "p", "v");
    s = reveal(s);
    expect(s.phase).toMatchObject({ stage: "RESULT", result: { kind: "SKIPPED" } });
    s = until(s, (x) => x.phase.kind === "NIGHT");
    expect(Object.values(s.players).every((p) => p.alive)).toBe(true);
  });

  it("bir oyuncu daha çok oy alırsa o ölür; kimse ölmesin ile eşitlikte kura çekilir", () => {
    let s = until(newGame(ROLES8), dayOpen());
    s = vote(s, "a", SKIP);
    s = vote(s, "d", "v");
    s = vote(s, "p", "v");
    expect(reveal(s).phase).toMatchObject({ result: { kind: "ELIMINATED", target: "v" } });
    let t2 = until(newGame(ROLES8), dayOpen());
    t2 = vote(t2, "a", SKIP);
    t2 = vote(t2, "d", "v");
    expect(reveal(t2).phase).toMatchObject({ result: { drawn: true } });
  });

  it("diğer oylar gibi kesindir; ölü kullanamaz", () => {
    let s = until(newGame(ROLES8), dayOpen());
    s = vote(s, "a", SKIP);
    expect(viewFor(s, "a")!.phase).toMatchObject({ myVote: SKIP, canVote: false });
    expect(() => vote(s, "a", "v")).toThrow("geri alınamaz");
    s = reduce(s, { type: "REMOVE_PLAYER", playerId: "k3", now: t(s) }).state;
    expect(() => vote(s, "k3", SKIP)).toThrow("Ölüler");
  });
});

describe("toplam oy sayısı", () => {
  it("kapalı oylamada da hedef başına toplam görünür ama kimin verdiği görünmez", () => {
    let s = until(newGame(ROLES8), dayOpen());
    s = vote(s, "a", "v");
    s = vote(s, "d", "v");
    s = vote(s, "p", "__SKIP__");
    expect(viewFor(s, "k1")!.phase).toMatchObject({ votes: null, tally: { v: 2, __SKIP__: 1 } });
  });
});
