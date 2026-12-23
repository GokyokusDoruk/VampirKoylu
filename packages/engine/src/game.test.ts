import { describe, expect, it } from "vitest";
import { GameError, createGame, makeConfig, nextDeadline, reduce, upgradeGame } from "./game.ts";
import { musicFor, viewFor } from "./view.ts";
import type { GameEvent } from "./protocol.ts";
import type { GameState, PlayerId, RoleId, RoomSettings } from "./types.ts";

const SETTINGS: RoomSettings = { dayDurationMs: 120_000, nightTurnMaxMs: 30_000, nightTurnMinMs: 20_000, votingMode: "CLOSED", customRoles: null };

/** Oyuncu adı = kimlik; roller sırayla. */
function newGame(roles: Record<PlayerId, RoleId>, opts: { seed?: number } = {}) {
  const ids = Object.keys(roles);
  const lovers = ids.filter((id) => roles[id] === "SEVGILI");
  return createGame({
    id: "g",
    playerIds: ids,
    assignment: { roles, lovers: lovers.length === 2 ? [lovers[0]!, lovers[1]!] : null, rng: opts.seed ?? 1 },
    config: makeConfig(SETTINGS),
    now: 0,
  }).state;
}

function send(state: GameState, ev: GameEvent) {
  return reduce(state, ev);
}

/** Süreleri atlayarak koşul sağlanana kadar ilerler. */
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

const inTurn = (turn: string, stage = "ACT") => (s: GameState) => s.phase.kind === "NIGHT" && s.phase.turn === turn && s.phase.stage === stage;
const isDay = (round: number, stage = "INTRO") => (s: GameState) => s.phase.kind === "DAY" && s.phase.round === round && s.phase.stage === stage;
const toFirstNight = (s: GameState) => until(s, inTurn("VAMPIR"));
const now = (s: GameState) => s.phaseStartedAt;
/** Tek dokunuş kesindir. */
const choose = (s: GameState, by: string, target: string, at = now(s)) => reduce(s, { type: "NIGHT_PICK", by, target, now: at }).state;

const BASIC: Record<PlayerId, RoleId> = { v: "VAMPIR", d: "DUKTUR", p: "POLIS", k: "KOYLU", s: "SARHOS", b: "BEKCI", e: "KUCUK_ENISTE" };

describe("tanışma gecesi", () => {
  it("adımlar sırayla ilerler ve Gündüz 1 ile biter; herkes 'Gördüm' deyince bakış adımı erken biter", () => {
    let s = newGame({ v: "VAMPIR", d: "DUKTUR", p: "POLIS", k: "KOYLU" });
    expect(s.phase).toMatchObject({ kind: "SETUP", step: "LOOK_ROLE" });
    for (const id of ["v", "d", "p", "k"]) s = send(s, { type: "ACK_ROLE", by: id, now: 5000 }).state;
    expect(s.phase).toMatchObject({ kind: "SETUP", step: "EYES_CLOSE" });
    const steps: string[] = [];
    while (s.phase.kind === "SETUP") {
      steps.push(s.phase.step);
      s = reduce(s, { type: "TICK", now: nextDeadline(s)! }).state;
    }
    expect(steps).toEqual(["EYES_CLOSE", "VAMPIRES_LOOK", "VAMPIRES_SLEEP", "WAKE"]);
    expect(isDay(1)(s)).toBe(true);
  });

  it("Sevgililer vampirlerden sonra gözünü açıp birbirini tanır; Sevgili yoksa adım atlanır", () => {
    let s = newGame({ v: "VAMPIR", a: "SEVGILI", b: "SEVGILI", k: "KOYLU", d: "DUKTUR" });
    expect(viewFor(s, "a")!.me.knownAllies).toEqual(["b"]);
    expect(viewFor(s, "k")!.me.knownAllies).toEqual([]);
    const steps: string[] = [];
    while (s.phase.kind === "SETUP") {
      steps.push(s.phase.step);
      s = reduce(s, { type: "TICK", now: nextDeadline(s)! }).state;
    }
    expect(steps).toEqual(["LOOK_ROLE", "EYES_CLOSE", "VAMPIRES_LOOK", "VAMPIRES_SLEEP", "LOVERS_LOOK", "LOVERS_SLEEP", "WAKE"]);
  });

  it("Sevgililer bakış adımında birbirini görür, diğerleri görmez", () => {
    let s = newGame({ v: "VAMPIR", a: "SEVGILI", b: "SEVGILI", k: "KOYLU", d: "DUKTUR" });
    s = until(s, (x) => x.phase.kind === "SETUP" && x.phase.step === "LOVERS_LOOK");
    expect(viewFor(s, "a")!.phase).toMatchObject({ reveal: ["b"] });
    expect(viewFor(s, "v")!.phase).toMatchObject({ reveal: null });
  });

  it("vampirler bakış adımında birbirini görür", () => {
    let s = newGame({ v1: "VAMPIR", v2: "VAMPIR", a: "KOYLU", b: "KOYLU", c: "DUKTUR", d: "POLIS", e: "SARHOS" });
    s = until(s, (x) => x.phase.kind === "SETUP" && x.phase.step === "VAMPIRES_LOOK");
    expect(viewFor(s, "v1")!.phase).toMatchObject({ reveal: ["v2"] });
    expect(viewFor(s, "a")!.phase).toMatchObject({ reveal: null });
  });
});

