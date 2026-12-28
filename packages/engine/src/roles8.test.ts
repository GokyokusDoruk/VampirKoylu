// docs/01 §18: Avukat, Büyücü, Kahveci, Çoban, Postacı, Tarikatçı
import { describe, expect, it } from "vitest";
import { validateRoleCounts } from "./distribution.ts";
import { MAX_LETTER_LENGTH, createGame, makeConfig, nextDeadline, reduce, upgradeGame } from "./game.ts";
import type { Effect } from "./protocol.ts";
import type { GameState, PlayerId, RoleId } from "./types.ts";
import { musicFor, publicStatus, viewFor } from "./view.ts";

type Cast = Record<PlayerId, RoleId>;
const newGame = (cast: Cast, chaos = false) =>
  createGame({
    id: "g",
    playerIds: Object.keys(cast),
    assignment: { roles: cast, lovers: null, rng: 1 },
    config: makeConfig({ dayDurationMs: 120_000, nightTurnMaxMs: 30_000, nightTurnMinMs: 20_000, votingMode: "CLOSED", customRoles: null, chaos }),
    now: 0,
  }).state;
const tick = (s: GameState) => reduce(s, { type: "TICK", now: nextDeadline(s)! });
function until(state: GameState, pred: (s: GameState) => boolean, effects: Effect[] = []): GameState {
  let s = state;
  for (let i = 0; i < 400 && !pred(s); i++) {
    const step = tick(s);
    s = step.state;
    effects.push(...step.effects);
  }
  if (!pred(s)) throw new Error(JSON.stringify(s.phase));
  return s;
}
const t = (s: GameState) => s.phaseStartedAt;
const pick = (s: GameState, by: string, target: string) => reduce(s, { type: "NIGHT_PICK", by, target, now: t(s) }).state;
const letter = (s: GameState, by: string, text: string) => reduce(s, { type: "LETTER", by, text, now: t(s) }).state;
const vote = (s: GameState, by: string, target: string) => reduce(s, { type: "DAY_VOTE", by, target, now: t(s) }).state;
const defend = (s: GameState, by: string, target: string, at = t(s)) => reduce(s, { type: "DEFEND", by, target, now: at }).state;
const frame = (kind: string) => (s: GameState) => s.phase.kind === "DEATH_CHAIN" && s.phase.chain.frame?.kind === kind;
const turn = (k: string, round = 1) => (s: GameState) => s.phase.kind === "NIGHT" && s.phase.turn === k && s.phase.stage === "ACT" && s.phase.round === round;
const day = (round: number, stage = "OPEN") => (s: GameState) => s.phase.kind === "DAY" && s.phase.round === round && s.phase.stage === stage;
const reveal = (stage: string) => (s: GameState) => s.phase.kind === "VOTE_REVEAL" && s.phase.stage === stage;
const chaos = (stage: string) => (s: GameState) => s.phase.kind === "NIGHT_CHAOS" && s.phase.stage === stage;
const over = (s: GameState) => s.phase.kind === "GAME_OVER";
const phase = (s: GameState, id: string) => viewFor(s, id)!.phase as unknown as Record<string, unknown>;
const options = (s: GameState, id: string) => (phase(s, id).myTurn as { options: string[] }).options;

