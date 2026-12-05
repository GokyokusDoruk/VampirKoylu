import { describe, expect, it } from "vitest";
import { createGame, makeConfig, nextDeadline, reduce } from "./game.ts";
import { musicFor, viewFor } from "./view.ts";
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
    s = until(s, (x) => x.phase.kind === "VOTE_REVEAL" && x.phase.stage !== "CLOSED");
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
      { kind: "DOTS" },
      { kind: "ROLE", playerId: "v", category: "VAMPIR" },
      expect.objectContaining({ kind: "FAREWELL", playerIds: ["v"] }),
      { kind: "VAMPIRES_LEFT", count: 1 },
    ]);
    s = until(s, (x) => x.phase.kind === "NIGHT");
    expect(s.players.v!.death?.cause).toBe("LINC");
  });

  it("eşitlikte eşit oyu alanlar arasından biri kurayla seçilir ve ölür", () => {
    let s = until(newGame(ROLES8), dayOpen());
    s = vote(s, "a", "v");
    s = vote(s, "d", "k1");
    s = until(s, (x) => x.phase.kind === "VOTE_REVEAL" && x.phase.stage !== "CLOSED");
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
      s = until(s, (x) => x.phase.kind === "VOTE_REVEAL" && x.phase.stage !== "CLOSED");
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

  it("herkes oy verince sayaç 10 saniyeye iner", () => {
    let s = until(newGame({ v: "VAMPIR", d: "DUKTUR", p: "POLIS", k: "KOYLU" }), dayOpen());
    const now = t(s) + 5_000;
    s = vote(s, "v", "k", now);
    s = vote(s, "d", "k", now);
    s = vote(s, "p", "k", now);
    expect(viewFor(s, "p")!.phase).toMatchObject({ lastCall: false });
    s = vote(s, "k", "v", now);
    expect(s.phase).toMatchObject({ kind: "DAY", endsAt: now + 10_000 });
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
    s = reduce(s, { type: "NIGHT_CONFIRM", by: "k3", now: t(s) }).state;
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
    closed = until(closed, (x) => x.phase.kind === "VOTE_REVEAL" && x.phase.stage !== "CLOSED");
    expect(viewFor(closed, "k1")!.phase).toMatchObject({ result: { kind: "ELIMINATED", drawn: true, counts: {} } });
  });
});

describe("Avcı", () => {
  const aim = (s: GameState) => reduce(s, { type: "HUNTER_FIRE", by: "a", now: t(s) + 30_000 }).state;
  const shoot = (s: GameState, target: string) => reduce(s, { type: "HUNTER_TARGET", by: "a", target, now: t(s) + 2_000 }).state;

  it("ateş edince sayaç durur; vampiri vurursa yalnızca vampir ölür ve gündüz kalan süreyle sürer", () => {
    let s = until(newGame(ROLES8), dayOpen());
    const remainingBefore = (s.phase as { endsAt: number }).endsAt - (t(s) + 30_000);
    s = aim(s);
    expect(viewFor(s, "k1")!.phase).toMatchObject({ kind: "HUNTER_AIM", hunterId: "a", amHunter: false });
    expect(musicFor(s)).toBeNull(); // gündüz müziği durur (Avcı nişan alırken)
    s = shoot(s, "v");
    s = until(s, dayOpen());
    expect(s.players.v!.alive).toBe(false);
    expect(s.players.a!.alive).toBe(true);
    expect((s.phase as { endsAt: number }).endsAt - t(s)).toBe(remainingBefore);
    expect(viewFor(s, "a")!.phase).toMatchObject({ canFire: false }); // tek mermi
  });

  it("vampir olmayanı vurursa hedef ve Avcı ölür", () => {
    let s = until(newGame(ROLES8), dayOpen());
    s = shoot(aim(s), "k1");
    s = until(s, dayOpen());
    expect(s.players.k1!.death?.cause).toBe("AVCI_ATISI");
    expect(s.players.a!.death?.cause).toBe("AVCI_BEDELI");
  });

  it("vurulan kişiye oy verenlerin hakkı iade edilir; son 10 saniyedeyse sayaç 2 dakikaya döner", () => {
    let s = until(newGame(ROLES8), dayOpen());
    const end = (s.phase as { endsAt: number }).endsAt;
    s = vote(s, "k1", "v");
    s = vote(s, "k2", "d");
    s = reduce(s, { type: "TICK", now: end - 10_000 }).state; // son 10 saniye
    s = reduce(s, { type: "HUNTER_FIRE", by: "a", now: end - 5_000 }).state;
    s = reduce(s, { type: "HUNTER_TARGET", by: "a", target: "v", now: end - 4_000 }).state;
    s = until(s, dayOpen());
    expect(viewFor(s, "k1")!.phase).toMatchObject({ canVote: true, myVote: null, lastCall: false });
    expect(viewFor(s, "k2")!.phase).toMatchObject({ canVote: false, myVote: "d" });
    expect((s.phase as { endsAt: number }).endsAt - t(s)).toBe(120_000);
  });

  it("süre içinde hedef seçmezse mermi korunur", () => {
    let s = until(newGame(ROLES8), dayOpen());
    s = aim(s);
    s = until(s, dayOpen());
    expect(s.hunterBulletUsed).toBe(false);
    expect(viewFor(s, "a")!.phase).toMatchObject({ canFire: true });
  });

  it("Avcı olmayan ateş edemez; gece ateş edilemez", () => {
    const s = until(newGame(ROLES8), dayOpen());
    expect(() => reduce(s, { type: "HUNTER_FIRE", by: "k1", now: t(s) })).toThrow();
    const n = until(s, (x) => x.phase.kind === "NIGHT");
    expect(() => reduce(n, { type: "HUNTER_FIRE", by: "a", now: t(n) })).toThrow("gündüz");
  });

  it("son vampiri vurunca oyun hemen biter", () => {
    let s = until(newGame({ v: "VAMPIR", a: "AVCI", d: "DUKTUR", p: "POLIS", k: "KOYLU" }), dayOpen());
    s = shoot(aim(s), "v");
    s = until(s, (x) => x.phase.kind === "GAME_OVER");
    expect(s.phase).toMatchObject({ result: { winner: "KOYLU" } });
  });
});