describe("gece turları", () => {
  it("yalnızca oyundaki rollerin turları, sabit sırada oynanır", () => {
    const s = newGame({ v: "VAMPIR", b: "BEKCI", d: "DUKTUR", k: "KOYLU" });
    expect(s.nightTurns).toEqual(["VAMPIR", "DUKTUR", "BEKCI"]);
  });

  it("seçince sayaç 3 saniyeye iner; son saniyelerde seçilirse süre uzamaz", () => {
    let s = until(toFirstNight(newGame(BASIC)), inTurn("DUKTUR"));
    const t0 = now(s);
    s = choose(s, "d", "k", t0 + 3000);
    expect(s.phase).toMatchObject({ turn: "DUKTUR", stage: "ACT", endsAt: t0 + 6_000 });

    s = until(s, inTurn("POLIS"));
    const t1 = now(s);
    s = choose(s, "p", "v", t1 + 27_000);
    expect(s.phase).toMatchObject({ endsAt: t1 + 30_000 });
  });

  it("Sarhoş ve Bekçi seçince de 3 saniye sayılır", () => {
    let s = until(toFirstNight(newGame(BASIC)), inTurn("SARHOS"));
    const s0 = now(s);
    s = choose(s, "s", "e", s0 + 100);
    expect(s.phase).toMatchObject({ endsAt: s0 + 3_100 });
    s = until(s, inTurn("BEKCI"));
    const b0 = now(s);
    s = choose(s, "b", "e", b0 + 1000);
    expect(s.phase).toMatchObject({ endsAt: b0 + 4_000 });
  });

  it("sahibi ölü rolün turu yine oynanır ve 6–10 sn sürer", () => {
    let s = toFirstNight(newGame(BASIC));
    s = send(s, { type: "REMOVE_PLAYER", playerId: "p", now: now(s) }).state;
    s = until(s, inTurn("POLIS"));
    const duration = nextDeadline(s)! - now(s);
    expect(duration).toBeGreaterThanOrEqual(6_000);
    expect(duration).toBeLessThanOrEqual(10_000);
    expect(viewFor(s, "p")!.phase).toMatchObject({ kind: "NIGHT", myTurn: null });
  });

  it("sırası gelmeyen oyuncu seçim yapamaz", () => {
    const s = toFirstNight(newGame(BASIC));
    expect(() => send(s, { type: "NIGHT_PICK", by: "d", target: "k", now: now(s) })).toThrow(GameError);
  });
});

describe("rol kısıtları", () => {
  it("Duktur kendini ve önceki gece koruduğunu koruyamaz", () => {
    let s = until(toFirstNight(newGame(BASIC)), inTurn("DUKTUR"));
    expect(viewFor(s, "d")!.phase).toMatchObject({ myTurn: { options: expect.not.arrayContaining(["d"]) } });
    s = choose(s, "d", "k");
    s = until(s, isDay(2)); // gece 1 → gündüz 2
    s = until(s, inTurn("DUKTUR"));
    expect(() => send(s, { type: "NIGHT_PICK", by: "d", target: "k", now: now(s) })).toThrow("seçilemez");
    expect(() => send(s, { type: "NIGHT_PICK", by: "d", target: "e", now: now(s) })).not.toThrow();
  });

  it("Sarhoş'un hedefi ertesi gündüz sarhoştur, üst üste aynı kişi seçilemez", () => {
    let s = toFirstNight(newGame(BASIC));
    s = send(s, { type: "NIGHT_PICK", by: "v", target: "k", now: now(s) }).state;
    s = until(s, inTurn("SARHOS"));
    expect(() => send(s, { type: "NIGHT_PICK", by: "s", target: "s", now: now(s) })).toThrow();
    s = choose(s, "s", "e");
    s = until(s, isDay(2, "OPEN"));
    expect(viewFor(s, "e")!.phase).toMatchObject({ kind: "DAY", drunk: true });
    expect(viewFor(s, "k")!.phase).toMatchObject({ kind: "DAY", drunk: false });
    s = until(s, inTurn("VAMPIR"));
    s = send(s, { type: "NIGHT_PICK", by: "v", target: "d", now: now(s) }).state;
    s = until(s, inTurn("SARHOS"));
    expect(() => send(s, { type: "NIGHT_PICK", by: "s", target: "e", now: now(s) })).toThrow("seçilemez");
  });

  it("vampir vampiri hedef alamaz", () => {
    const s = toFirstNight(newGame({ v1: "VAMPIR", v2: "VAMPIR", a: "KOYLU", b: "KOYLU", c: "DUKTUR", d: "POLIS", e: "KOYLU" }));
    expect(() => send(s, { type: "NIGHT_PICK", by: "v1", target: "v2", now: now(s) })).toThrow();
  });
});