describe("Kahveci", () => {
  const CAST: Cast = { v: "VAMPIR", v2: "VAMPIR", h: "KAHVECI", d: "DUKTUR", p: "POLIS", y: "YEDEK_POLIS", k: "KOYLU", k2: "KOYLU", k3: "KOYLU" };

  it("kahvedeki rolünü oynayamaz ama turu yine anons edilip oynanır", () => {
    const effects: Effect[] = [];
    const { y: _, ...cast } = CAST; // Yedek Polis yok: görevi devralan olmaz
    let s = pick(until(newGame(cast), turn("KAHVECI")), "h", "p");
    s = until(s, turn("POLIS"), effects);
    expect(effects).toContainEqual({ type: "NARRATE", clip: "TURN_NEXT_POLIS" });
    expect(phase(s, "p")).toMatchObject({ cafe: true, myTurn: null, policeMates: null });
    expect(() => pick(s, "p", "v")).toThrow("Kahvedesin");
    const wait = nextDeadline(s)! - t(s);
    expect(wait).toBeGreaterThanOrEqual(6_000);
    expect(wait).toBeLessThanOrEqual(10_000);
    expect(viewFor(s, "p")!.me.note).toEqual({ kind: "CAFE", round: 1 });
  });

  it("gecenin ilk turu Kahveci'nindir; kendini seçemez", () => {
    const s = until(newGame(CAST), (x) => x.phase.kind === "NIGHT" && x.phase.stage === "ACT");
    expect(s.phase).toMatchObject({ turn: "KAHVECI" });
    expect(options(s, "h")).not.toContain("h");
    expect(() => pick(s, "h", "h")).toThrow("seçilemez");
  });

  it("kahvedeki kimsenin hedefi olamaz", () => {
    let s = until(pick(until(newGame(CAST), turn("KAHVECI")), "h", "k"), turn("VAMPIR"));
    expect(options(s, "v")).not.toContain("k");
    expect(() => pick(s, "v", "k")).toThrow("seçilemez");
    s = until(s, turn("DUKTUR"));
    expect(options(s, "d")).not.toContain("k");
    s = until(s, turn("POLIS"));
    expect(options(s, "p")).not.toContain("k");
    s = until(s, day(2));
    expect(s.players.k!.alive).toBe(true);
  });

  it("sonra uyanan herkes kahvedekini görür; kahvedeki, uyumakta olan ve Kahveci'nin turundakiler görmez", () => {
    let s = pick(until(newGame(CAST), turn("KAHVECI")), "h", "k");
    expect(phase(s, "h").cafeGuests).toEqual([]);
    s = until(s, turn("VAMPIR"));
    expect(phase(s, "v").cafeGuests).toEqual(["k"]);
    for (const id of ["k", "k2", "d"]) expect(phase(s, id).cafeGuests).toEqual([]);
    s = until(s, turn("POLIS"));
    for (const id of ["p", "y"]) expect(phase(s, id).cafeGuests).toEqual(["k"]);
    s = until(s, turn("VAMPIR", 2)); // ertesi gece kimse kapatılmadı
    expect(phase(s, "v").cafeGuests).toEqual([]);
    const own = until(pick(until(newGame(CAST), turn("KAHVECI")), "h", "v"), turn("VAMPIR"));
    expect(phase(own, "v")).toMatchObject({ cafe: true, cafeGuests: [] });
    expect(phase(own, "v2").cafeGuests).toEqual(["v"]);
  });

  it("kahvedeki vampir oylamaya katılmaz; diğer vampir tek başına seçer", () => {
    let s = until(pick(until(newGame(CAST), turn("KAHVECI")), "h", "v"), turn("VAMPIR"));
    expect(phase(s, "v")).toMatchObject({ cafe: true, myTurn: null });
    expect(() => pick(s, "v", "k")).toThrow("Kahvedesin");
    s = pick(s, "v2", "k2");
    expect(nextDeadline(s)! - t(s)).toBe(3_000); // kahvedeki vampir beklenmez
    expect(until(s, day(2)).players.k2!.alive).toBe(false);
  });

  it("tek vampir kahvedeyse o gece kimse ölmez; aynı kişi üst üste kapatılamaz", () => {
    const { v2: _, ...one } = CAST;
    let s = until(pick(until(newGame(one), turn("KAHVECI")), "h", "v"), day(2));
    expect(Object.values(s.players).every((x) => x.alive)).toBe(true);
    s = until(s, turn("KAHVECI", 2));
    expect(options(s, "h")).not.toContain("v");
    expect(until(s, turn("VAMPIR", 2)).phase).toMatchObject({ turn: "VAMPIR" });
  });

  it("kaos gecesi: kahve gece sonunda uygulanır, önceden belli olmaz", () => {
    let s = until(newGame(CAST, true), chaos("ACT"));
    s = pick(pick(pick(pick(s, "h", "k"), "v", "k"), "v2", "k"), "p", "k");
    expect(options(s, "d")).toContain("k");
    expect(phase(s, "p")).toMatchObject({ myTurn: { done: true, result: null } });
    expect(viewFor(s, "p")!.me.note).toBeNull();
    s = until(s, chaos("RESULT"));
    expect(phase(s, "k")).toMatchObject({ myTurn: { result: { kind: "CAFE" } } });
    expect(phase(s, "p")).toMatchObject({ myTurn: { result: { kind: "MISSED", target: "k" } } });
    s = until(s, day(2));
    expect(Object.values(s.players).every((x) => x.alive)).toBe(true);
  });

  it("kaos gecesi: kahvedekinin hamlesi silinir", () => {
    let s = until(newGame(CAST, true), chaos("ACT"));
    s = pick(pick(pick(pick(s, "h", "d"), "d", "k"), "v", "k"), "v2", "k");
    expect(until(s, day(2)).players.k!.alive).toBe(false);
  });
});

