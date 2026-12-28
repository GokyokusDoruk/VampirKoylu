import { describe, expect, it } from "vitest";
import { chooseVote, freeBotName, mindOf, newBots, speak, suspicion, type BotLevel, type BotMessage, type BotsState, type DayLog } from "./bots.ts";
import type { PlayerView } from "./protocol.ts";
import { createRng } from "./rng.ts";
import { SKIP_VOTE, type PlayerId, type RevealCategory, type RoleId } from "./types.ts";

const IDS = ["me", "a", "b", "c", "d", "e", "v", "k"];

/** 8 kişilik oyunda 3. günün ekranı; `dead`: ölenlerin açıklanan kategorisi. */
function view(role: RoleId, dead: Record<PlayerId, RevealCategory> = {}, over: { allies?: PlayerId[]; seen?: Record<PlayerId, "VAMPIR" | "KOYLU">; round?: number; votingMode?: "OPEN" | "CLOSED"; tally?: Record<PlayerId, number> } = {}): PlayerView {
  return {
    players: IDS.map((id) => ({ id, name: id, connected: true, disconnectedSince: null, isHost: false, alive: !dead[id], revealed: dead[id] ?? null, bot: "ZOR" })),
    me: { id: "me", isHost: false, isNarrator: false },
    settings: { votingMode: over.votingMode ?? "OPEN", customRoles: { VAMPIR: 2, POLIS: 1, DUKTUR: 1, KOYLU: 4 } },
    game: {
      round: over.round ?? 3,
      me: { role, alive: true, knownAllies: over.allies ?? [], note: null, gamble: null, cult: null, cultMates: [], shaved: {}, seen: over.seen ?? {} },
      doubts: { wolf: false, curse: false },
      phase: { kind: "DAY", stage: "OPEN", bet: null, canVote: true, canFire: false, cuffs: [], defended: null, tally: over.tally ?? {}, votes: null, eligibleCount: 7 },
    },
  } as unknown as PlayerView;
}

const day = (round: number, votes: Record<PlayerId, PlayerId> | null, hanged: PlayerId | null): DayLog => ({ round, votes, tally: {}, hanged, alive: IDS });

function bots(level: BotLevel, days: DayLog[], chat: BotMessage[] = []): BotsState {
  const s = newBots({ me: level }, 1);
  s.seats.me!.traits = { votes: 1, talk: 1, focus: 1 };
  return { ...s, days, chat };
}
/** Rastgele içgüdü payı silinsin diye çok kez ortalaması. */
function mean(v: PlayerView, s: BotsState): Record<PlayerId, number> {
  const rng = createRng(5);
  const out: Record<PlayerId, number> = {};
  for (let i = 0; i < 200; i++) for (const [id, p] of Object.entries(suspicion(v, mindOf(s, "me", v.game!.round, {}), rng))) out[id] = (out[id] ?? 0) + p / 200;
  return out;
}

describe("bot adı", () => {
  it("odada olmayan bir ad verir, liste bitince sayı ekler", () => {
    const names: string[] = ["DORUK"];
    for (let i = 0; i < 15; i++) names.push(freeBotName(names, () => 0));
    expect(names.slice(1, 4)).toEqual(["Dilan", "Kadir", "Şahin"]);
    expect(names.at(-1)).toBe("Dilan 2");
  });
});

describe("oylar kanıttır", () => {
  // v asıldı ve vampir çıktı: a ona oy verdi, b başkasına; v'nin kendisi a'ya oy verdi.
  const caught = day(2, { a: "v", b: "a", c: "v", v: "a", d: "v" }, "v");

  it("vampire oy veren daha masum, vampir asılırken başkasına oy veren daha şüpheli", () => {
    for (const level of ["ORTA", "ZOR"] as const) {
      const p = mean(view("KOYLU", { v: "VAMPIR" }), bots(level, [caught]));
      expect(p.a).toBeLessThan(p.e!);
      expect(p.b).toBeGreaterThan(p.e!);
    }
  });

  it("köylü astıranlar biraz daha şüpheli", () => {
    const p = mean(view("KOYLU", { k: "KOYLU" }), bots("ZOR", [day(2, { a: "k", b: "k", c: "d" }, "k")]));
    expect(p.a).toBeGreaterThan(p.c!);
  });

  it("orta bot iki günden eskisini unutur, zor bot unutmaz; kolay bot hiç bakmaz", () => {
    const old = { ...caught, round: 1 };
    const spread = (level: BotLevel) => {
      const p = mean(view("KOYLU", { v: "VAMPIR" }), bots(level, [old]));
      return p.b! - p.a!;
    };
    expect(spread("ZOR")).toBeGreaterThan(0.15);
    expect(Math.abs(spread("ORTA"))).toBeLessThan(0.06);
    expect(Math.abs(spread("KOLAY"))).toBeLessThan(0.06);
  });

  it("kapalı oylamada yalnızca toplamlara bakar", () => {
    const p = mean(view("KOYLU", {}, { votingMode: "CLOSED" }), bots("ZOR", [{ ...day(3, null, null), tally: { a: 4 } }]));
    expect(p.a).toBeGreaterThan(p.b!);
  });
});