describe("Polis ve Bekçi", () => {
  it("Polis yalnızca Vampir/Köylü görür; Sevgili Köylü görünür; sonuç yalnızca tur sürerken görünür", () => {
    let s = until(toFirstNight(newGame({ ...BASIC, k: "SEVGILI", x: "SEVGILI" })), inTurn("POLIS"));
    s = choose(s, "p", "k");
    expect(viewFor(s, "p")!.phase).toMatchObject({ myTurn: { result: { kind: "SEER", target: "k", result: "KOYLU" } } });
    s = until(s, inTurn("SARHOS"));
    expect(viewFor(s, "p")!.phase).toMatchObject({ myTurn: null });
  });

  it("Bekçi hedefe gelenlerden birini görür; kimse gelmediyse null", () => {
    let s = toFirstNight(newGame(BASIC));
    s = send(s, { type: "NIGHT_PICK", by: "v", target: "k", now: now(s) }).state;
    s = until(s, inTurn("BEKCI"));
    s = choose(s, "b", "k");
    expect(viewFor(s, "b")!.phase).toMatchObject({ myTurn: { result: { kind: "WATCH", target: "k", seen: "v" } } });

    let t = until(toFirstNight(newGame(BASIC)), inTurn("BEKCI"));
    t = choose(t, "b", "e");
    expect(viewFor(t, "b")!.phase).toMatchObject({ myTurn: { result: { seen: null } } });
  });
});

describe("sabah çözümü", () => {
  it("vampirin kurbanı sabah ölür, rolü açıklanır, sonra Gündüz 2 başlar", () => {
    let s = toFirstNight(newGame(BASIC));
    s = send(s, { type: "NIGHT_PICK", by: "v", target: "e", now: now(s) }).state;
    s = until(s, (x) => x.phase.kind === "DEATH_CHAIN" && x.phase.chain.frame?.kind === "ROLE");
    expect(viewFor(s, "k")!.phase).toMatchObject({ kind: "DEATH_CHAIN", frame: { kind: "ROLE", playerId: "e", category: "KUCUK_ENISTE" } });
    expect(s.players.e!.alive).toBe(false);
    s = until(s, isDay(2));
    expect(viewFor(s, "e")!.allRoles).not.toBeNull();
    expect(viewFor(s, "k")!.allRoles).toBeNull();
  });

  it("Duktur koruduysa kimse ölmez ve DOKTOR KURTARDI gösterilir", () => {
    let s = toFirstNight(newGame(BASIC));
    s = send(s, { type: "NIGHT_PICK", by: "v", target: "k", now: now(s) }).state;
    s = until(s, inTurn("DUKTUR"));
    s = choose(s, "d", "k");
    s = until(s, (x) => x.phase.kind === "DAWN" && x.phase.stage === "RESULT");
    expect(viewFor(s, "k")!.phase).toMatchObject({ kind: "DAWN", doctorSaved: true, nobodyDied: false });
    expect(s.players.k!.alive).toBe(true);
  });

  it("o gece ölen Duktur'un koruması yine geçerlidir (ölümler sabah uygulanır)", () => {
    let s = toFirstNight(newGame({ ...BASIC, x: "KOYLU" }));
    s = send(s, { type: "NIGHT_PICK", by: "v", target: "d", now: now(s) }).state;
    s = until(s, inTurn("DUKTUR"));
    s = choose(s, "d", "k");
    expect(s.night!.protects).toEqual({ d: "k" });
  });

  it("Sevgili ölünce partneri de üzüntüden ölür", () => {
    let s = toFirstNight(newGame({ ...BASIC, k: "SEVGILI", x: "SEVGILI", y: "KOYLU" }));
    s = send(s, { type: "NIGHT_PICK", by: "v", target: "k", now: now(s) }).state;
    s = until(s, isDay(2));
    expect(s.players.k!.alive).toBe(false);
    expect(s.players.x!.death?.cause).toBe("UZUNTU");
  });

  it("eşit vampir oyunda hedef eşitler arasından seçilir (aynı tohum = aynı sonuç)", () => {
    const roles: Record<string, RoleId> = { v1: "VAMPIR", v2: "VAMPIR", a: "KOYLU", b: "KOYLU", c: "KOYLU", d: "DUKTUR", e: "POLIS" };
    const run = (seed: number) => {
      let s = toFirstNight(newGame(roles, { seed }));
      s = send(s, { type: "NIGHT_PICK", by: "v1", target: "a", now: now(s) }).state;
      s = send(s, { type: "NIGHT_PICK", by: "v2", target: "b", now: now(s) }).state;
      s = until(s, inTurn("DUKTUR"));
      return s.night!.vampireTarget;
    };
    expect(["a", "b"]).toContain(run(5));
    expect(run(5)).toBe(run(5));
  });

  it("vampirler sayıca eşitlenince kazanır", () => {
    let s = toFirstNight(newGame({ v: "VAMPIR", d: "DUKTUR", p: "POLIS", k: "KOYLU" }));
    s = send(s, { type: "REMOVE_PLAYER", playerId: "p", now: now(s) }).state;
    s = send(s, { type: "NIGHT_PICK", by: "v", target: "k", now: now(s) }).state;
    s = until(s, (x) => x.phase.kind === "GAME_OVER");
    expect(s.phase).toMatchObject({ kind: "GAME_OVER", result: { winner: "VAMPIR", seerDied: true } });
  });
});