describe("Büyücü", () => {
  const CAST: Cast = { v: "VAMPIR", w: "KURT_ADAM", b: "BUYUCU", p: "POLIS", y: "YEDEK_POLIS", k: "KOYLU", k2: "KOYLU", k3: "KOYLU", k4: "KOYLU" };
  const ask = (curse: string | null, asked: string) => {
    let s = until(newGame(CAST), turn("BUYUCU"));
    if (curse) s = pick(s, "b", curse);
    return pick(until(s, turn("POLIS")), "p", asked);
  };
  const result = (s: GameState) => (phase(s, "p").myTurn as { result: { result: string } }).result.result;

  it("Polis'ten önce uyanır; Polis büyülüyü ters görür, seçmezse kimse büyülenmez", () => {
    expect([result(ask("k", "k")), result(ask("v", "v")), result(ask("w", "w"))]).toEqual(["VAMPIR", "KOYLU", "VAMPIR"]);
    expect([result(ask("k", "v")), result(ask("k", "w")), result(ask(null, "k"))]).toEqual(["VAMPIR", "KOYLU", "KOYLU"]);
    expect(viewFor(ask("k", "k"), "p")!.doubts).toEqual({ wolf: true, curse: true });
  });

  it("köylü takımındadır: vampirlerle tanışmaz, onu öldürebilirler; kendini ve önceki geceninkini seçemez", () => {
    const look = until(newGame(CAST), (x) => x.phase.kind === "SETUP" && x.phase.step === "VAMPIRES_LOOK");
    expect(phase(look, "b").reveal).toBeNull();
    expect(phase(look, "v").reveal).toEqual(["w"]);
    let s = until(newGame(CAST), turn("BUYUCU"));
    expect(() => pick(s, "b", "b")).toThrow("seçilemez");
    s = until(pick(s, "b", "k"), turn("VAMPIR"));
    expect(options(s, "v")).toContain("b");
    s = until(pick(pick(s, "v", "k4"), "w", "k4"), turn("BUYUCU", 2));
    expect(options(s, "b")).not.toContain("k");
    s = pick(until(s, turn("POLIS", 2)), "p", "k"); // büyü bir gece sürer
    expect(result(s)).toBe("KOYLU");
  });

  it("kaosta Polis Büyücü'den önce seçse de sonuç gece sonunda ters çıkar", () => {
    const s = pick(pick(until(newGame(CAST, true), chaos("ACT")), "p", "k"), "b", "k");
    expect(phase(until(s, chaos("RESULT")), "p")).toMatchObject({ myTurn: { result: { kind: "SEER", result: "VAMPIR" } } });
  });
});

describe("Polis ve Yedek Polis görevi", () => {
  const CAST: Cast = { v: "VAMPIR", p: "POLIS", y: "YEDEK_POLIS", k: "KOYLU", k2: "KOYLU", k3: "KOYLU" };

  it("Polis yaşarken Yedek araştıramaz; ölünce devralır, eski bilgiler ona geçmez", () => {
    for (const isChaos of [false, true]) {
      const act = (r: number) => (isChaos ? (x: GameState) => chaos("ACT")(x) && x.round === r : turn("POLIS", r));
      let s = isChaos ? until(newGame(CAST, true), act(1)) : until(newGame(CAST), turn("VAMPIR"));
      s = until(pick(s, "v", "p"), act(1));
      if (!isChaos) expect(() => pick(s, "y", "k")).toThrow("sıran değil");
      expect(phase(s, "y").policeMates).toEqual([{ id: "p", role: "POLIS" }]);
      s = until(pick(s, "p", "v"), day(2));
      expect(viewFor(s, "p")!.me.seen).toEqual({ v: "VAMPIR" });
      expect(viewFor(s, "y")!.me.seen).toEqual({});
      s = pick(until(s, act(2)), "y", "k");
      expect(phase(s, "y")).toMatchObject({ myTurn: { done: true, result: { kind: "SEER", target: "k", result: "KOYLU" } } });
      s = until(s, (x) => x.phase.kind === "DAWN" || over(x));
      expect(viewFor(s, "y")!.me.seen).toEqual({ k: "KOYLU" });
      for (const id of ["v", "k"]) expect(viewFor(s, id)!.me.seen).toEqual({});
    }
  });

  const CAFE: Cast = { ...CAST, h: "KAHVECI", b: "BUYUCU", k4: "KOYLU" };

  it("Polis kahvedeyse o gece Yedek sorgular; Polis çıkınca görev geri döner", () => {
    let s = until(pick(until(newGame(CAFE), turn("KAHVECI")), "h", "p"), turn("POLIS"));
    expect(phase(s, "p")).toMatchObject({ cafe: true, myTurn: null, policeDuty: null });
    expect(phase(s, "y")).toMatchObject({ cafe: false, policeDuty: "CAFE", policeMates: [{ id: "p", role: "POLIS" }] });
    expect(options(s, "y")).not.toContain("p");
    expect(phase(s, "k")).toMatchObject({ policeDuty: null, myTurn: null });
    s = pick(s, "y", "v");
    expect(phase(s, "y")).toMatchObject({ myTurn: { done: true, result: { target: "v", result: "VAMPIR" } } });
    s = until(s, day(2));
    expect([viewFor(s, "y")!.me.seen, viewFor(s, "p")!.me.seen]).toEqual([{ v: "VAMPIR" }, {}]);
    if (s.players.p!.alive && s.players.y!.alive) {
      s = until(s, turn("POLIS", 2));
      expect(phase(s, "y")).toMatchObject({ myTurn: null, policeDuty: null });
      expect(options(s, "p")).toContain("v");
    }
  });

  it("kaos gecesi: Yedek de seçer; Polis kahvede çıkarsa seçimi (büyüyle birlikte) sorgu sayılır", () => {
    const night = (coffee: string, asked: string) => {
      let s = until(newGame(CAFE, true), chaos("ACT"));
      expect(phase(s, "y")).toMatchObject({ policeDuty: "MAYBE" });
      expect(options(s, "y")).not.toContain("p");
      s = pick(pick(pick(pick(s, "h", coffee), "b", "k"), "p", "v"), "v", "k2");
      const waiting = nextDeadline(s)!;
      s = pick(s, "y", asked);
      expect(nextDeadline(s)!).toBeLessThan(waiting); // Yedek beklenir
      expect(phase(s, "y")).toMatchObject({ policeDuty: "MAYBE", myTurn: { done: true, result: null } });
      return until(s, chaos("RESULT"));
    };
    let s = night("p", "k");
    expect(phase(s, "y")).toMatchObject({ policeDuty: "CAFE", myTurn: { result: { kind: "SEER", target: "k", result: "VAMPIR" } } });
    expect(phase(s, "p")).toMatchObject({ myTurn: { result: { kind: "CAFE" } } });
    expect(viewFor(until(s, day(2)), "y")!.me.seen).toEqual({ k: "VAMPIR" });
    s = night("k3", "k");
    expect(phase(s, "y")).toMatchObject({ policeDuty: null, myTurn: { result: null } });
    expect(phase(s, "p")).toMatchObject({ myTurn: { result: { kind: "SEER", target: "v" } } });
    s = night("y", "k");
    expect(phase(s, "y")).toMatchObject({ policeDuty: null, myTurn: { result: { kind: "CAFE" } } });
    expect(viewFor(until(s, day(2)), "y")!.me.seen).toEqual({});
  });
});