describe("rol açıklamaları", () => {
  const claim = (by: PlayerId, a: PlayerId, evil: boolean): BotMessage => ({ id: 1, round: 2, by, song: false, line: { kind: "ACIKLA", role: "POLIS", facts: [{ kind: "TAKIM", a, evil }] } });

  it("açıklamaya kulak verir ama kesin bilgi saymaz", () => {
    const p = mean(view("KOYLU"), bots("ZOR", [], [claim("a", "b", true)]));
    expect(p.b).toBeGreaterThan(p.c! + 0.2);
    expect(p.b).toBeLessThan(0.95);
  });

  it("gerçek Polis, Polis taklidi yapanı anlar", () => {
    const p = mean(view("POLIS"), bots("ZOR", [], [claim("a", "b", true)]));
    expect(p.a).toBeGreaterThan(0.9);
  });

  it("Polis ilk gün bir şey açıklamaz; sonra bazen açıklar, bazen susar", () => {
    const says = (round: number) => {
      const v = view("POLIS", {}, { seen: { b: "VAMPIR" }, round });
      const rng = createRng(3);
      return Array.from({ length: 200 }, () => speak(v, mindOf(bots("ZOR", []), "me", round, {}), rng)).filter((l) => l.kind === "ACIKLA").length;
    };
    expect(says(1)).toBe(0);
    expect(says(2)).toBeGreaterThan(40);
    expect(says(2)).toBeLessThan(140);
  });
});

describe("karar", () => {
  it("asılan vampiri dün savunmuş olan, zor bota şüpheli gelir", () => {
    const v = view("KOYLU", { v: "VAMPIR" });
    const s = bots("ZOR", []);
    const score = () => suspicion(v, mindOf(s, "me", 3, {}), createRng(5)).b!;
    const before = score();
    s.chat.push({ id: 1, round: 2, by: "b", song: false, line: { kind: "MASUM", a: "v" } });
    expect(score()).toBeGreaterThan(before * 1.3);
  });

  it("ilk gündüz her seviye ve rolde botların yaklaşık %95’i kimse ölmesin der, sonraki gün demez", () => {
    for (const level of ["KOLAY", "ORTA", "ZOR"] as const) {
      for (const role of ["VAMPIR", "POLIS", "KOYLU"] as const) {
        const skips = (round: number) => {
          const rng = createRng(9);
          const v = view(role, {}, { round, allies: role === "VAMPIR" ? ["v"] : [] });
          return Array.from({ length: 600 }, () => chooseVote(v, mindOf(bots(level, []), "me", round, {}), rng)).filter((c) => c.target === SKIP_VOTE).length / 600;
        };
        expect(skips(1)).toBeGreaterThan(0.91);
        expect(skips(1)).toBeLessThan(0.985);
        expect(skips(2)).toBeLessThan(0.3);
      }
    }
  });

  it("vampir bot arkadaşını suçlamaz; ona ancak gizlenmek için arada oy verir (zor daha sık)", () => {
    for (const [level, low, high] of [["ORTA", 0.04, 0.17], ["ZOR", 0.41, 0.59]] as const) {
      let friendly = 0;
      const rng = createRng(4);
      const v = view("VAMPIR", {}, { allies: ["v"] });
      const mind = mindOf(bots(level, []), "me", 3, {});
      for (let i = 0; i < 300; i++) {
        const vote = chooseVote(v, mind, rng);
        if (vote.target === "v") friendly++;
        expect(vote.thought).not.toBe("v");
        const line = speak(v, mind, rng);
        if (line.kind === "VAMPIR" || line.kind === "SUPHELI") expect(line.a).not.toBe("v");
      }
      expect(friendly / 300).toBeGreaterThan(low);
      expect(friendly / 300).toBeLessThan(high);
    }
  });

  it("vampiri bulan Polis: zor neredeyse hep, kolay çoğu zaman ona oy vermez", () => {
    const share = (level: BotLevel) => {
      const rng = createRng(6);
      const v = view("POLIS", {}, { seen: { b: "VAMPIR" } });
      return Array.from({ length: 300 }, () => chooseVote(v, mindOf(bots(level, []), "me", 3, {}), rng).target).filter((t) => t === "b").length / 300;
    };
    expect(share("ZOR")).toBeGreaterThan(0.85);
    expect(share("ORTA")).toBeGreaterThan(0.6);
    expect(share("KOLAY")).toBeLessThan(0.5);
  });

  it("aynı tohum aynı kararı verir", () => {
    const once = () => chooseVote(view("KOYLU"), mindOf(bots("ZOR", []), "me", 3, {}), createRng(8));
    expect(once()).toEqual(once());
  });
});