describe("müzik", () => {
  it("her gece turunda rolün müziği baştan bir kez çalar; anons sırasında müzik yok", () => {
    let s = toFirstNight(newGame(BASIC));
    const cues = { VAMPIR: "VAMPIRE_TURN", DUKTUR: "DOCTOR_THEME", POLIS: "POLICE_TURN", SARHOS: "DRUNK_TURN", BEKCI: "WATCH_TURN" } as const;
    for (const [turn, cue] of Object.entries(cues) as [keyof typeof cues, string][]) {
      if (turn !== "VAMPIR") {
        s = until(s, inTurn(turn, "ANNOUNCE"));
        expect(musicFor(s)).toBeNull();
      }
      s = until(s, inTurn(turn));
      expect(musicFor(s)).toMatchObject({ bed: { cue, loop: false, since: now(s), until: nextDeadline(s) }, fx: null });
    }
    s = until(s, inTurn("BEKCI", "CLOSE"));
    expect(musicFor(s)).toBeNull();
  });

  it("gündüz anonsu sırasında müzik yok; tartışma açılınca kısık müzik döner", () => {
    let s = toFirstNight(newGame(BASIC));
    s = send(s, { type: "NIGHT_PICK", by: "v", target: "k", now: now(s) }).state;
    s = until(s, isDay(2));
    expect(musicFor(s)).toBeNull();
    s = until(s, isDay(2, "OPEN"));
    expect(musicFor(s)).toMatchObject({ bed: { cue: "DAY_MUSIC", loop: true, since: now(s) }, fx: null });
  });

  it("sabah: önce anons (sessiz), sonra ölüm sesi zincirde sürer; Duktur kurtardıysa 3 kez alkış", () => {
    const result = (x: GameState) => x.phase.kind === "DAWN" && x.phase.stage === "RESULT";
    let s = toFirstNight(newGame(BASIC));
    s = send(s, { type: "NIGHT_PICK", by: "v", target: "k", now: now(s) }).state;
    s = until(s, (x) => x.phase.kind === "DAWN");
    expect(musicFor(s)).toBeNull();
    s = until(s, result);
    const death = { cue: "NIGHT_DEATH", loop: false, since: now(s) };
    expect(musicFor(s)).toMatchObject({ bed: null, fx: death });
    s = until(s, (x) => x.phase.kind === "DEATH_CHAIN" && x.phase.chain.frame?.kind === "ROLE");
    expect(musicFor(s)!.fx).toMatchObject(death); // yeniden başlamaz

    let d = toFirstNight(newGame(BASIC));
    d = send(d, { type: "NIGHT_PICK", by: "v", target: "k", now: now(d) }).state;
    d = until(d, inTurn("DUKTUR"));
    d = choose(d, "d", "k");
    d = until(d, result);
    expect(musicFor(d)!.fx).toMatchObject({ cue: "APPLAUSE", loop: false, plays: 3 });
  });

  it("roller bakılırken müzik çalar, ekran kapanınca susar", () => {
    let s = newGame(BASIC);
    expect(musicFor(s)).toMatchObject({ bed: { cue: "ROLE_LOOK", loop: false }, fx: null });
    s = until(s, (x) => x.phase.kind !== "SETUP" || x.phase.step !== "LOOK_ROLE");
    expect(musicFor(s)).toBeNull();
  });

  it("oyunun tamamında başa saran tek müzik gündüz müziğidir", () => {
    let s = newGame({ ...BASIC, k: "SEVGILI", b: "SEVGILI" });
    const looping = new Set<string>();
    const once = new Set<string>();
    for (let i = 0; i < 200 && s.phase.kind !== "GAME_OVER"; i++) {
      const plan = musicFor(s);
      for (const m of [plan?.bed, plan?.fx]) if (m) (m.loop ? looping : once).add(m.cue);
      s = send(s, { type: "TICK", now: nextDeadline(s)! }).state;
    }
    expect([...looping]).toEqual(["DAY_MUSIC"]);
    expect(once.size).toBeGreaterThan(3);
  });

  it("1 dakika kimse oy vermezse sessizlik sesi bir kez çalar; ilk oyda kesilir", () => {
    let s = until(newGame(BASIC), isDay(1, "OPEN"));
    const open = now(s);
    const before = nextDeadline(s)!;
    expect(before).toBe(open + 60_000);
    s = send(s, { type: "TICK", now: before }).state;
    expect(isDay(1, "OPEN")(s)).toBe(true);
    expect(musicFor(s)).toMatchObject({ bed: { cue: "DAY_MUSIC", since: open }, fx: { cue: "NO_VOTES", loop: false, solo: true, since: before } });
    expect(nextDeadline(s)).toBeGreaterThan(before);
    s = send(s, { type: "DAY_VOTE", by: "v", target: "k", now: before + 1_000 }).state;
    expect(musicFor(s)).toMatchObject({ bed: { cue: "DAY_MUSIC", since: open }, fx: null });
  });

  it("oy verildiyse 1. dakikada ses çalmaz", () => {
    let s = until(newGame(BASIC), isDay(1, "OPEN"));
    s = send(s, { type: "DAY_VOTE", by: "v", target: "k", now: now(s) + 1_000 }).state;
    expect(nextDeadline(s)).toBeGreaterThan(now(s) + 60_000);
  });

  it("Avcı vampiri vurunca yalnız silah sesi; Enişte'nin sesi götürdüğünün rolü yazılınca", () => {
    let s = until(newGame({ v: "VAMPIR", w: "VAMPIR", a: "AVCI", d: "DUKTUR", p: "POLIS", k: "KOYLU", m: "KOYLU", n: "KOYLU" }), isDay(1, "OPEN"));
    s = reduce(s, { type: "HUNTER_FIRE", by: "a", now: now(s) }).state;
    s = reduce(s, { type: "TICK", now: nextDeadline(s)! }).state; // "AVCIYDI" ekranı
    s = reduce(s, { type: "HUNTER_TARGET", by: "a", target: "w", now: now(s) }).state;
    s = reduce(s, { type: "TICK", now: nextDeadline(s)! }).state; // 3 sn son sayım
    s = until(s, (x) => x.phase.kind === "DEATH_CHAIN" && x.phase.chain.frame?.kind === "ROLE");
    expect(musicFor(s)!.fx!.cue).toBe("HUNTER_SHOT");

    let e = until(newGame({ v: "VAMPIR", a: "AVCI", e: "KUCUK_ENISTE", d: "DUKTUR", k: "KOYLU", m: "KOYLU" }), isDay(1, "OPEN"));
    e = reduce(e, { type: "HUNTER_FIRE", by: "a", now: now(e) }).state;
    e = reduce(e, { type: "TICK", now: nextDeadline(e)! }).state; // "AVCIYDI" ekranı
    e = reduce(e, { type: "HUNTER_TARGET", by: "a", target: "e", now: now(e) }).state;
    e = reduce(e, { type: "TICK", now: nextDeadline(e)! }).state; // 3 sn son sayım
    e = until(e, (x) => x.phase.kind === "DEATH_CHAIN" && x.phase.chain.frame?.kind === "ROLE");
    expect(musicFor(e)!.fx!.cue).toBe("VILLAGER_TAKEN"); // Avcı, Küçük Enişte'yi vurdu
    e = until(e, (x) => x.phase.kind === "DEATH_CHAIN" && x.phase.chain.activeRevenge === "e");
    e = reduce(e, { type: "REVENGE_PICK", by: "e", target: "v", now: now(e) }).state;
    e = reduce(e, { type: "TICK", now: nextDeadline(e)! }).state; // 3 sn son sayım
    expect(e.phase.kind === "DEATH_CHAIN" && e.phase.chain.frame?.kind).toBe("ENISTE_TAKES");
    expect(musicFor(e)!.fx!.cue).not.toBe("ENISTE_VAMPIRE");
    e = until(e, (x) => x.phase.kind === "DEATH_CHAIN" && x.phase.chain.frame?.kind === "ROLE");
    expect(musicFor(e)!.fx).toMatchObject({ cue: "ENISTE_VAMPIRE", loop: false, since: now(e) });
  });
});