describe("Avukat", () => {
  const CAST: Cast = { v: "VAMPIR", a: "AVUKAT", d: "DUKTUR", c: "AVCI", g: "DEDIKODUCU", k: "KOYLU", k2: "KOYLU", k3: "KOYLU", k4: "KOYLU" };

  it("tartışmada müvekkil seçer: oylar iade edilir, ona oy verilemez, 30 sn eklenir; adı görünmez", () => {
    let s = vote(vote(until(newGame(CAST), day(1)), "k", "v"), "k2", "k3");
    expect(phase(s, "a").canDefend).toBe(true);
    for (const id of ["v", "k"]) expect(phase(s, id).canDefend).toBe(false);
    expect(() => defend(s, "v", "k")).toThrow("Savunma");
    expect(() => defend(s, "a", "a")).toThrow("Kendini");
    const effects = reduce(s, { type: "DEFEND", by: "a", target: "v", now: t(s) + 20_000 }).effects;
    expect(effects).toEqual([{ type: "NARRATE", clip: "LAWYER", who: ["v"] }]);
    s = defend(s, "a", "v", t(s) + 20_000);
    expect(phase(s, "k")).toMatchObject({ stage: "DEFENSE", defended: "v", votedCount: 0 });
    expect(musicFor(s)!.fx!.cue).toBe("LAWYER_1");
    expect(musicFor({ ...s, lawyerSong: 1 })!.fx!.cue).toBe("LAWYER_2");
    expect(nextDeadline(reduce(s, { type: "NARRATION_DONE", clip: "LAWYER", now: t(s) + 4_000 }).state)! - t(s)).toBe(10_000); // şarkı bitene kadar
    expect(JSON.stringify(viewFor(s, "k"))).not.toContain("AVUKAT");
    s = until(s, day(1));
    expect(s.phase).toMatchObject({ endsAt: t(s) + 120_000 - 20_000 + 30_000 });
    expect(() => vote(s, "k", "v")).toThrow("Avukat");
    expect(() => defend(s, "a", "k")).toThrow("kullandın");
    s = until(vote(s, "k", "k3"), turn("VAMPIR"));
    expect([s.players.v!.alive, s.players.k3!.alive]).toEqual([true, false]);
    s = until(s, day(2));
    expect(phase(s, "k").defended).toBeNull(); // koruma bir gündüz sürer
  });

  it("asılacak kişiyi kurtarır: gündüz 1 dakikayla sürer, yeniden oylanır; kendini kurtaramaz", () => {
    const hang = (target: string) => until(vote(until(newGame(CAST), day(1)), "k", target), reveal("SUSPENSE"));
    expect(phase(hang("a"), "a").defense).toBeNull();
    expect(() => defend(hang("a"), "a", "a")).toThrow("Kendini");
    let s = hang("v");
    expect(nextDeadline(s)! - t(s)).toBe(5_000);
    expect(phase(s, "a").defense).toBe("READY");
    expect(() => defend(s, "a", "k")).toThrow("savunamazsın");
    s = defend(s, "a", "v");
    expect([phase(s, "a").defense, phase(s, "k").defense]).toEqual(["USED", null]);
    s = until(s, day(1));
    expect(s.phase).toMatchObject({ endsAt: t(s) + 60_000 });
    s = until(vote(s, "k", "k2"), reveal("SUSPENSE"));
    expect(phase(s, "a").defense).toBeNull();
    s = until(s, turn("VAMPIR"));
    expect([s.players.v!.alive, s.players.k2!.alive]).toEqual([true, false]);
  });

  it("rol oyundaysa sahibi ölmüş olsa da oylar kesinleşince 10 sn sayılır", () => {
    let s = until(newGame(CAST), day(1));
    s = { ...s, players: { ...s.players, a: { ...s.players.a!, alive: false } } };
    for (const id of ["v", "d", "c", "g", "k", "k2", "k3", "k4"]) if (s.phase.kind === "DAY" && !s.day!.lastCall) s = vote(s, id, "__SKIP__");
    expect(s.phase).toMatchObject({ kind: "DAY", endsAt: t(s) + 10_000 });
  });

  it("müvekkile dedikodu oyu işlemez; Avcı onu yine vurabilir", () => {
    let s = until(pick(until(newGame(CAST), turn("DEDIKODUCU")), "g", "k"), day(2));
    s = until(defend(s, "a", "k"), day(2));
    expect((phase(s, "a").tally as Record<string, number>).k).toBeUndefined();
    s = reduce(s, { type: "HUNTER_FIRE", by: "c", now: t(s) }).state;
    s = until(s, (x) => x.phase.kind === "HUNTER_AIM" && x.phase.stage === "AIM");
    s = until(reduce(s, { type: "HUNTER_TARGET", by: "c", target: "k", now: t(s) }).state, (x) => x.phase.kind !== "HUNTER_AIM");
    expect(s.players.k!.alive).toBe(false);
  });

  it("gece uyanmaz; vampirler onu öldürebilir", () => {
    const s = until(newGame(CAST), turn("VAMPIR"));
    expect(phase(s, "a").myTurn).toBeNull();
    expect(until(pick(s, "v", "a"), day(2)).players.a!.alive).toBe(false);
  });
});

