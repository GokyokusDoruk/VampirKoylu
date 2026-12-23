// docs/01 §5.2 zincir senaryoları (Z1–Z9) ve §7 kazanma önceliği.
import { describe, expect, it } from "vitest";
import { checkWin, createGame, makeConfig, nextDeadline, reduce } from "./game.ts";
import { musicFor, viewFor } from "./view.ts";
import type { GameState, PlayerId, RoleId, RoomSettings } from "./types.ts";

const SETTINGS: RoomSettings = { dayDurationMs: 120_000, nightTurnMaxMs: 30_000, nightTurnMinMs: 20_000, votingMode: "CLOSED", customRoles: null };

function newGame(roles: Record<PlayerId, RoleId>) {
  const ids = Object.keys(roles);
  const lovers = ids.filter((id) => roles[id] === "SEVGILI");
  return createGame({
    id: "g",
    playerIds: ids,
    assignment: { roles, lovers: lovers.length === 2 ? [lovers[0]!, lovers[1]!] : null, rng: 1 },
    config: makeConfig(SETTINGS),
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
const dayOpen = (s: GameState) => s.phase.kind === "DAY" && s.phase.stage === "OPEN";
const revengeOf = (id: string) => (s: GameState) => s.phase.kind === "DEATH_CHAIN" && s.phase.chain.activeRevenge === id;
const alive = (s: GameState) => Object.values(s.players).filter((p) => p.alive).map((p) => p.id).sort();
const ev = (s: GameState, e: Parameters<typeof reduce>[1]) => reduce(s, e).state;

/** Gece 1'de vampir `target`'ı öldürür, sabaha kadar ilerler. */
function nightKill(s: GameState, target: string): GameState {
  s = until(s, (x) => x.phase.kind === "NIGHT" && x.phase.turn === "VAMPIR" && x.phase.stage === "ACT");
  return ev(s, { type: "NIGHT_PICK", by: "v", target, now: t(s) });
}

/** Gündüz herkes `target`'a oy verir (target hariç). */
function lynch(s: GameState, target: string): GameState {
  s = until(s, dayOpen);
  for (const id of s.order) {
    const p = s.players[id]!;
    if (p.alive && id !== target && !s.day?.drunks.includes(id)) s = ev(s, { type: "DAY_VOTE", by: id, target, now: t(s) });
  }
  return s;
}

// Geniş kadro: vampirler hızla eşitlenmesin.
const CAST: Record<PlayerId, RoleId> = {
  v: "VAMPIR", e: "KUCUK_ENISTE", a: "AVCI", d: "DUKTUR", p: "POLIS",
  l1: "SEVGILI", l2: "SEVGILI", k1: "KOYLU", k2: "KOYLU", k3: "KOYLU", k4: "KOYLU",
};

describe("ölüm zinciri senaryoları", () => {
  it("Z1: vampir Sevgili'yi öldürür → sabah partner de ölür", () => {
    let s = nightKill(newGame(CAST), "l1");
    s = until(s, (x) => x.phase.kind === "DAY");
    expect(s.players.l1!.death?.cause).toBe("VAMPIR");
    expect(s.players.l2!.death?.cause).toBe("UZUNTU");
  });

  it("Z2: Enişte linç edilir → açıklanır, intikam seçer, hedef ölür, sonra geceye geçilir", () => {
    let s = lynch(newGame(CAST), "e");
    s = until(s, revengeOf("e"));
    expect(viewFor(s, "e")!.phase).toMatchObject({ kind: "DEATH_CHAIN", revenge: { enisteId: "e", amEniste: true } });
    expect(viewFor(s, "k1")!.phase).toMatchObject({ revenge: { enisteId: "e", amEniste: false } });
    expect(() => ev(s, { type: "REVENGE_PICK", by: "k1", target: "v", now: t(s) })).toThrow();
    s = ev(s, { type: "REVENGE_PICK", by: "e", target: "k1", now: t(s) + 3_000 });
    s = reduce(s, { type: "TICK", now: nextDeadline(s)! }).state; // 3 sn son sayım
    expect(viewFor(s, "k2")!.phase).toMatchObject({ frame: { kind: "ENISTE_TAKES" } });
    s = until(s, (x) => x.phase.kind === "NIGHT");
    expect(s.players.k1!.death?.cause).toBe("INTIKAM");
  });

  it("Enişte seçince 3 sn sayılır; seçimi kesindir ve yalnızca kendisi görür", () => {
    let s = until(lynch(newGame(CAST), "e"), revengeOf("e"));
    s = ev(s, { type: "REVENGE_PICK", by: "e", target: "k1", now: t(s) + 2_000 });
    expect(nextDeadline(s)! - t(s)).toBe(5_000);
    expect(s.players.k1!.alive).toBe(true);
    expect(viewFor(s, "e")!.phase).toMatchObject({ revenge: { target: "k1" } });
    expect(viewFor(s, "k1")!.phase).toMatchObject({ revenge: { target: null } });
    expect(() => ev(s, { type: "REVENGE_PICK", by: "e", target: "k2", now: t(s) })).toThrow("değiştiremezsin");
  });

  it("Z3: Enişte intikamla Sevgili'yi seçer → iki sevgili de ölür", () => {
    let s = lynch(newGame(CAST), "e");
    s = until(s, revengeOf("e"));
    s = ev(s, { type: "REVENGE_PICK", by: "e", target: "l1", now: t(s) });
    s = until(s, (x) => x.phase.kind === "NIGHT");
    expect(s.players.l1!.death?.cause).toBe("INTIKAM");
    expect(s.players.l2!.death?.cause).toBe("UZUNTU");
  });

  it("Z4: Duktur'un koruması intikama karşı işlemez", () => {
    let s = until(newGame(CAST), (x) => x.phase.kind === "NIGHT" && x.phase.turn === "VAMPIR" && x.phase.stage === "ACT");
    s = ev(s, { type: "NIGHT_PICK", by: "v", target: "e", now: t(s) });
    s = until(s, (x) => x.phase.kind === "NIGHT" && x.phase.turn === "DUKTUR" && x.phase.stage === "ACT");
    s = ev(s, { type: "NIGHT_PICK", by: "d", target: "k2", now: t(s) });
    s = until(s, revengeOf("e"));
    s = ev(s, { type: "REVENGE_PICK", by: "e", target: "k2", now: t(s) });
    s = until(s, (x) => x.phase.kind === "DAY");
    expect(s.players.k2!.alive).toBe(false);
  });

  it("Avcı köylüyü vurursa vicdan azabı sahnesi; Sevgili eşi için kendini öldürür sahnesi", () => {
    let s = until(newGame(CAST), dayOpen);
    s = ev(s, { type: "HUNTER_FIRE", by: "a", now: t(s) });
    s = reduce(s, { type: "TICK", now: nextDeadline(s)! }).state; // "AVCIYDI" ekranı
    s = ev(s, { type: "HUNTER_TARGET", by: "a", target: "k3", now: t(s) });
    s = reduce(s, { type: "TICK", now: nextDeadline(s)! }).state; // 3 sn son sayım
    const seen: string[] = [];
    let farewell: unknown;
    while (s.phase.kind === "DEATH_CHAIN") {
      if (s.phase.chain.frame?.kind === "FAREWELL") farewell = s.phase.chain.frame;
      if (s.phase.chain.frame) seen.push(`${s.phase.chain.frame.kind}:${"playerId" in s.phase.chain.frame ? s.phase.chain.frame.playerId : ""}`);
      if (s.phase.chain.activeRevenge !== null) break;
      s = reduce(s, { type: "TICK", now: nextDeadline(s)! }).state;
    }
    expect(seen).toContain("REMORSE:a");
    expect(seen.indexOf("ROLE:k3")).toBeLessThan(seen.indexOf("REMORSE:a"));
    expect(farewell).toMatchObject({ labels: { k3: "KOYLU", a: "AVCI" } });
  });

  it("Z5: Avcı Enişte'yi vurur → Enişte ve Avcı ölür, sonra Enişte (ölü Avcı'yı değil) canlı birini seçer", () => {
    let s = until(newGame(CAST), dayOpen);
    s = ev(s, { type: "HUNTER_FIRE", by: "a", now: t(s) });
    s = reduce(s, { type: "TICK", now: nextDeadline(s)! }).state; // "AVCIYDI" ekranı
    s = ev(s, { type: "HUNTER_TARGET", by: "a", target: "e", now: t(s) });
    s = until(s, revengeOf("e"));
    expect(s.players.a!.alive).toBe(false);
    const opts = (viewFor(s, "e")!.phase as { revenge: { options: string[] } }).revenge.options;
    expect(opts).not.toContain("a");
    expect(opts).not.toContain("e");
    s = ev(s, { type: "REVENGE_PICK", by: "e", target: "k3", now: t(s) });
    s = until(s, dayOpen);
    expect(alive(s)).not.toContain("k3");
  });

  it("Z6: Avcı Sevgili'yi vurur → Sevgili, Avcı ve partner ölür", () => {
    let s = until(newGame(CAST), dayOpen);
    s = ev(s, { type: "HUNTER_FIRE", by: "a", now: t(s) });
    s = reduce(s, { type: "TICK", now: nextDeadline(s)! }).state; // "AVCIYDI" ekranı
    s = ev(s, { type: "HUNTER_TARGET", by: "a", target: "l2", now: t(s) });
    s = until(s, dayOpen);
    expect(["a", "l1", "l2"].map((id) => s.players[id]!.alive)).toEqual([false, false, false]);
  });

  it("Z7: gece ölen Enişte son vampiri götürürse köylüler kazanır (ara adımdaki eşitlik sayılmaz)", () => {
    // v + e + 2 köylü: vampir e'yi öldürünce ara adımda 1 vampir / 2 köylü; intikam v'yi alır.
    let s = nightKill(newGame({ v: "VAMPIR", e: "KUCUK_ENISTE", k1: "KOYLU", k2: "KOYLU" }), "e");
    s = until(s, revengeOf("e"));
    s = ev(s, { type: "REVENGE_PICK", by: "e", target: "v", now: t(s) });
    s = until(s, (x) => x.phase.kind === "GAME_OVER");
    expect(s.phase).toMatchObject({ result: { winner: "KOYLU" } });
  });

  it("Z7b: intikam beklenirken vampir eşitliği oluşsa bile oyun hemen bitmez", () => {
    // v + e + k: vampir e'yi öldürünce 1 vampir / 1 köylü (eşit) ama önce intikam sorulur.
    let s = nightKill(newGame({ v: "VAMPIR", e: "KUCUK_ENISTE", k: "KOYLU", d: "DUKTUR" }), "e");
    s = until(s, revengeOf("e"));
    expect(s.phase.kind).toBe("DEATH_CHAIN");
  });

  it("Z8: Enişte süre içinde seçmezse kimse ölmez (S5)", () => {
    let s = lynch(newGame(CAST), "e");
    s = until(s, revengeOf("e"));
    const before = alive(s);
    s = until(s, (x) => x.phase.kind === "NIGHT");
    expect(alive(s)).toEqual(before);
  });

  it("Z9: zincir sonunda herkes ölürse berabere", () => {
    // Kalan v, a, e: Avcı Enişte'yi vurur (ikisi de ölür), Enişte intikamla son vampiri götürür → kimse kalmaz.
    let s = until(newGame({ v: "VAMPIR", a: "AVCI", e: "KUCUK_ENISTE", k: "KOYLU" }), dayOpen);
    s = ev(s, { type: "REMOVE_PLAYER", playerId: "k", now: t(s) });
    s = ev(s, { type: "HUNTER_FIRE", by: "a", now: t(s) });
    s = reduce(s, { type: "TICK", now: nextDeadline(s)! }).state; // "AVCIYDI" ekranı
    s = ev(s, { type: "HUNTER_TARGET", by: "a", target: "e", now: t(s) });
    s = until(s, revengeOf("e"));
    s = ev(s, { type: "REVENGE_PICK", by: "e", target: "v", now: t(s) });
    s = until(s, (x) => x.phase.kind === "GAME_OVER");
    expect(s.phase).toMatchObject({ result: { winner: "BERABERE", winners: [] } });
  });

  it("oyundan çıkarılan Enişte intikam alamaz (S9) ama Sevgili zinciri işler", () => {
    let s = until(newGame({ ...CAST, e: "KUCUK_ENISTE" }), dayOpen);
    s = ev(s, { type: "REMOVE_PLAYER", playerId: "e", now: t(s) });
    expect(s.phase.kind).toBe("DAY");
    s = ev(s, { type: "REMOVE_PLAYER", playerId: "l1", now: t(s) });
    expect(s.players.l2!.alive).toBe(false);
  });
});

describe("kazanma önceliği (docs/01 §7)", () => {
  const game = (alivePlayers: Record<PlayerId, RoleId>, dead: Record<PlayerId, RoleId> = {}) => {
    const s = newGame({ ...alivePlayers, ...dead });
    for (const id of Object.keys(dead)) s.players[id]!.alive = false;
    return s;
  };

  it("herkes ölüyse berabere", () => {
    expect(checkWin(game({}, { v: "VAMPIR", k: "KOYLU", d: "DUKTUR", p: "POLIS" }), 0)?.winner).toBe("BERABERE");
  });

  it("Sevgililerin ayrı kazanma durumu yoktur: az kişi kalsa da oyun sürer ya da takımları kazanır", () => {
    expect(checkWin(game({ v: "VAMPIR", l1: "SEVGILI", l2: "SEVGILI" }, { k: "KOYLU" }), 0)).toBeNull();
    expect(checkWin(game({ l1: "SEVGILI", l2: "SEVGILI" }, { v: "VAMPIR", k: "KOYLU" }), 0)).toMatchObject({ winner: "KOYLU", winners: ["l1", "l2", "k"] });
  });

  it("vampirsiz köy kazanır ve Sevgililer de kazananlardadır", () => {
    const s = game({ l1: "SEVGILI", l2: "SEVGILI", k: "KOYLU", d: "DUKTUR", p: "POLIS" }, { v: "VAMPIR", x: "KOYLU", y: "KOYLU" });
    const r = checkWin(s, 0)!;
    expect(r.winner).toBe("KOYLU");
    expect(r.winners).toEqual(expect.arrayContaining(["l1", "l2"]));
  });

  it("sarhoş vampir eşitlikte sayılmaz: 1–1, 2–2, 3–3 sürer; 2–1 biter", () => {
    expect(checkWin(game({ v: "VAMPIR", k: "KOYLU" }, {}), 0, ["v"])).toBeNull();
    expect(checkWin(game({ v: "VAMPIR", w: "VAMPIR", k: "KOYLU", k2: "KOYLU" }, {}), 0, ["w"])).toBeNull();
    expect(checkWin(game({ v: "VAMPIR", w: "VAMPIR", x: "VAMPIR", k: "KOYLU", k2: "KOYLU", k3: "KOYLU" }, {}), 0, ["x"])).toBeNull();
    expect(checkWin(game({ v: "VAMPIR", w: "VAMPIR", k: "KOYLU" }, {}), 0, ["w"])?.winner).toBe("VAMPIR");
    expect(checkWin(game({ v: "VAMPIR", w: "VAMPIR", k: "KOYLU", k2: "KOYLU" }, {}), 0, ["k"])?.winner).toBe("VAMPIR");
  });

  it("vampirler sayıca eşitlenince kazanır; Polis öldüyse seerDied", () => {
    const s = game({ v: "VAMPIR", k: "KOYLU" }, { p: "POLIS", d: "DUKTUR" });
    expect(checkWin(s, 0)).toMatchObject({ winner: "VAMPIR", seerDied: true });
  });
});

/** Zincir bitene kadar oynayan sahneleri toplar (REVENGE'te isteğe bağlı seçim yapar). */
function playChain(s: GameState, revenge?: { by: string; target: string }): { frames: unknown[]; s: GameState } {
  const frames: unknown[] = [];
  while (s.phase.kind !== "DEATH_CHAIN") s = reduce(s, { type: "TICK", now: nextDeadline(s)! }).state;
  while (s.phase.kind === "DEATH_CHAIN") {
    const f = s.phase.chain.frame!;
    frames.push(f);
    if (f.kind === "REVENGE" && revenge) {
      s = reduce(s, { type: "REVENGE_PICK", by: revenge.by, target: revenge.target, now: t(s) + 4_000 }).state;
      s = reduce(s, { type: "TICK", now: nextDeadline(s)! }).state; // 3 sn son sayım
      continue;
    }
    s = reduce(s, { type: "TICK", now: nextDeadline(s)! }).state;
  }
  return { frames, s };
}

describe("ölüm açıklaması sahne sırası (masadaki akış)", () => {
  it("Köylü: tek ekranda yüz+ad+KÖYLÜYDÜ → OYUNA VEDA ETTİ + yaşayan vampir sayısı (tek ekran)", () => {
    const { frames } = playChain(nightKill(newGame(CAST), "k1"));
    expect(frames).toEqual([
      { kind: "ROLE", playerId: "k1", category: "KOYLU", intro: true },
      expect.objectContaining({ kind: "FAREWELL", playerIds: ["k1"], vampiresLeft: 1 }),
    ]);
  });

  it("Sevgili: … → SEVGİLİYDİ → SEVGİLİSİ DE Y → OYUNA VEDA ETTİLER X ve Y → sayı", () => {
    const { frames } = playChain(nightKill(newGame(CAST), "l1"));
    expect(frames).toEqual([
      { kind: "ROLE", playerId: "l1", category: "SEVGILI", intro: true },
      { kind: "LOVER", playerId: "l2" },
      expect.objectContaining({ kind: "FAREWELL", playerIds: ["l1", "l2"], vampiresLeft: 1 }),
    ]);
  });

  it("Küçük Enişte: … → ENİŞTEYDİ → 20 sn geri sayım → yanında … Z götürdü → VEDA ETTİLER → sayı", () => {
    let s = nightKill(newGame(CAST), "e");
    const { frames } = playChain(s, { by: "e", target: "k2" });
    expect(frames).toEqual([
      { kind: "ROLE", playerId: "e", category: "KUCUK_ENISTE", intro: true },
      { kind: "REVENGE", enisteId: "e" },
      { kind: "ENISTE_TAKES" },
      { kind: "TOOK", playerId: "k2" },
      { kind: "ROLE", playerId: "k2", category: "KOYLU", intro: false },
      expect.objectContaining({ kind: "FAREWELL", playerIds: ["e", "k2"], vampiresLeft: 1 }),
    ]);
    // geri sayım 20 saniye
    s = until(s, revengeOf("e"));
    expect(nextDeadline(s)! - t(s)).toBe(20_000);
  });

  it("Enişte vampiri götürürse sayı düşer; seçmezse 'götürmedi' sahnesi gelir", () => {
    const took = playChain(nightKill(newGame(CAST), "e"), { by: "e", target: "v" });
    expect(took.frames.at(-1)).toMatchObject({ kind: "FAREWELL", vampiresLeft: 0 });
    const none = playChain(nightKill(newGame(CAST), "e"));
    expect(none.frames).toContainEqual({ kind: "NO_REVENGE", enisteId: "e" });
    expect(none.frames).toContainEqual(expect.objectContaining({ kind: "FAREWELL", playerIds: ["e"] }));
  });

  it("Enişte Sevgili'yi götürürse götürülenin Sevgili olduğu ve partneri de gösterilir", () => {
    const { frames } = playChain(nightKill(newGame(CAST), "e"), { by: "e", target: "l1" });
    expect(frames.slice(3)).toEqual([
      { kind: "TOOK", playerId: "l1" },
      { kind: "ROLE", playerId: "l1", category: "SEVGILI", intro: false },
      { kind: "LOVER", playerId: "l2" },
      expect.objectContaining({ kind: "FAREWELL", playerIds: ["e", "l1", "l2"], vampiresLeft: 1 }),
    ]);
  });
});

describe("tanışma gecesi bakış adımı", () => {
  it("tüm vampirler 'Gördüm' deyince adım beklemeden biter", () => {
    let s = newGame({ v: "VAMPIR", w: "VAMPIR", a: "KOYLU", b: "KOYLU", c: "DUKTUR", d: "POLIS", e: "KOYLU" });
    s = until(s, (x) => x.phase.kind === "SETUP" && x.phase.step === "VAMPIRES_LOOK");
    const fullEnd = nextDeadline(s)!;
    const late = t(s) + 6_000;
    s = ev(s, { type: "ACK_ROLE", by: "v", now: late });
    expect(nextDeadline(s)).toBe(fullEnd);
    expect(() => ev(s, { type: "ACK_ROLE", by: "a", now: late })).toThrow();
    s = ev(s, { type: "ACK_ROLE", by: "w", now: late });
    expect(s.phase).toMatchObject({ kind: "SETUP", step: "VAMPIRES_SLEEP" });
  });
});

describe("Sevgili ölünce", () => {
  it("gece ölen Sevgili'de rol yazısıyla Sevgili sesi başlar ve son ekran uzamaz", () => {
    let s = nightKill(newGame(CAST), "l1");
    s = until(s, (x) => x.phase.kind === "DEATH_CHAIN" && x.phase.chain.frame?.kind === "ROLE");
    expect(musicFor(s)!.fx).toMatchObject({ cue: "LOVER_DEATH", loop: false, since: t(s) + 2_300 });
    s = until(s, (x) => x.phase.kind === "DEATH_CHAIN" && x.phase.chain.frame?.kind === "FAREWELL");
    expect(nextDeadline(s)! - t(s)).toBe(6_000);
  });

  it("Sevgili yoksa son ekran uzamaz", () => {
    let s = nightKill(newGame(CAST), "k1");
    s = until(s, (x) => x.phase.kind === "DEATH_CHAIN" && x.phase.chain.frame?.kind === "FAREWELL");
    expect(nextDeadline(s)! - t(s)).toBe(6_000);
  });
});

describe("rol açıklanınca çalan ses", () => {
  const roleFrame = (id: string) => (x: GameState) =>
    x.phase.kind === "DEATH_CHAIN" && x.phase.chain.frame?.kind === "ROLE" && x.phase.chain.frame.playerId === id;
  const shoot = (target: string) => {
    let s = until(newGame(CAST), dayOpen);
    s = ev(s, { type: "HUNTER_FIRE", by: "a", now: t(s) });
    s = reduce(s, { type: "TICK", now: nextDeadline(s)! }).state; // "AVCIYDI" ekranı
    return ev(s, { type: "HUNTER_TARGET", by: "a", target, now: t(s) });
  };

  it("Avcı köylüyü vurursa rolü açıklanırken 1 kez çalar ve Avcı'nın ölümünde de sürer", () => {
    let s = until(shoot("k1"), roleFrame("k1"));
    const start = t(s);
    expect(musicFor(s)!.fx).toMatchObject({ cue: "VILLAGER_TAKEN", loop: false, since: start + 2_300 });
    s = until(s, (x) => x.phase.kind === "DEATH_CHAIN" && x.phase.chain.frame?.kind === "REMORSE");
    expect(musicFor(s)!.fx).toMatchObject({ cue: "VILLAGER_TAKEN", since: start + 2_300 });
  });

  it("Avcı vampiri vurursa yalnızca silah sesi sürer; Sevgili'yi vurursa ayrı ses çalar", () => {
    const aim = shoot("v");
    const shot = musicFor(aim)!.fx!;
    expect(shot).toMatchObject({ cue: "HUNTER_SHOT", loop: false, since: t(aim) }); // dokunur dokunmaz
    expect(musicFor(until(aim, roleFrame("v")))!.fx).toMatchObject({ cue: "HUNTER_SHOT", since: shot.since });
    const s = until(shoot("l1"), roleFrame("l1"));
    expect(musicFor(s)!.fx).toMatchObject({ cue: "LOVER_TAKEN", since: t(s) + 2_300 });
  });

  it("Avcı silahını çekince müzik nişan boyunca sürer; süreyi kaçırırsa gündüze dönerken kısa ses çalar", () => {
    let s = until(newGame(CAST), dayOpen);
    s = ev(s, { type: "HUNTER_FIRE", by: "a", now: t(s) });
    const draw = musicFor(s)!.fx!;
    expect(draw).toMatchObject({ cue: "HUNTER_DRAW", since: t(s) });
    s = reduce(s, { type: "TICK", now: nextDeadline(s)! }).state; // "AVCIYDI" ekranı
    expect(musicFor(s)!.fx).toMatchObject({ cue: "HUNTER_DRAW", since: draw.since });
    s = until(s, dayOpen);
    expect(musicFor(s)).toMatchObject({ bed: { cue: "DAY_MUSIC" }, fx: { cue: "VILLAGER_TAKEN", since: t(s) } });
  });

  it("Enişte'nin götürdüğünün rolü yazılırken köylü, vampir ve Sevgili için ayrı ses çalar", () => {
    const take = (target: string) => {
      let s = nightKill(newGame(CAST), "e");
      s = until(s, revengeOf("e"));
      s = ev(s, { type: "REVENGE_PICK", by: "e", target, now: t(s) });
      return until(s, roleFrame(target));
    };
    expect(musicFor(take("k2"))!.fx!.cue).toBe("VILLAGER_TAKEN");
    expect(musicFor(take("v"))!.fx!.cue).toBe("ENISTE_VAMPIRE");
    expect(musicFor(take("l1"))!.fx!.cue).toBe("LOVER_TAKEN");
  });

  it("linçte köylü, vampir ve Sevgili için ayrı ses çalar", () => {
    const hang = (target: string) => until(lynch(newGame(CAST), target), roleFrame(target));
    expect(musicFor(hang("k1"))!.fx!.cue).toBe("VILLAGER_TAKEN");
    expect(musicFor(hang("v"))!.fx!.cue).toBe("VAMPIRE_HANGED");
    expect(musicFor(hang("l1"))!.fx!.cue).toBe("LOVER_DEATH");
  });

  it("son ekranda ses o ekranla birlikte kısılarak biter", () => {
    let s = until(shoot("k1"), (x) => x.phase.kind === "DEATH_CHAIN" && x.phase.chain.frame?.kind === "FAREWELL");
    expect(musicFor(s)!.fx!.until).toBe(nextDeadline(s));
  });
});