describe("tek dokunuş ve rastgele kurban", () => {
  it("her gece rolünde seçim kesindir: başkasına da aynı kişiye de yeniden dokunulamaz", () => {
    const cases: [string, string][] = [["VAMPIR", "v"], ["DUKTUR", "d"], ["POLIS", "p"], ["SARHOS", "s"], ["BEKCI", "b"]];
    let s = toFirstNight(newGame(BASIC));
    for (const [turn, by] of cases) {
      s = until(s, inTurn(turn));
      expect(viewFor(s, by)!.phase).toMatchObject({ myTurn: { myPick: null, done: false, result: null } });
      s = choose(s, by, "k");
      expect(viewFor(s, by)!.phase).toMatchObject({ myTurn: { myPick: "k", done: true } });
      expect(() => choose(s, by, "e")).toThrow("değiştiremezsin");
      expect(() => choose(s, by, "k")).toThrow("değiştiremezsin");
    }
  });

  it("Polis seçer seçmez sonucu görür", () => {
    const s = choose(until(toFirstNight(newGame(BASIC)), inTurn("POLIS")), "p", "v");
    expect(viewFor(s, "p")!.phase).toMatchObject({ myTurn: { done: true, result: { target: "v", result: "VAMPIR" } } });
  });

  it("tüm vampirler seçince son 3 saniye başlar; biri seçmezse süre dolana kadar sürer", () => {
    const roles: Record<string, RoleId> = { v1: "VAMPIR", v2: "VAMPIR", a: "KOYLU", b: "KOYLU", c: "KOYLU", d: "DUKTUR", e: "POLIS" };
    let s = toFirstNight(newGame(roles));
    const t0 = now(s);
    s = choose(s, "v1", "a", t0 + 2000);
    expect(s.phase).toMatchObject({ endsAt: t0 + 30_000 });
    expect(viewFor(s, "v2")!.phase).toMatchObject({ myTurn: { allyPicks: { v1: "a" }, done: false } });
    s = choose(s, "v2", "a", t0 + 2000);
    expect(s.phase).toMatchObject({ endsAt: t0 + 5_000 });
  });

  it("vampirler hiç oy vermezse rastgele bir köylü ölür", () => {
    let s = toFirstNight(newGame(BASIC));
    s = until(s, inTurn("DUKTUR"));
    expect(s.night!.vampireTarget).not.toBeNull();
    expect(s.players[s.night!.vampireTarget!]!.role).not.toBe("VAMPIR");
  });
});

