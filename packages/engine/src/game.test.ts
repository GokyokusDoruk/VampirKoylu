import { describe, expect, it } from "vitest";
import { GameError, createGame, makeConfig, nextDeadline, reduce } from "./game.ts";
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
/** Seçim + onay (Vampir / Duktur / Polis). */
const pickConfirm = (s: GameState, by: string, target: string, at = now(s)) =>
  reduce(reduce(s, { type: "NIGHT_PICK", by, target, now: at }).state, { type: "NIGHT_CONFIRM", by, now: at }).state;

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

  it("Sevgili varsa Sevgililer adımı eklenir ve partnerler birbirini görür", () => {
    let s = newGame({ v: "VAMPIR", a: "SEVGILI", b: "SEVGILI", k: "KOYLU", d: "DUKTUR" });
    s = until(s, (x) => x.phase.kind === "SETUP" && x.phase.step === "LOVERS_LOOK");
    expect(viewFor(s, "a")!.phase).toMatchObject({ kind: "SETUP", reveal: ["b"] });
    expect(viewFor(s, "k")!.phase).toMatchObject({ kind: "SETUP", reveal: null });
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

  it("erken seçimde tur 20. saniyede biter; 20 sn sonra seçilirse hemen biter", () => {
    let s = until(toFirstNight(newGame(BASIC)), inTurn("DUKTUR"));
    const t0 = now(s);
    s = send(s, { type: "NIGHT_PICK", by: "d", target: "k", now: t0 + 3000 }).state;
    expect(s.phase).toMatchObject({ turn: "DUKTUR", stage: "ACT", endsAt: t0 + 30_000 }); // onaysız seçim turu kısaltmaz
    s = send(s, { type: "NIGHT_CONFIRM", by: "d", now: t0 + 3000 }).state;
    expect(s.phase).toMatchObject({ turn: "DUKTUR", stage: "ACT", endsAt: t0 + 20_000 });

    s = until(s, inTurn("POLIS"));
    const t1 = now(s);
    s = pickConfirm(s, "p", "v", t1 + 25_000);
    expect(s.phase).toMatchObject({ turn: "POLIS", stage: "CLOSE" });
  });

  it("sahibi ölü rolün turu yine oynanır ve 20–30 sn sürer", () => {
    let s = toFirstNight(newGame(BASIC));
    s = send(s, { type: "REMOVE_PLAYER", playerId: "p", now: now(s) }).state;
    s = until(s, inTurn("POLIS"));
    const duration = nextDeadline(s)! - now(s);
    expect(duration).toBeGreaterThanOrEqual(20_000);
    expect(duration).toBeLessThanOrEqual(30_000);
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
    s = pickConfirm(s, "d", "k");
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
    s = send(s, { type: "NIGHT_PICK", by: "s", target: "e", now: now(s) }).state;
    s = until(s, isDay(2));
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
    s = pickConfirm(s, "p", "k");
    expect(viewFor(s, "p")!.phase).toMatchObject({ myTurn: { result: { kind: "SEER", target: "k", result: "KOYLU" } } });
    s = until(s, inTurn("SARHOS"));
    expect(viewFor(s, "p")!.phase).toMatchObject({ myTurn: null });
  });

  it("Bekçi hedefe gelenlerden birini görür; kimse gelmediyse null", () => {
    let s = toFirstNight(newGame(BASIC));
    s = send(s, { type: "NIGHT_PICK", by: "v", target: "k", now: now(s) }).state;
    s = until(s, inTurn("BEKCI"));
    s = send(s, { type: "NIGHT_PICK", by: "b", target: "k", now: now(s) }).state;
    expect(viewFor(s, "b")!.phase).toMatchObject({ myTurn: { result: { kind: "WATCH", target: "k", seen: "v" } } });

    let t = until(toFirstNight(newGame(BASIC)), inTurn("BEKCI"));
    t = send(t, { type: "NIGHT_PICK", by: "b", target: "e", now: now(t) }).state;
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
    s = pickConfirm(s, "d", "k");
    s = until(s, (x) => x.phase.kind === "DAWN");
    expect(viewFor(s, "k")!.phase).toMatchObject({ kind: "DAWN", doctorSaved: true, nobodyDied: false });
    expect(s.players.k!.alive).toBe(true);
  });

  it("o gece ölen Duktur'un koruması yine geçerlidir (ölümler sabah uygulanır)", () => {
    let s = toFirstNight(newGame({ ...BASIC, x: "KOYLU" }));
    s = send(s, { type: "NIGHT_PICK", by: "v", target: "d", now: now(s) }).state;
    s = until(s, inTurn("DUKTUR"));
    s = pickConfirm(s, "d", "k");
    expect(s.night!.protect).toBe("k");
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
  it("gece ambiyansı altta; Duktur turunda yerine tema, Polis turunda üstüne tema gelir", () => {
    let s = toFirstNight(newGame(BASIC));
    expect(musicFor(s)).toMatchObject({ bed: { cue: "NIGHT_AMBIENCE", volume: 0.5, loop: true }, fx: null });
    const nightStart = s.nightStartedAt;
    s = until(s, inTurn("DUKTUR"));
    expect(musicFor(s)).toMatchObject({ bed: { cue: "DOCTOR_THEME", loop: true }, fx: null });
    s = until(s, inTurn("DUKTUR", "CLOSE"));
    expect(musicFor(s)!.bed!.cue).toBe("NIGHT_AMBIENCE"); // tur bitince şarkı biter
    s = until(s, inTurn("POLIS"));
    expect(musicFor(s)).toMatchObject({ bed: { cue: "NIGHT_AMBIENCE", since: nightStart }, fx: { cue: "POLICE_THEME", loop: true } });
  });

  it("gündüz giriş sesi 2 kez (1 tekrar) çalar; sayaç başlayınca gündüz müziği altta girer ve giriş sürer", () => {
    let s = toFirstNight(newGame(BASIC));
    s = send(s, { type: "NIGHT_PICK", by: "v", target: "k", now: now(s) }).state;
    s = until(s, isDay(2));
    const intro = musicFor(s)!;
    expect(intro).toMatchObject({ bed: null, fx: { cue: "DAY_INTRO", plays: 2, loop: false } });
    s = until(s, isDay(2, "OPEN"));
    expect(musicFor(s)).toMatchObject({ bed: { cue: "DAY_LOOP", volume: 0.5 }, fx: { cue: "DAY_INTRO", since: intro.fx!.since } });
  });

  it("sabah: gece ölüm → 'gece ölünce' sesi zincir boyunca; Duktur kurtardıysa yüksek alkış", () => {
    let s = toFirstNight(newGame(BASIC));
    s = send(s, { type: "NIGHT_PICK", by: "v", target: "k", now: now(s) }).state;
    s = until(s, (x) => x.phase.kind === "DAWN");
    const dawn = musicFor(s)!.fx!;
    expect(dawn).toMatchObject({ cue: "NIGHT_KILL", plays: 2 });
    s = until(s, (x) => x.phase.kind === "DEATH_CHAIN" && x.phase.chain.frame?.kind === "ROLE");
    expect(musicFor(s)!.fx).toMatchObject({ cue: "NIGHT_KILL", since: dawn.since }); // köylü: aynı ses kesilmez

    let d = toFirstNight(newGame(BASIC));
    d = send(d, { type: "NIGHT_PICK", by: "v", target: "k", now: now(d) }).state;
    d = until(d, inTurn("DUKTUR"));
    d = reduce(reduce(d, { type: "NIGHT_PICK", by: "d", target: "k", now: now(d) }).state, { type: "NIGHT_CONFIRM", by: "d", now: now(d) }).state;
    d = until(d, (x) => x.phase.kind === "DAWN");
    expect(musicFor(d)!.fx).toMatchObject({ cue: "APPLAUSE", plays: 2 });
    expect(musicFor(d)!.fx!.volume).toBeGreaterThan(1);
  });

  it("vampir ölünce 'VAMPİRDİ' ile 15 sn'lik ses; Enişte sesi 1 tekrar", () => {
    let s = until(newGame({ v: "VAMPIR", w: "VAMPIR", a: "AVCI", d: "DUKTUR", p: "POLIS", k: "KOYLU", m: "KOYLU", n: "KOYLU" }), isDay(1, "OPEN"));
    s = reduce(s, { type: "HUNTER_FIRE", by: "a", now: now(s) }).state;
    s = reduce(s, { type: "HUNTER_TARGET", by: "a", target: "w", now: now(s) }).state;
    s = until(s, (x) => x.phase.kind === "DEATH_CHAIN" && x.phase.chain.frame?.kind === "ROLE");
    expect(musicFor(s)!.fx).toMatchObject({ cue: "VAMPIRE_DEATH", maxMs: 15_000, plays: 1 });

    let e = until(newGame({ v: "VAMPIR", a: "AVCI", e: "KUCUK_ENISTE", d: "DUKTUR", k: "KOYLU", m: "KOYLU" }), isDay(1, "OPEN"));
    e = reduce(e, { type: "HUNTER_FIRE", by: "a", now: now(e) }).state;
    e = reduce(e, { type: "HUNTER_TARGET", by: "a", target: "e", now: now(e) }).state;
    e = until(e, (x) => x.phase.kind === "DEATH_CHAIN" && x.phase.chain.frame?.kind === "ROLE");
    expect(musicFor(e)!.fx).toMatchObject({ cue: "ENISTE_DEATH", plays: 2 });
  });
});

describe("onaylama ve rastgele kurban", () => {
  it("Duktur seçip onaylamazsa kimseyi korumamış sayılır", () => {
    let s = toFirstNight(newGame(BASIC));
    s = send(s, { type: "NIGHT_PICK", by: "v", target: "k", now: now(s) }).state;
    s = until(s, inTurn("DUKTUR"));
    s = send(s, { type: "NIGHT_PICK", by: "d", target: "k", now: now(s) }).state;
    s = until(s, (x) => x.phase.kind === "DAWN");
    expect(s.phase).toMatchObject({ doctorSaved: false, deaths: [{ playerId: "k" }] });
  });

  it("Polis onaylamazsa sonuç görmez; onaylayınca görür ve seçim değişmez", () => {
    let s = until(toFirstNight(newGame(BASIC)), inTurn("POLIS"));
    s = send(s, { type: "NIGHT_PICK", by: "p", target: "k", now: now(s) }).state;
    s = send(s, { type: "NIGHT_PICK", by: "p", target: "v", now: now(s) }).state; // fikir değiştirdi
    expect(viewFor(s, "p")!.phase).toMatchObject({ myTurn: { myPick: "v", confirmed: false, result: null } });
    s = send(s, { type: "NIGHT_CONFIRM", by: "p", now: now(s) }).state;
    expect(viewFor(s, "p")!.phase).toMatchObject({ myTurn: { confirmed: true, result: { target: "v", result: "VAMPIR" } } });
    expect(() => send(s, { type: "NIGHT_PICK", by: "p", target: "k", now: now(s) })).toThrow("onayladın");
  });

  it("tüm vampirler onaylayınca tur 20. saniyede biter; biri onaylamazsa 30 sn sürer", () => {
    const roles: Record<string, RoleId> = { v1: "VAMPIR", v2: "VAMPIR", a: "KOYLU", b: "KOYLU", c: "KOYLU", d: "DUKTUR", e: "POLIS" };
    let s = toFirstNight(newGame(roles));
    const t0 = now(s);
    s = pickConfirm(s, "v1", "a", t0 + 2000);
    s = send(s, { type: "NIGHT_PICK", by: "v2", target: "a", now: t0 + 2000 }).state;
    expect(s.phase).toMatchObject({ endsAt: t0 + 30_000 });
    expect(viewFor(s, "v2")!.phase).toMatchObject({ myTurn: { alliesConfirmed: ["v1"], confirmed: false } });
    s = send(s, { type: "NIGHT_CONFIRM", by: "v2", now: t0 + 2000 }).state;
    expect(s.phase).toMatchObject({ endsAt: t0 + 20_000 });
  });

  it("vampirler hiç oy vermezse rastgele bir köylü ölür", () => {
    let s = toFirstNight(newGame(BASIC));
    s = until(s, inTurn("DUKTUR"));
    expect(s.night!.vampireTarget).not.toBeNull();
    expect(s.players[s.night!.vampireTarget!]!.role).not.toBe("VAMPIR");
  });
});