describe("Çoban", () => {
  const CAST: Cast = { v: "VAMPIR", w: "KURT_ADAM", c: "COBAN", e: "KUCUK_ENISTE", a: "AVCI", k: "KOYLU", k2: "KOYLU", k3: "KOYLU", k4: "KOYLU" };
  const expose = (s: GameState, target: string) => reduce(s, { type: "SHEPHERD_PICK", by: "c", target, now: t(s) }).state;
  const hanged = () => until(vote(until(newGame(CAST), day(1)), "k", "c"), frame("SHEPHERD_PICK"));

  it("asılınca ölmeden önce birini seçer, gerçek rolü herkese açıklanır", () => {
    const s = hanged();
    expect(nextDeadline(s)! - t(s)).toBe(10_000);
    expect(phase(s, "c").shepherd).toMatchObject({ amCoban: true, target: null });
    expect(viewFor(s, "c")!.allRoles).toBeNull(); // seçerken rolleri göremez
    expect(phase(s, "k").shepherd).toMatchObject({ amCoban: false });
    expect(() => reduce(s, { type: "SHEPHERD_PICK", by: "k", target: "v", now: t(s) })).toThrow("sırası");
    const show = (target: string) => phase(until(expose(s, target), frame("SHEPHERD")), "k").frame;
    for (const id of ["v", "w", "a", "k"]) expect(show(id)).toEqual({ kind: "SHEPHERD", playerId: "c", target: id, role: CAST[id] });
    expect(until(expose(s, "v"), frame("ROLE")).players.c!.alive).toBe(false);
  });

  it("seçerken şarkısı çalar, seçimden sonra susar", () => {
    const s = hanged();
    expect(musicFor(s)!.fx).toMatchObject({ cue: "SHEPHERD_SONG", since: t(s), until: t(s) + 10_000 });
    const chosen = expose(s, "v");
    expect(musicFor(chosen)!.fx).toMatchObject({ cue: "SHEPHERD_SONG", until: t(s) + 3_000 });
    expect(musicFor(until(chosen, frame("SHEPHERD")))).toBeNull();
  });

  it("seçmezse açıklama olmaz; gece vampirler öldürürse yeteneği çalışmaz", () => {
    const quiet = (s: GameState, end: (x: GameState) => boolean, kinds: string[]) => {
      for (let i = 0; i < 80 && !end(s); i++) {
        s = tick(s).state;
        for (const k of kinds) expect(frame(k)(s)).toBe(false);
      }
    };
    quiet(hanged(), turn("VAMPIR"), ["SHEPHERD"]);
    const s = until(newGame(CAST), turn("VAMPIR"));
    quiet(pick(pick(s, "v", "c"), "w", "c"), day(2), ["SHEPHERD_PICK", "SHEPHERD"]);
  });

  it("Avcı vurunca ve gece ölen Küçük Enişte götürünce de çalışır", () => {
    let s = until(newGame(CAST), day(1));
    s = until(reduce(s, { type: "HUNTER_FIRE", by: "a", now: t(s) }).state, (x) => x.phase.kind === "HUNTER_AIM" && x.phase.stage === "AIM");
    s = reduce(s, { type: "HUNTER_TARGET", by: "a", target: "c", now: t(s) }).state;
    expect(phase(until(expose(until(s, frame("SHEPHERD_PICK")), "v"), frame("SHEPHERD")), "k").frame).toMatchObject({ role: "VAMPIR" });
    let n = until(newGame(CAST), turn("VAMPIR"));
    n = until(pick(pick(n, "v", "e"), "w", "e"), frame("REVENGE"));
    n = until(reduce(n, { type: "REVENGE_PICK", by: "e", target: "c", now: t(n) }).state, frame("SHEPHERD_PICK"));
    expect(phase(until(expose(n, "v"), frame("SHEPHERD")), "k").frame).toMatchObject({ role: "VAMPIR" });
  });
});