describe("aynı rolden birden fazla", () => {
  const MULTI: Record<PlayerId, RoleId> = { v: "VAMPIR", d1: "DUKTUR", d2: "DUKTUR", p1: "POLIS", p2: "POLIS", s1: "SARHOS", s2: "SARHOS", b1: "BEKCI", b2: "BEKCI", a1: "AVCI", a2: "AVCI", k: "KOYLU" };

  it("iki Duktur ayrı ayrı korur; tur ikisi de seçince biter; önceki gece kısıtı kişiye özeldir", () => {
    let s = choose(toFirstNight(newGame(MULTI)), "v", "k");
    s = until(s, inTurn("DUKTUR"));
    const t0 = now(s);
    s = choose(s, "d1", "k", t0 + 1000);
    expect(s.phase).toMatchObject({ endsAt: t0 + 30_000 });
    expect(viewFor(s, "d2")!.phase).toMatchObject({ myTurn: { done: false, myPick: null } });
    s = choose(s, "d2", "a1", t0 + 1000);
    expect(s.phase).toMatchObject({ endsAt: t0 + 4_000 });
    s = until(s, (x) => x.phase.kind === "DAWN" && x.phase.stage === "RESULT");
    expect(s.phase).toMatchObject({ doctorSaved: true });
    s = until(s, inTurn("DUKTUR"));
    expect(() => choose(s, "d1", "k")).toThrow("seçilemez");
    expect(() => choose(s, "d2", "k")).not.toThrow();
  });

  it("iki Polis ve iki Bekçi yalnızca kendi sonucunu görür", () => {
    let s = until(choose(toFirstNight(newGame(MULTI)), "v", "k"), inTurn("POLIS"));
    s = choose(s, "p1", "v");
    expect(viewFor(s, "p2")!.phase).toMatchObject({ myTurn: { result: null } });
    s = choose(s, "p2", "a1");
    expect(viewFor(s, "p1")!.phase).toMatchObject({ myTurn: { result: { target: "v", result: "VAMPIR" } } });
    expect(viewFor(s, "p2")!.phase).toMatchObject({ myTurn: { result: { target: "a1", result: "KOYLU" } } });
    s = until(s, inTurn("BEKCI"));
    s = choose(choose(s, "b1", "k"), "b2", "a1");
    expect(viewFor(s, "b1")!.phase).toMatchObject({ myTurn: { result: { target: "k", seen: "v" } } });
    expect(viewFor(s, "b2")!.phase).toMatchObject({ myTurn: { result: { target: "a1", seen: "p2" } } });
  });

  it("iki Sarhoş iki kişiyi sarhoş eder: ikisi de duyurulur ve oy veremez", () => {
    let s = until(choose(toFirstNight(newGame(MULTI)), "v", "k"), inTurn("SARHOS"));
    s = until(choose(choose(s, "s1", "p1"), "s2", "a1"), isDay(2, "DRUNK"));
    expect(viewFor(s, "b1")!.phase).toMatchObject({ drunkIds: ["p1", "a1"] });
    s = until(s, isDay(2, "OPEN"));
    for (const id of ["p1", "a1"]) expect(viewFor(s, id)!.phase).toMatchObject({ drunk: true, canVote: false });
  });

  it("iki Avcının ayrı mermisi vardır", () => {
    let s = until(newGame({ ...MULTI, w: "VAMPIR", w2: "VAMPIR" }), isDay(1, "OPEN"));
    s = send(s, { type: "HUNTER_FIRE", by: "a1", now: now(s) }).state;
    s = reduce(s, { type: "TICK", now: nextDeadline(s)! }).state; // "AVCIYDI" ekranı
    s = send(s, { type: "HUNTER_TARGET", by: "a1", target: "w", now: now(s) }).state;
    s = until(s, isDay(1, "OPEN"));
    expect(viewFor(s, "a1")!.phase).toMatchObject({ canFire: false });
    expect(viewFor(s, "a2")!.phase).toMatchObject({ canFire: true });
  });
});

