// Kaos modu: geceleri tüm roller sırayla değil aynı anda oynar.
import { describe, expect, it } from "vitest";
import { createGame, makeConfig, nextDeadline, reduce } from "./game.ts";
import { musicFor, viewFor } from "./view.ts";
import type { GameState, PlayerId, RoleId, RoomSettings } from "./types.ts";

const SETTINGS: RoomSettings = { dayDurationMs: 360_000, nightTurnMaxMs: 90_000, nightTurnMinMs: 20_000, votingMode: "CLOSED", customRoles: null, chaos: true };

function newGame(roles: Record<PlayerId, RoleId>, settings: Partial<RoomSettings> = {}, seed = 1) {
  const ids = Object.keys(roles);
  return createGame({
    id: "g",
    playerIds: ids,
    assignment: { roles, lovers: null, rng: seed },
    config: makeConfig({ ...SETTINGS, ...settings }),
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
const chaosAct = (s: GameState) => s.phase.kind === "NIGHT_CHAOS" && s.phase.stage === "ACT";
const pick = (s: GameState, by: string, target: string, now = t(s)) => reduce(s, { type: "NIGHT_PICK", by, target, now }).state;
const confirm = (s: GameState, by: string, now = t(s)) => reduce(s, { type: "NIGHT_CONFIRM", by, now }).state;
const pc = (s: GameState, by: string, target: string, now = t(s)) => confirm(pick(s, by, target, now), by, now);

const ROLES7: Record<PlayerId, RoleId> = { v: "VAMPIR", d: "DUKTUR", p: "POLIS", s: "SARHOS", b: "BEKCI", k: "KOYLU", e: "KUCUK_ENISTE" };

/** İlk gündüzü "kimse oy vermedi" ile geçip kaos gecesinin seçim penceresine gelir. */
function toChaosAct(s: GameState): GameState {
  return until(s, chaosAct);
}

describe("kaos gecesi", () => {
  it("ayarlarda kapalıysa gece sıralı oynanır", () => {
    const s = until(newGame(ROLES7, { chaos: false }), (x) => x.phase.kind === "NIGHT");
    expect(s.phase.kind).toBe("NIGHT");
  });

  it("açıkken gece 'Kaos gecesi' anonsuyla başlar; anons bitince seçim penceresi açılır", () => {
    let s = until(newGame(ROLES7), (x) => x.phase.kind === "NIGHT_CHAOS");
    expect(s.phase).toMatchObject({ stage: "INTRO" });
    const t0 = t(s);
    s = reduce(s, { type: "NARRATION_DONE", clip: "CHAOS_START", now: t0 + 3000 }).state;
    expect(s.phase).toMatchObject({ kind: "NIGHT_CHAOS", stage: "ACT", endsAt: t0 + 3000 + 45_000 });
  });

  it("tüm roller aynı pencerede, sırasız seçer; sonuç sıralı geceyle aynıdır", () => {
    let s = toChaosAct(newGame(ROLES7));
    // Bekçi ve Polis, vampirden önce de seçebilir
    s = pc(s, "b", "k");
    s = pc(s, "p", "v");
    s = pc(s, "d", "k"); // Duktur kurbanı koruyacak
    s = pc(s, "s", "e");
    s = pc(s, "v", "k"); // vampir köylüyü seçti
    s = until(s, (x) => x.phase.kind === "DAWN" && x.phase.stage === "RESULT");
    expect(s.phase).toMatchObject({ doctorSaved: true, deaths: [] });
    expect(s.lastDrunk).toBe("e");
    expect(s.lastProtected).toBe("k");
  });

  it("canlı aktif roller onaylayınca 3 sn sayılır; biri onaylamazsa pencere dolana kadar sürer", () => {
    let s = toChaosAct(newGame(ROLES7));
    const t0 = t(s);
    const end = t0 + 45_000;
    for (const [by, tg] of [["d", "k"], ["p", "v"], ["s", "e"], ["v", "k"]] as const) s = pc(s, by, tg, t0 + 2000);
    expect(s.phase).toMatchObject({ endsAt: end }); // Bekçi henüz seçmedi
    s = pc(s, "b", "k", t0 + 9000);
    expect(s.phase).toMatchObject({ endsAt: t0 + 12_000 });
  });

  it("rolü olmayanlar sahte seçim yapabilir ama hiçbir etkisi olmaz ve bitişi geciktirmez", () => {
    let s = toChaosAct(newGame(ROLES7));
    const t0 = t(s);
    s = pc(s, "k", "v", t0 + 1000);
    s = pc(s, "e", "d", t0 + 1000);
    expect(s.night).toMatchObject({ protect: null, seer: null, drunk: null, watch: null, vampireTarget: null });
    expect(s.night!.vampireVotes).toEqual({});
    for (const [by, tg] of [["d", "k"], ["p", "v"], ["s", "e"], ["v", "k"], ["b", "k"]] as const) s = pc(s, by, tg, t0 + 2000);
    expect(s.phase).toMatchObject({ endsAt: t0 + 5000 }); // sahte onaylar beklenmedi
  });

  it("seçili kişiye tekrar dokunmak seçimi kaldırır; onaydan sonra rol değişmez (vampir değiştirebilir)", () => {
    let s = toChaosAct(newGame(ROLES7));
    s = pick(s, "d", "k");
    expect(viewFor(s, "d")!.phase).toMatchObject({ myTurn: { myPick: "k", confirmed: false } });
    s = pick(s, "d", "k");
    expect(viewFor(s, "d")!.phase).toMatchObject({ myTurn: { myPick: null } });
    s = pc(s, "d", "k");
    expect(() => pick(s, "d", "p")).toThrow("onayladın");
    s = pc(s, "v", "k");
    s = pick(s, "v", "e"); // vampir fikrini değiştirir
    expect(viewFor(s, "v")!.phase).toMatchObject({ myTurn: { myPick: "e", confirmed: false } });
  });

  it("Bekçi sonucu gece sonunda hesaplanır: önce seçim penceresinde görünmez, sonuç ekranında görünür", () => {
    let s = toChaosAct(newGame(ROLES7));
    s = pc(s, "b", "k");
    expect(viewFor(s, "b")!.phase).toMatchObject({ stage: "ACT", myTurn: { confirmed: true, result: null } });
    s = pc(s, "v", "k");
    s = pc(s, "d", "k");
    s = pc(s, "p", "v");
    s = pc(s, "s", "e");
    s = until(s, (x) => x.phase.kind === "NIGHT_CHAOS" && x.phase.stage === "RESULT");
    // k'ya vampir ve Duktur geldi: Bekçi ikisinden birinin adını görür
    const view = viewFor(s, "b")!.phase;
    expect(view).toMatchObject({ kind: "NIGHT_CHAOS", stage: "RESULT", myTurn: { result: { kind: "WATCH", target: "k" } } });
    const seen = (view as { myTurn: { result: { seen: string | null } } }).myTurn.result.seen;
    expect(["v", "d"]).toContain(seen);
    expect(viewFor(s, "k")!.phase).toMatchObject({ myTurn: null }); // diğerleri sonuç görmez
  });

  it("sahibi ölü rolün gecesi canlı gibi görünür: sahte tamamlanma anından önce bitmez", () => {
    let s = until(newGame(ROLES7), (x) => x.phase.kind === "DAY");
    s = reduce(s, { type: "REMOVE_PLAYER", playerId: "b", now: t(s) }).state; // Bekçi geceden önce ölmüş
    s = toChaosAct(s);
    const t0 = t(s);
    for (const [by, tg] of [["d", "k"], ["p", "v"], ["s", "e"], ["v", "k"]] as const) s = pc(s, by, tg, t0 + 1000);
    const dead = s.night!.deadDoneAt!.BEKCI!;
    expect(dead - t0).toBeGreaterThanOrEqual(4_000);
    expect(dead - t0).toBeLessThanOrEqual(8_000);
    expect((s.phase as { endsAt: number }).endsAt).toBe(Math.max(t0 + 1000 + 3000, dead));
  });

  it("görünüm: rolü olmayanın seçim ekranı var, ölünün yok; vampirler birbirinin seçimini görür", () => {
    let s = toChaosAct(newGame({ ...ROLES7, w: "VAMPIR" }));
    expect(viewFor(s, "k")!.phase).toMatchObject({ kind: "NIGHT_CHAOS", myTurn: { turn: null, options: expect.arrayContaining(["v", "e"]) } });
    expect((viewFor(s, "k")!.phase as { myTurn: { options: string[] } }).myTurn.options).not.toContain("k");
    s = reduce(s, { type: "REMOVE_PLAYER", playerId: "e", now: t(s) }).state;
    expect(viewFor(s, "e")!.phase).toMatchObject({ myTurn: null });
    s = pick(s, "v", "k");
    expect(viewFor(s, "w")!.phase).toMatchObject({ myTurn: { turn: "VAMPIR", allyPicks: { v: "k" } } });
    expect(viewFor(s, "p")!.phase).toMatchObject({ myTurn: { turn: "POLIS", allyPicks: null } });
  });

  it("kaos gecesinde rol şarkıları yok, yalnızca gece fonu çalar", () => {
    const s = toChaosAct(newGame(ROLES7));
    expect(musicFor(s)).toMatchObject({ bed: { cue: "NIGHT_AMBIENCE", volume: 0.25 }, fx: null });
  });

  it("süre dolunca seçmeyenler seçmemiş sayılır; vampir oy vermediyse kurban rastgele", () => {
    let s = toChaosAct(newGame(ROLES7));
    s = until(s, (x) => x.phase.kind === "DAWN" && x.phase.stage === "WAKE");
    expect(s.night!.vampireTarget).not.toBeNull();
    expect(s.night!.protect).toBeNull();
  });

  it("sabah anonsu 'Gece bitti' (kaos) ve gündüz normal başlar", () => {
    let s = toChaosAct(newGame(ROLES7));
    s = until(s, (x) => x.phase.kind === "DAWN" && x.phase.stage === "WAKE");
    const t0 = t(s);
    s = reduce(s, { type: "NARRATION_DONE", clip: "CHAOS_END", now: t0 + 500 }).state;
    expect(nextDeadline(s)).toBe(t0 + 2_000);
    s = until(s, (x) => x.phase.kind === "DAY" && x.phase.round === 2);
    expect(s.phase.kind).toBe("DAY");
  });
});