describe("oyu değiştirme", () => {
  it("oyumu değiştir: oy hakkı geri gelir, yeniden oy verilebilir", () => {
    let s = until(newGame(ROLES8), dayOpen());
    s = vote(s, "a", "v");
    expect(viewFor(s, "a")!.phase).toMatchObject({ canVote: false, myVote: "v" });
    s = reduce(s, { type: "DAY_UNVOTE", by: "a", now: t(s) }).state;
    expect(viewFor(s, "a")!.phase).toMatchObject({ canVote: true, myVote: null, votedCount: 0 });
    s = vote(s, "a", "w");
    expect(viewFor(s, "a")!.phase).toMatchObject({ myVote: "w" });
    expect(() => reduce(s, { type: "DAY_UNVOTE", by: "k1", now: t(s) })).toThrow();
  });
});

describe("Kimse ölmesin oyu", () => {
  const SKIP = "__SKIP__";
  const reveal = (s: GameState) => until(s, (x) => x.phase.kind === "VOTE_REVEAL" && x.phase.stage !== "CLOSED");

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

  it("diğer oylar gibi geri alınabilir; sarhoş ve ölü kullanamaz", () => {
    let s = until(newGame(ROLES8), dayOpen());
    s = vote(s, "a", SKIP);
    expect(viewFor(s, "a")!.phase).toMatchObject({ myVote: SKIP, canVote: false });
    s = reduce(s, { type: "DAY_UNVOTE", by: "a", now: t(s) }).state;
    expect(viewFor(s, "a")!.phase).toMatchObject({ myVote: null, canVote: true });
    s = reduce(s, { type: "REMOVE_PLAYER", playerId: "k3", now: t(s) }).state;
    expect(() => vote(s, "k3", SKIP)).toThrow("Ölüler");
  });

  it("Avcı ateş ettiğinde kimse ölmesin oyları korunur", () => {
    let s = until(newGame(ROLES8), dayOpen());
    s = vote(s, "k1", SKIP);
    s = reduce(s, { type: "HUNTER_FIRE", by: "a", now: t(s) }).state;
    s = reduce(s, { type: "HUNTER_TARGET", by: "a", target: "v", now: t(s) }).state;
    s = until(s, dayOpen());
    expect(viewFor(s, "k1")!.phase).toMatchObject({ myVote: SKIP });
  });
});

describe("toplam oy sayısı", () => {
  it("kapalı oylamada da hedef başına toplam görünür ama kimin verdiği görünmez", () => {
    let s = until(newGame(ROLES8), dayOpen());
    s = vote(s, "a", "v");
    s = vote(s, "d", "v");
    s = vote(s, "p", "__SKIP__");
    expect(viewFor(s, "k1")!.phase).toMatchObject({ votes: null, tally: { v: 2, __SKIP__: 1 } });
    s = reduce(s, { type: "DAY_UNVOTE", by: "d", now: t(s) }).state;
    expect(viewFor(s, "k1")!.phase).toMatchObject({ tally: { v: 1 } });
  });
});

describe("Avcı vazgeçme", () => {
  it("iptal edince kimse ölmez, mermi kalır, gündüz kalan süreyle sürer", () => {
    let s = until(newGame(ROLES8), dayOpen());
    const left = (s.phase as { endsAt: number }).endsAt - (t(s) + 5_000);
    s = reduce(s, { type: "HUNTER_FIRE", by: "a", now: t(s) + 5_000 }).state;
    expect(() => reduce(s, { type: "HUNTER_CANCEL", by: "k1", now: t(s) })).toThrow();
    s = reduce(s, { type: "HUNTER_CANCEL", by: "a", now: t(s) + 20_000 }).state;
    expect(s.phase).toMatchObject({ kind: "DAY", stage: "OPEN" });
    expect((s.phase as { endsAt: number }).endsAt - t(s)).toBe(left);
    expect(Object.values(s.players).every((p) => p.alive)).toBe(true);
    expect(viewFor(s, "a")!.phase).toMatchObject({ canFire: true });
  });
});