describe("Postacı", () => {
  const CAST: Cast = { v: "VAMPIR", m: "POSTACI", d: "DUKTUR", k: "KOYLU", k2: "KOYLU", k3: "KOYLU" };
  const writing = () => pick(until(newGame(CAST), turn("POSTACI")), "m", "k");

  it("yazarken kendi şarkısı tekrarlanarak çalar", () => {
    expect(musicFor(writing())!.bed).toMatchObject({ cue: "POSTMAN_TURN", plays: 3 });
  });

  it("mektup gündüz başladıktan sonra, tartışmadan önce herkese okunur; kimin yazdığı görünmez", () => {
    let s = writing();
    expect(phase(s, "m")).toMatchObject({ myTurn: { done: false, firstPick: "k" } });
    s = letter(s, "m", "  Dün gece\n seni   gördüm  ");
    expect(phase(s, "m")).toMatchObject({ myTurn: { done: true, myPick: "k" } });
    const effects: Effect[] = [];
    s = until(s, day(2, "MAIL"), effects);
    expect(effects.some((e) => e.type === "NARRATE" && e.clip === "LETTER")).toBe(false);
    expect(nextDeadline(s)! - t(s)).toBe(10_000);
    expect(musicFor(s)).toMatchObject({ bed: { cue: "LETTER_SONG" } });
    s = until(s, day(2, "LETTER"), effects);
    const sent = { to: "k", text: "Dün gece seni gördüm" };
    expect(effects.slice(-2)).toEqual([{ type: "NARRATE", clip: "DAY_START" }, { type: "NARRATE", clip: "LETTER", letter: sent }]);
    for (const id of ["v", "k"]) {
      expect(phase(s, id).letter).toEqual(sent);
      expect(JSON.stringify(viewFor(s, id))).not.toContain("POSTACI");
    }
    s = reduce(s, { type: "NARRATION_DONE", clip: "LETTER", now: t(s) + 6_000 }).state;
    expect(s.phase).toMatchObject({ kind: "DAY", stage: "OPEN" });
    expect(phase(s, "k").letter).toBeNull();
  });

  it("sahibini gönderene kadar değiştirebilir; boş ve uzun mektup kabul edilmez", () => {
    let s = pick(writing(), "m", "k2");
    expect(() => letter(s, "m", " \n ")).toThrow("boş");
    expect(() => letter(s, "m", "a".repeat(MAX_LETTER_LENGTH + 1))).toThrow("en fazla");
    expect(() => letter(s, "v", "x")).toThrow("sıran değil");
    s = letter(s, "m", "selam");
    expect(s.night!.letters).toEqual({ m: { to: "k2", text: "selam" } });
    expect(() => letter(s, "m", "x")).toThrow("gönderdin");
  });

  it("yazmak için en az 45 sn verilir; gönderilmezse mektup olmaz", () => {
    const s = writing();
    expect(nextDeadline(s)! - t(s)).toBe(45_000);
    expect(until(s, day(2)).day!.letters).toEqual([]);
  });
});

describe("Tarikatçı", () => {
  const CAST: Cast = { v: "VAMPIR", t: "TARIKATCI", d: "DUKTUR", k: "KOYLU", k2: "KOYLU", k3: "KOYLU" };

  it("üyeler kendilerini ve birbirlerini görür, lideri göremez; diğerleri hiçbir şey görmez", () => {
    let s = pick(until(newGame(CAST), turn("VAMPIR")), "v", "k3");
    s = pick(until(s, turn("TARIKATCI")), "t", "k");
    expect(viewFor(s, "k")!.me.cultMates).toEqual([]); // sabah öğrenir
    s = until(s, day(2));
    expect(viewFor(s, "k")!.me.cultMates).toEqual(["k"]);
    s = until(s, turn("TARIKATCI", 2));
    expect(options(s, "t")).not.toContain("k");
    s = until(pick(s, "t", "v"), (x) => x.phase.kind === "DAWN");
    for (const id of ["k", "v"]) {
      const me = viewFor(s, id)!.me;
      expect(me.cultMates).toEqual(["v", "k"]);
      expect(me.cult).toBeNull();
    }
    expect(viewFor(s, "d")!.me.cultMates).toEqual([]);
    expect(viewFor(s, "t")!.me.cult!.members).toContain("k");
  });

  it("yaşayan herkes tarikattaysa tek başına kazanır; ölüyse kazanamaz", () => {
    const start = until(newGame({ v: "VAMPIR", t: "TARIKATCI", k: "KOYLU", k2: "KOYLU", k3: "KOYLU" }), turn("VAMPIR"));
    const almost = { ...start, cult: ["v", "k"] };
    const s = pick(until(pick(almost, "v", "k3"), turn("TARIKATCI")), "t", "k2");
    expect(until(s, over).phase).toMatchObject({ result: { winner: "TARIKATCI", winners: ["t"] } });
    const dead = until(pick({ ...start, cult: ["v", "k", "k2", "k3"] }, "v", "t"), day(2));
    expect(dead.phase.kind).toBe("DAY");
  });

  it("oyunda en fazla bir Tarikatçı olabilir", () => {
    expect(validateRoleCounts({ VAMPIR: 1, TARIKATCI: 2, KOYLU: 2 }, 5)).toEqual(["OZEL_ROL_EN_FAZLA_1"]);
  });
});