describe("eski kayıtlı oyun", () => {
  it("güncellemeden önce başlamış oyun yeni biçime çevrilir ve sürer", () => {
    const s = until(toFirstNight(newGame(BASIC)), inTurn("DUKTUR"));
    const { huntersFired: _h, ...rest } = s;
    const { protects: _p, seers: _s, drunks: _d, watches: _w, decoys: _c, done: _n, ...night } = s.night!;
    const { drunks: _dd, ...day } = s.day!;
    const old = { ...rest, hunterBulletUsed: true, lastProtected: "k", lastDrunk: null, day: { ...day, drunk: "e" }, night: { ...night, protect: null, seer: null, drunk: null, watch: null, confirmed: ["v"] } };
    const up = upgradeGame({ ...old, players: { ...old.players, a: { id: "a", role: "AVCI", alive: true, death: null, loverId: null } } } as unknown as GameState);
    expect(up).toMatchObject({ huntersFired: ["a"], lastProtected: { d: "k" }, lastDrunk: {}, day: { drunks: ["e"] }, night: { done: ["v"] } });
    expect(() => choose(up, "d", "k")).toThrow("seçilemez");
    expect(until(choose(up, "d", "e"), isDay(2)).phase.kind).toBe("DAY");
    expect(upgradeGame(s)).toBe(s); // yeni biçime dokunulmaz
  });
});

describe("gündüz sarhoş duyurusu", () => {
  it("anonstan sonra sarhoş herkese sessizce duyurulur, sonra tartışma başlar", () => {
    let s = toFirstNight(newGame(BASIC));
    s = send(s, { type: "NIGHT_PICK", by: "v", target: "k", now: now(s) }).state;
    s = until(s, inTurn("SARHOS"));
    s = choose(s, "s", "e");
    s = until(s, isDay(2));
    expect(viewFor(s, "b")!.phase).toMatchObject({ stage: "INTRO", drunkIds: [] });
    s = until(s, isDay(2, "DRUNK"));
    expect(viewFor(s, "b")!.phase).toMatchObject({ stage: "DRUNK", drunkIds: ["e"], canVote: false });
    expect(musicFor(s)).toBeNull();
    expect(nextDeadline(s)! - now(s)).toBe(5_650);
    s = until(s, isDay(2, "OPEN"));
    expect(musicFor(s)).toMatchObject({ bed: { cue: "DAY_MUSIC", loop: true }, fx: null }); // kısık tartışma müziği
  });

  it("sarhoş yoksa duyuru adımı olmaz", () => {
    const s = until(newGame(BASIC), isDay(1));
    expect(until(s, (x) => x.phase.kind === "DAY" && x.phase.stage !== "INTRO").phase).toMatchObject({ stage: "OPEN" });
  });
});

describe("sarhoş vampir eşitliği", () => {
  const CAST5: Record<PlayerId, RoleId> = { v: "VAMPIR", w: "VAMPIR", s: "SARHOS", k: "KOYLU", k2: "KOYLU" };
  /** Gece: vampirler k'yi öldürür (2–2 kalır), Sarhoş `drunk`'ı seçer. */
  const nightWith = (drunk: string) => {
    let s = toFirstNight(newGame(CAST5));
    s = send(s, { type: "NIGHT_PICK", by: "v", target: "k", now: now(s) }).state;
    s = until(s, inTurn("SARHOS"));
    s = choose(s, "s", drunk);
    return until(s, (x) => x.phase.kind === "GAME_OVER" || isDay(2)(x));
  };

  it("2 vampir – 2 köylüde vampirlerden biri sarhoşsa oyun bitmez, gündüz oylanır ve vampir asılabilir", () => {
    let s = nightWith("w");
    expect(s.phase).toMatchObject({ kind: "DAY", round: 2 });
    s = until(s, isDay(2, "OPEN"));
    expect(viewFor(s, "w")!.phase).toMatchObject({ canVote: false });
    for (const by of ["s", "k2", "v"]) s = send(s, { type: "DAY_VOTE", by, target: by === "v" ? "k2" : "w", now: now(s) }).state;
    s = until(s, (x) => x.phase.kind === "NIGHT" || x.phase.kind === "GAME_OVER");
    expect(s.players.w!.alive).toBe(false);
    expect(s.phase.kind).toBe("NIGHT"); // 1 vampir – 2 köylü: oyun sürer
  });

  it("sarhoş köylüyse eşitlikte vampirler kazanır", () => {
    expect(nightWith("k2").phase).toMatchObject({ kind: "GAME_OVER", result: { winner: "VAMPIR" } });
  });
});

