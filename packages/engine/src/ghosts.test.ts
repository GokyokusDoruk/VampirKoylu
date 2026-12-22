import { describe, expect, it } from "vitest";
import { createGame, makeConfig, nextDeadline, reduce } from "./game.ts";
import { GhostBoard, ghostHeat } from "./ghosts.ts";
import { viewFor } from "./view.ts";
import type { GameState, PlayerId, RoleId } from "./types.ts";

const ROLES: Record<PlayerId, RoleId> = { v: "VAMPIR", a: "KOYLU", b: "KOYLU", c: "KOYLU", d: "KOYLU", e: "KOYLU", f: "KOYLU", g: "KOYLU" };

function newGame(seed = 1): GameState {
  return createGame({
    id: "g",
    playerIds: Object.keys(ROLES),
    assignment: { roles: ROLES, lovers: null, rng: seed },
    config: makeConfig({ dayDurationMs: 120_000, nightTurnMaxMs: 30_000, nightTurnMinMs: 20_000, votingMode: "OPEN", customRoles: null }),
    now: 0,
  }).state;
}
const tick = (s: GameState) => reduce(s, { type: "TICK", now: nextDeadline(s)! }).state;
function until(s: GameState, pred: (s: GameState) => boolean): GameState {
  for (let i = 0; i < 300 && !pred(s); i++) s = tick(s);
  expect(pred(s)).toBe(true);
  return s;
}
const night = (s: GameState, target: PlayerId) => {
  s = until(s, (x) => x.phase.kind === "NIGHT" && x.phase.turn === "VAMPIR" && x.phase.stage === "ACT");
  return reduce(s, { type: "NIGHT_PICK", by: "v", target, now: s.phaseStartedAt }).state;
};
const dawn = (stage: string) => (s: GameState) => s.phase.kind === "DAWN" && s.phase.stage === stage;
const open = (s: GameState) => s.phase.kind === "DAY" && s.phase.stage === "OPEN";
/** "a" ilk gece öldü, Gündüz 2 tartışması. */
const dayTwo = () => until(until(night(newGame(), "a"), dawn("RESULT")), open);

describe("hayaletler", () => {
  it("ölü oyuncuya oyun bitmeden roller gönderilmez", () => {
    const s = dayTwo();
    expect(s.players.a!.alive).toBe(false);
    expect(viewFor(s, "a")!.allRoles).toBeNull();
  });

  it("yeşil artı, kırmızı eksi yönde canlanır; sık dokunuş daha canlıdır", () => {
    const s = dayTwo();
    const slow = new GhostBoard();
    const fast = new GhostBoard();
    for (let t = 0; t <= 3000; t += 1000) slow.tap(s, "a", "b", "KOYLU", t);
    for (let t = 0; t <= 3000; t += 150) fast.tap(s, "a", "b", "KOYLU", t);
    expect(slow.heat(3000).b).toBeGreaterThan(0);
    expect(fast.heat(3000).b).toBeGreaterThan(slow.heat(3000).b! * 2);
    const red = new GhostBoard();
    red.tap(s, "a", "v", "VAMPIR", 0);
    expect(red.heat(0).v).toBeLessThan(0);
  });

  it("renk en çok 1 olur ve bırakınca söner", () => {
    const s = dayTwo();
    const board = new GhostBoard();
    for (let t = 0; t <= 20_000; t += 100) board.tap(s, "a", "b", "KOYLU", t);
    expect(board.heat(20_000).b).toBeLessThanOrEqual(1);
    expect(board.heat(20_000).b).toBeGreaterThan(0.8);
    expect(board.heat(40_000)).toEqual({});
    expect(ghostHeat(1, 2000)).toBeLessThan(1);
  });

  it("karşıt renkler birbirini götürür; fazla dokunulan renk kalır", () => {
    const s = dayTwo();
    s.players.c!.alive = false; // ikinci hayalet
    const board = new GhostBoard();
    for (let t = 0; t < 1000; t += 100) {
      board.tap(s, "a", "b", "KOYLU", t);
      board.tap(s, "c", "b", "VAMPIR", t);
    }
    expect(board.heat(1000)).toEqual({});
    for (let t = 1000; t < 1500; t += 100) board.tap(s, "c", "b", "VAMPIR", t);
    expect(board.heat(1500).b).toBeLessThan(0);
  });

  it("yaşayan oyuncu, ölü hedef, bilinmeyen kişi ve yanlış renk kabul edilmez", () => {
    const s = dayTwo();
    const board = new GhostBoard();
    expect(board.tap(s, "b", "v", "VAMPIR", 0)).toBe(false);
    expect(board.tap(s, "a", "a", "KOYLU", 0)).toBe(false);
    expect(board.tap(s, "a", "yok", "KOYLU", 0)).toBe(false);
    expect(board.tap(s, "a", "__proto__", "KOYLU", 0)).toBe(false);
    expect(board.tap(s, "a", "b", "MAVI" as never, 0)).toBe(false);
    expect(board.heat(0)).toEqual({});
  });

  it("yalnızca gündüz tartışmasında çalışır", () => {
    const s = until(dayTwo(), (x) => x.phase.kind === "NIGHT");
    expect(new GhostBoard().tap(s, "a", "b", "KOYLU", 0)).toBe(false);
  });

  it("makine gibi hızlı dokunuşlar sayılmaz", () => {
    const s = dayTwo();
    const board = new GhostBoard();
    expect(board.tap(s, "a", "b", "KOYLU", 0)).toBe(true);
    expect(board.tap(s, "a", "b", "KOYLU", 10)).toBe(false);
    expect(board.tap(s, "a", "b", "KOYLU", 100)).toBe(true);
  });
});