describe("Berber, Duktur ve Fedai", () => {
  const CAST: Cast = { v: "VAMPIR", w: "KURT_ADAM", b: "BERBER", d: "DUKTUR", f: "FEDAI", s: "KUMARBAZ", a: "AVUKAT", k: "KOYLU", k2: "KOYLU", k3: "KOYLU", k4: "KOYLU" };
  const night = (o: { kill: string; shave: string; save?: string; guard?: string }) => {
    let s = until(newGame(CAST), turn("VAMPIR"));
    s = pick(pick(s, "v", o.kill), "w", o.kill);
    if (o.save) s = pick(until(s, turn("DUKTUR")), "d", o.save);
    if (o.guard) s = pick(until(s, turn("FEDAI")), "f", o.guard);
    return pick(until(s, turn("BERBER")), "b", o.shave);
  };
  const morning = (o: Parameters<typeof night>[0]) => {
    const s = until(night(o), (x) => x.phase.kind === "DAWN" && x.phase.stage === "RESULT");
    const p = s.phase as { deaths: { playerId: string; cause: string }[]; doctorSaved: boolean };
    return { s, dead: p.deaths, saved: p.doctorSaved };
  };
  const shaveDeath = { playerId: "b", cause: "TIRAS" };
  const villager = { playerId: "k4", cause: "VAMPIR" };
  const forBarber = { playerId: "f", cause: "FEDA", saved: "b" };

  it("vampir olmayanın rolünü öğrenir (Avukat dahil); yalnızca kendi ekranında ve kalıcı yazar", () => {
    let s = night({ kill: "k4", shave: "s" });
    expect(phase(s, "b")).toMatchObject({ myTurn: { result: { kind: "SHAVE", target: "s", role: "KUMARBAZ" } } });
    s = until(s, turn("BERBER", 2));
    expect(options(s, "b")).not.toContain("s");
    s = until(pick(s, "b", "a"), (x) => x.phase.kind === "DAWN");
    expect(viewFor(s, "b")!.me.shaved).toEqual({ s: "KUMARBAZ", a: "AVUKAT" });
    for (const id of ["v", "s", "k"]) expect(viewFor(s, id)!.me.shaved).toEqual({});
  });

  it("vampiri ya da Kurt Adam'ı tıraş ederse ölür; hangi rol olduğunu öğrenemez", () => {
    for (const shave of ["v", "w"]) {
      expect(phase(night({ kill: "k4", shave }), "b")).toMatchObject({ myTurn: { result: { role: "VAMPIR_TAKIMI" } } });
      expect(morning({ kill: "k4", shave })).toMatchObject({ dead: [villager, shaveDeath], saved: false });
    }
  });

  it("sabah sahnesi: son tıraş; vampirler de seçtiyse o da yazar; köylüyü tıraş ettiyse normal ölüm", () => {
    const effects: Effect[] = [];
    let s = until(night({ kill: "k4", shave: "v", save: "k4" }), frame("LAST_SHAVE"), effects);
    expect(phase(s, "k").frame).toEqual({ kind: "LAST_SHAVE", playerId: "b", both: false });
    expect(effects.at(-1)).toEqual({ type: "NARRATE", clip: "LAST_SHAVE" });
    s = until(night({ kill: "b", shave: "v" }), frame("LAST_SHAVE"), effects);
    expect(phase(s, "k").frame).toMatchObject({ both: true });
    expect(effects.at(-1)).toEqual({ type: "NARRATE", clip: "LAST_SHAVE_BOTH" });
    s = until(night({ kill: "b", shave: "k" }), frame("ROLE"));
    expect(phase(s, "k").frame).toEqual({ kind: "ROLE", playerId: "b", category: "KOYLU", intro: true });
  });

  it("son tıraş anonsuyla ölen Berber'in turu bir daha oynanmaz; başka türlü ölürse oynanır", () => {
    const turns = (s: GameState) => {
      const seen: string[] = [];
      until(s, (x) => {
        if (x.phase.kind === "NIGHT" && x.phase.round === 2 && !seen.includes(x.phase.turn)) seen.push(x.phase.turn);
        return x.phase.kind === "DAWN" && x.phase.round === 2;
      });
      return seen;
    };
    expect(turns(night({ kill: "k4", shave: "v" }))).toEqual(["VAMPIR", "DUKTUR", "FEDAI"]);
    expect(turns(night({ kill: "b", shave: "v" }))).not.toContain("BERBER");
    expect(turns(night({ kill: "b", shave: "k" }))).toContain("BERBER"); // rolü bilinmiyor
    expect(turns(night({ kill: "k4", shave: "v", save: "b" }))).toContain("BERBER"); // kurtuldu
  });

  it("son tıraş anonsuyla ölen Berber gündüz herkeste BERBER yazar; başka türlü ölürse KÖYLÜ", () => {
    const label = (s: GameState) => publicStatus(until(s, day(2))).b;
    expect(label(night({ kill: "k4", shave: "v" }))).toEqual({ alive: false, revealed: "BERBER" });
    expect(label(night({ kill: "b", shave: "v" }))).toEqual({ alive: false, revealed: "BERBER" });
    expect(label(night({ kill: "b", shave: "k" }))).toEqual({ alive: false, revealed: "KOYLU" });
  });

  it("Duktur Berber'i kurtarır; kurtulan Berber'de 'Vampir takımı' kalır", () => {
    expect(morning({ kill: "b", shave: "w", save: "b" })).toMatchObject({ dead: [], saved: true });
    const m = morning({ kill: "k4", shave: "w", save: "b" });
    expect(m).toMatchObject({ dead: [villager], saved: true });
    expect(viewFor(m.s, "b")!.me.shaved).toEqual({ w: "VAMPIR_TAKIMI" });
    expect(JSON.stringify(viewFor(m.s, "k")!.phase)).not.toContain('"b"'); // kimi kurtardığı söylenmez
    expect(morning({ kill: "k4", shave: "v", save: "k4" })).toMatchObject({ dead: [shaveDeath], saved: true });
  });

  it("Fedai Berber'in yerine ölür; vampirler Fedai'yi öldürdüyse kurtaramaz; Duktur ikisini de yaşatır", () => {
    expect(morning({ kill: "b", shave: "v", guard: "b" })).toMatchObject({ dead: [forBarber], saved: false });
    expect(morning({ kill: "k4", shave: "v", guard: "b" })).toMatchObject({ dead: [villager, forBarber] });
    expect(morning({ kill: "f", shave: "v", guard: "b" })).toMatchObject({ dead: [{ playerId: "f", cause: "VAMPIR" }, shaveDeath] });
    expect(morning({ kill: "b", shave: "v", guard: "b", save: "b" })).toMatchObject({ dead: [], saved: true });
    expect(morning({ kill: "b", shave: "v", guard: "b", save: "f" })).toMatchObject({ dead: [], saved: true });
    expect(morning({ kill: "f", shave: "v", guard: "b", save: "f" })).toMatchObject({ dead: [], saved: true });
  });

  it("Fedai'nin kimin için öldüğü yazılır ve adlarla okunur", () => {
    const effects: Effect[] = [];
    const s = until(night({ kill: "k", shave: "k2", guard: "k" }), frame("SACRIFICE"), effects);
    expect(phase(s, "v").frame).toEqual({ kind: "SACRIFICE", playerId: "f", saved: "k" });
    expect(effects.at(-1)).toEqual({ type: "NARRATE", clip: "SACRIFICE", who: ["f", "k"] });
    expect(until(s, frame("ROLE")).players.k!.alive).toBe(true);
  });

  it("kaos gecesi: kahvedeki vampire dokunduysa ölmez", () => {
    let s = until(newGame({ ...CAST, h: "KAHVECI" }, true), chaos("ACT"));
    s = until(pick(pick(s, "b", "v"), "h", "v"), chaos("RESULT"));
    expect(phase(s, "b")).toMatchObject({ myTurn: { result: { kind: "MISSED", target: "v" } } });
    expect(until(s, day(2)).players.b!.death?.cause).not.toBe("TIRAS");
  });
});