describe("anons bitince sayaç ve şarkı", () => {
  it("anlatıcı 'bitti' deyince tur hemen başlar; yanlış anonsun haberi yok sayılır", () => {
    let s = until(newGame(BASIC), inTurn("DUKTUR", "ANNOUNCE"));
    const t0 = now(s);
    const timeout = nextDeadline(s)!;
    s = send(s, { type: "NARRATION_DONE", clip: "TURN_SLEEP_BEKCI", now: t0 + 500 }).state;
    expect(nextDeadline(s)).toBe(timeout);
    expect(musicFor(s)).toBeNull();
    s = send(s, { type: "NARRATION_DONE", clip: "TURN_NEXT_DUKTUR", now: t0 + 4200 }).state;
    expect(s.phase).toMatchObject({ turn: "DUKTUR", stage: "ACT", endsAt: t0 + 4200 + 30_000 });
    expect(musicFor(s)).toMatchObject({ bed: { cue: "DOCTOR_THEME", since: t0 + 4200 } });
  });

  it("sesli okunanlar yalnızca listedeki anonslardır ve sırayla gelir", () => {
    let s = newGame(BASIC);
    const clips: string[] = ["START"];
    const run = (ev: Parameters<typeof reduce>[1]) => {
      const r = reduce(s, ev);
      s = r.state;
      for (const e of r.effects) if (e.type === "NARRATE") clips.push(e.clip);
    };
    // Tanışma gecesi → Gündüz 1 → oylama → gece → sabah → Gündüz 2
    for (let i = 0; i < 300 && !(s.phase.kind === "DAY" && s.phase.round === 2); i++) run({ type: "TICK", now: nextDeadline(s)! });
    expect(clips.slice(1)).toEqual([
      "NIGHT_START", "VAMPIRES_WAKE", "EYES_CLOSE", "SETUP_WAKE",
      "DAY_START",
      "VOTE_CLOSED",
      "NIGHT_START",
      "TURN_WAKE_VAMPIR",
      "TURN_NEXT_DUKTUR",
      "TURN_NEXT_POLIS",
      "TURN_NEXT_SARHOS",
      "TURN_NEXT_BEKCI",
      "TURN_SLEEP_BEKCI", // yalnızca son turdan sonra ayrı kapanış
      "NIGHT_END",
      "DAY_START",
    ]);
  });

  it("gündüz anonsu bitince en az 3 sn yazı kalır, sonra sayaç açılır", () => {
    let s = until(newGame(BASIC), isDay(1));
    const t0 = now(s);
    s = send(s, { type: "NARRATION_DONE", clip: "DAY_START", now: t0 + 1000 }).state;
    expect(nextDeadline(s)).toBe(t0 + 3000);
  });
});

describe("ölü rolün turu canlı gibi görünür", () => {
  it("her seferinde rastgele 6–10 sn sürer (son sayım dahil)", () => {
    const lengths: number[] = [];
    for (let seed = 1; seed <= 25; seed++) {
      let s = newGame(BASIC, { seed });
      s = toFirstNight(s);
      s = send(s, { type: "REMOVE_PLAYER", playerId: "b", now: now(s) }).state;
      s = send(s, { type: "NIGHT_PICK", by: "v", target: "k", now: now(s) }).state;
      s = until(s, inTurn("BEKCI"));
      lengths.push(nextDeadline(s)! - now(s));
    }
    expect(Math.min(...lengths)).toBeGreaterThanOrEqual(6_000);
    expect(Math.max(...lengths)).toBeLessThanOrEqual(10_000);
    expect(new Set(lengths).size).toBeGreaterThan(5);
  });
});

describe("rol notu (basılı tutunca görünen son bilgi)", () => {
  it("Polis, Duktur, Bekçi ve Vampir son bilgisini sonraki turlarda da görür", () => {
    let s = toFirstNight(newGame(BASIC));
    s = choose(s, "v", "k");
    s = until(s, inTurn("DUKTUR"));
    s = choose(s, "d", "e");
    s = until(s, inTurn("POLIS"));
    s = choose(s, "p", "v");
    s = until(s, inTurn("BEKCI"));
    s = choose(s, "b", "k");
    s = until(s, isDay(2));
    const note = (id: string) => viewFor(s, id)!.me.note;
    expect(note("v")).toMatchObject({ kind: "KILL", target: "k" });
    expect(note("d")).toMatchObject({ kind: "SAVE", target: "e" });
    expect(note("p")).toMatchObject({ kind: "SEER", target: "v", result: "VAMPIR" });
    expect(note("b")).toMatchObject({ kind: "WATCH", target: "k", seen: "v" });
    expect(note("k")).toBeNull();
  });
});