it("özel rollerin her birinden en fazla bir kişi olur; Vampir ve Köylü serbest", () => {
  expect(validateRoleCounts({ VAMPIR: 2, DUKTUR: 2, KOYLU: 3 }, 7)).toEqual(["OZEL_ROL_EN_FAZLA_1"]);
  expect(validateRoleCounts({ VAMPIR: 3, KOYLU: 5, SEVGILI: 2 }, 10)).toEqual([]);
});

it("bu rollerden önce kaydedilmiş oyun sürer", () => {
  const s = structuredClone(until(newGame({ v: "VAMPIR", d: "DUKTUR", k: "KOYLU", k2: "KOYLU", k3: "KOYLU" }), turn("VAMPIR"))) as unknown as Record<string, unknown>;
  for (const key of ["lastCoffee", "lastCurse", "lastLetters", "cult", "shaved", "seen", "lawyersUsed"]) delete s[key];
  for (const key of ["coffees", "curses", "converts", "shaves", "letters", "missed"]) delete (s.night as Record<string, unknown>)[key];
  for (const key of ["letters", "lettersRead"]) delete (s.day as Record<string, unknown>)[key];
  delete (s.config as Record<string, unknown>).letterMs;
  const up = upgradeGame(s as unknown as GameState);
  expect(until(pick(up, "v", "k"), day(2)).players.k!.alive).toBe(false);
});
