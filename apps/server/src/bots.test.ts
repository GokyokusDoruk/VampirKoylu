import { ROLES, SKIP_VOTE, createRng, defaultRoleCounts, isEvil, type BotLevel, type RoleCounts, type RoleId } from "@vk/engine";
import { describe, expect, it } from "vitest";
import { nextBotAt, runBots, syncBots } from "./bots.ts";
import { allBots, always, lobby, ok, open, start, step, until } from "./bots.sim.ts";
import { addBot, applyPlayerAction, joinRoom, leaveRoom, markConnected, markDisconnected, roomView, type RoomRecord } from "./room.ts";

describe("lobi", () => {
  it("botu yalnızca kurucu ekler; adlar benzersizdir ve 20 kişide durur", () => {
    const room = lobby(Array(19).fill("ORTA"));
    expect(new Set(room.members.map((m) => m.name)).size).toBe(20);
    expect(room.members.filter((m) => / 2$/.test(m.name))).toHaveLength(5);
    expect(addBot(room, "host", "ZOR", "x", 0).ok).toBe(false);
    expect(addBot(lobby(["ZOR"]), "b0", "ZOR", "x", 0).ok).toBe(false);
    expect(addBot(lobby([]), "host", "ÇOK ZOR" as BotLevel, "x", 0).ok).toBe(false);
  });

  it("botun adıyla giren insan adı alır, bot başka ada geçer; oyun sırasında botun yerine geçilemez", () => {
    const room = lobby(["ZOR", "KOLAY"]);
    const name = room.members[1]!.name;
    const res = ok(joinRoom(room, "p1", "hash", name.toUpperCase(), null, 0, always));
    expect(res.playerId).toBe("p1");
    expect(res.room.members.map((m) => m.id)).toEqual(["host", "b0", "b1", "p1"]);
    expect(new Set(res.room.members.map((m) => m.name.toLocaleLowerCase("tr"))).size).toBe(4);
    expect(joinRoom({ ...room, status: "IN_GAME" }, "p1", "hash", name, null, 0, () => false).ok).toBe(false);
  });

  it("kurucu çıkınca bot kurucu olmaz; son insan çıkınca oda kapanır", () => {
    const room = lobby(["ZOR"]);
    const two = ok(joinRoom(room, "p1", "hash", "Can", null, 0, always)).room;
    expect(ok(leaveRoom(two, "host"))).toMatchObject({ hostId: "p1", narratorId: "p1" });
    expect(ok(leaveRoom(room, "host"))).toBeNull();
  });
});

describe("gündüz", () => {
  const game = (levels: BotLevel[], seed = 3, roles: RoleCounts | null = null) => until(start(lobby(levels), seed, roles), open);

  it("cümleler sürenin ilk yarısında, oylar ikinci yarısında gelir; herkes 1–2 cümle yazar", () => {
    let { room, now } = game(["KOLAY", "ORTA", "ZOR", "ORTA", "ZOR"]);
    const t0 = now;
    const end = (room.game!.phase as { endsAt: number }).endsAt;
    const half = t0 + (end - t0) / 2;
    const at: number[] = [];
    while (open(room) && now < end - 10_500) {
      const before = room;
      ({ room, now } = step(room));
      const fresh = room.bots!.chat.slice(before.bots!.chat.length);
      if (fresh.some((m) => m.line.kind !== "ITIRAF" && m.line.kind !== "TEHDIT")) expect(now).toBeLessThanOrEqual(half);
      const votes = Object.keys(room.game!.day?.votes ?? {}).length;
      if (votes > Object.keys(before.game!.day!.votes).length) {
        expect(now).toBeGreaterThanOrEqual(half);
        expect(now).toBeLessThanOrEqual(end - 9_000);
        at.push(now);
      }
    }
    expect(at.length).toBeGreaterThanOrEqual(3);
    expect(new Set(at).size).toBe(at.length);
    for (const id of ["b0", "b1", "b2", "b3", "b4"]) {
      const n = room.bots!.chat.filter((m) => m.by === id && !["ITIRAF", "LAF", "TEHDIT"].includes(m.line.kind)).length;
      expect(n).toBeGreaterThanOrEqual(1);
      expect(n).toBeLessThanOrEqual(2);
    }
  });

  it("insanlar oy verince botlar 12 saniye içinde bitirir", () => {
    let { room, now } = game(["ORTA", "ZOR", "ZOR", "KOLAY"]);
    const t0 = now;
    room = syncBots(ok(applyPlayerAction(room, "host", { type: "DAY_VOTE", target: SKIP_VOTE }, now)).room, now);
    while (open(room)) ({ room, now } = step(room));
    expect(now - t0).toBeLessThanOrEqual(12_000 + 3_000);
    expect(room.bots!.chat.length).toBeGreaterThanOrEqual(4);
  });

  it("susturulan bot yazmaz, şarkıcının cümlesi şarkıyla çıkar", () => {
    let { room } = game(["ORTA", "ZOR", "ZOR", "KOLAY"]);
    room = { ...room, game: { ...room.game!, day: { ...room.game!.day!, silenced: ["b0"], singers: ["b1"] } }, bots: { ...room.bots!, sayRound: 0, say: [] } };
    room = until(syncBots(room, room.game!.phaseStartedAt), (r) => !open(r)).room;
    expect(room.bots!.chat.some((m) => m.by === "b0")).toBe(false);
    expect(room.bots!.chat.filter((m) => m.by === "b1").every((m) => m.song)).toBe(true);
    expect(room.bots!.chat.some((m) => m.by === "b2" && !m.song)).toBe(true);
  });

  it("botlar her gün bir kez atışır: laf, cevap, araya giren; insan hemen oy verse de sıra bozulmaz", () => {
    for (const hurry of [false, true]) {
      for (let seed = 1; seed <= 12; seed++) {
        let { room, now } = game(["ORTA", "ZOR", "KOLAY", "ZOR"], seed);
        if (hurry) room = syncBots(ok(applyPlayerAction(room, "host", { type: "DAY_VOTE", target: SKIP_VOTE }, now)).room, now);
        room = until(room, (r) => r.game!.phase.kind !== "DAY").room;
        const laf = room.bots!.chat.flatMap((m) => (m.line.kind === "LAF" ? [{ ...m.line, by: m.by }] : []));
        expect(laf.map((l) => l.part)).toEqual([0, 1, 2]);
        expect(laf[1]!.by).toBe(laf[0]!.to);
        expect(new Set(laf.map((l) => l.by)).size).toBe(3);
      }
    }
  });

  it("asılmasına 1–2 oy kalan bot yaklaşık %10 ihtimalle, günde en fazla bir kez rolünü itiraf eder; itirafların yaklaşık %40’ı yalandır", () => {
    const { room, now } = game(["ORTA", "ZOR", "ZOR", "KOLAY", "ORTA", "ZOR"]);
    let n = 0;
    let threats = 0;
    let honest = 0;
    for (let s = 0; s < 1500; s++) {
      const votes = (count: number): RoomRecord => ({ ...room, bots: { ...room.bots!, rng: s, say: [] }, game: { ...room.game!, day: { ...room.game!.day!, votes: Object.fromEntries(["host", "b1", "b2"].slice(0, count).map((id) => [id, "b0"])) } } });
      expect(syncBots(votes(1), now).bots!.say).toEqual([]); // tek oy tehlike değil
      const after = syncBots(syncBots(votes(2), now), now);
      expect(after.bots!.risked).toEqual({ b0: 1 });
      expect(after.bots!.say.length).toBeLessThanOrEqual(1);
      if (after.bots!.say[0]?.line?.kind === "TEHDIT") threats++;
      const confess = after.bots!.say.filter((x) => x.line?.kind === "ITIRAF");
      expect(confess.length).toBeLessThanOrEqual(1);
      if (confess.length === 0) continue;
      n++;
      const said = runBots(after, confess[0]!.at).room.bots!.chat.find((m) => m.by === "b0")!;
      if (said.line.kind !== "ITIRAF") throw new Error("İtiraf bekleniyordu");
      if (said.line.role === room.game!.players.b0!.role) honest++;
      else expect(isEvil(said.line.role)).toBe(false);
    }
    expect(n).toBeGreaterThan(110);
    expect(n).toBeLessThan(190);
    expect(honest / n).toBeGreaterThan(0.48);
    expect(honest / n).toBeLessThan(0.72);
    expect(threats).toBeGreaterThan(100);
  });

  it("gece turunun süresinden rolün sahibi canlı bot mu ölü mü anlaşılmaz", () => {
    const roles: RoleCounts = { VAMPIR: 1, DUKTUR: 1, POLIS: 1, FALCI: 1, KELEPCECI: 1, POSTACI: 1, BEKCI: 1, KOYLU: 3 };
    const spans: Record<"bot" | "dead", number[]> = { bot: [], dead: [] };
    const doctor = new Set<number>();
    for (let seed = 1; seed <= 40; seed++) {
      let room = start(lobby(Array(9).fill("ORTA")), seed, roles);
      let began = 0;
      while (room.status !== "POST_GAME") {
        const before = room;
        let now: number;
        ({ room, now } = step(room));
        const [a, b] = [before.game!.phase, room.game!.phase];
        if (b.kind === "NIGHT" && b.stage === "ACT" && !(a.kind === "NIGHT" && a.stage === "ACT")) began = now;
        if (!(a.kind === "NIGHT" && a.stage === "ACT") || (b.kind === "NIGHT" && b.stage === "ACT") || a.turn === "VAMPIR") continue;
        const owner = Object.entries(before.game!.players).find(([, p]) => p.role === a.turn)!;
        if (owner[0] === "host" && owner[1].alive) continue; // insan oynamıyor
        const span = (now - began) / 1000;
        spans[owner[1].alive ? "bot" : "dead"].push(span);
        if (a.turn === "DUKTUR" && owner[1].alive) doctor.add(Math.round(span));
      }
    }
    for (const list of [spans.bot, spans.dead]) {
      expect(list.length).toBeGreaterThan(60);
      expect(Math.min(...list)).toBeGreaterThanOrEqual(5.9);
      expect(Math.max(...list)).toBeLessThanOrEqual(10.1);
    }
    const mean = (l: number[]) => l.reduce((x, y) => x + y, 0) / l.length;
    expect(Math.abs(mean(spans.bot) - mean(spans.dead))).toBeLessThan(0.5);
    expect(doctor.size).toBeGreaterThanOrEqual(4); // hep aynı saniyede basmaz
  });

  it("vampir bot da rolüne ve arkadaşlarına bakıp Gördüm’e basar, hepsi başka anda", () => {
    const acks = new Set<number>();
    let room = start(lobby(Array(7).fill("ZOR")), 3, { VAMPIR: 2, KOYLU: 6 });
    let looked = false;
    while (room.game!.phase.kind === "SETUP") {
      const p = room.game!.phase;
      if (p.step === "LOOK_ROLE") for (const plan of Object.values(room.bots!.plan)) acks.add(plan.at);
      const next = step(room);
      // İki vampir de botsa adım, süre dolmadan biter: hepsi "Gördüm" dedi.
      if (p.step === "VAMPIRES_LOOK" && next.room.game!.phase !== p && !(next.room.game!.phase.kind === "SETUP" && next.room.game!.phase.step === p.step)) looked = next.now < p.endsAt;
      room = next.room;
    }
    expect(room.game!.players.host!.role).toBe("KOYLU");
    expect(acks.size).toBeGreaterThanOrEqual(7);
    expect(looked).toBe(true);
  });

  it("Avukat oyları iade edince botlar yeniden oy verir", () => {
    const roles: RoleCounts = { VAMPIR: 1, AVUKAT: 1, KOYLU: 5 };
    // İnsanın Avukat olduğu bir dağıtım bul.
    let room = Array.from({ length: 60 }, (_, s) => start(lobby(Array(6).fill("ORTA")), s, roles)).find((r) => r.game!.players.host!.role === "AVUKAT")!;
    let now: number;
    ({ room, now } = until(until(room, open).room, (r) => Object.keys(r.game!.day!.votes).length >= 2));
    const client = room.game!.order.find((id) => id !== "host" && room.game!.players[id]!.alive)!;
    room = syncBots(ok(applyPlayerAction(room, "host", { type: "DEFEND", target: client }, now)).room, now);
    expect(room.game!.day!.votes).toEqual({});
    room = until(room, (r) => r.game!.phase.kind !== "DAY").room;
    const votes = room.game!.day!.votes;
    expect(Object.keys(votes).length).toBeGreaterThanOrEqual(4);
    expect(Object.values(votes)).not.toContain(client);
  });

  it("kurucu çıkınca botlar durur, dönünce kaldığı saniyeden sürer", () => {
    const { room, now } = game(["ORTA", "ZOR", "ZOR"]);
    const at = nextBotAt(room)!;
    const paused = markDisconnected(room, "host", now);
    expect(nextBotAt(paused)).toBeNull();
    expect(nextBotAt(markConnected(paused, "host", now + 60_000))).toBe(at + 60_000);
  });

  it("gerçek düşünceler ve botların hafızası oyun bitmeden hiçbir telefona gitmez", () => {
    const { room } = until(game(["ZOR", "ZOR", "ORTA", "ORTA"]).room, (r) => r.bots!.thoughts.length >= 3);
    const view = roomView(room, "host", always);
    expect(view.botRecap).toBeNull();
    expect(view.botChat.length).toBeGreaterThan(0);
    expect(JSON.stringify(view)).not.toMatch(/thought|facts|traits/);
    const over = until(room, (r) => r.status === "POST_GAME").room;
    expect(roomView(over, "host", always).botRecap!.some((r) => r.said.length > 0 && r.thought)).toBe(true);
  });
});

describe("bot yalnızca kendi ekranını bilir", () => {
  it("görmemesi gereken roller değişince kararı değişmez", () => {
    for (const votingMode of ["OPEN", "CLOSED"] as const) {
      const base = until(start(lobby(Array(8).fill("ZOR")), 5, null, { votingMode }), (r) => open(r) && r.game!.round === 2).room;
      const { players } = base.game!;
      const bot = Object.keys(base.bots!.seats).find((id) => players[id]!.alive && players[id]!.role === "KOYLU") ?? Object.keys(base.bots!.seats).find((id) => players[id]!.alive && ["DUKTUR", "BEKCI", "SARHOS", "AVCI"].includes(players[id]!.role))!;
      const hidden = base.game!.order.filter((id) => id !== bot && players[id]!.alive);
      const evil = hidden.find((id) => isEvil(players[id]!.role))!;
      const good = hidden.find((id) => ROLES[players[id]!.role].team === "KOYLU" && players[id]!.role !== "SEVGILI")!;
      const swapped = { ...players, [evil]: { ...players[evil]!, role: players[good]!.role }, [good]: { ...players[good]!, role: players[evil]!.role } };
      const at = base.bots!.plan[bot]!.at;
      const voteOf = (r: RoomRecord) => {
        // Yalnızca bu botun hamlesi oynasın: diğerleri beklesin.
        const quiet = { ...r, bots: { ...r.bots!, plan: Object.fromEntries(Object.entries(r.bots!.plan).map(([id, p]) => [id, id === bot ? p : { ...p, at: at + 1_000 }])), say: [] } };
        const out = runBots(quiet, at).room;
        return [out.game!.day!.votes[bot], out.game!.phase.kind];
      };
      expect(voteOf({ ...base, game: { ...base.game!, players: swapped } })).toEqual(voteOf(base));
    }
  });
});

describe("deneme oyunları", () => {
  const everyRole = (n: number, rng: ReturnType<typeof createRng>): RoleCounts => {
    const evil = Math.max(1, Math.floor((n - 1) / 4));
    const set: RoleCounts = {};
    const put = (r: RoleId, k = 1) => (set[r] = (set[r] ?? 0) + k);
    const evils = rng.shuffle<RoleId>(["VAMPIR", "KURT_ADAM", "YARASA"]);
    for (let i = 0; i < evil; i++) put(i < 3 ? evils[i]! : "VAMPIR");
    let free = n - evil;
    for (const r of rng.shuffle((Object.keys(ROLES) as RoleId[]).filter((r) => !isEvil(r) && r !== "KOYLU"))) {
      const k = r === "SEVGILI" ? 2 : 1;
      if (free >= k) (put(r, k), (free -= k));
    }
    if (free > 0) put("KOYLU", free);
    return set;
  };

  it("her kişi sayısında, her rolle, sıralı ve kaos gecede oyun takılmadan biter", () => {
    const rng = createRng(9);
    const seen = new Set<RoleId>();
    const lines = new Set<string>();
    const fakes = new Set<RoleId>();
    for (let n = 4; n <= 20; n++) {
      for (let k = 0; k < 6; k++) {
        const levels = Array.from({ length: n - 1 }, () => rng.pick<BotLevel>(["KOLAY", "ORTA", "ZOR"]));
        const roles = k < 4 ? everyRole(n, rng) : defaultRoleCounts(n);
        const room = start(allBots(lobby(levels), "ORTA"), n * 100 + k, roles, { chaos: k % 2 === 1, votingMode: k % 3 === 0 ? "CLOSED" : "OPEN" });
        const over = until(room, (r) => r.status === "POST_GAME").room;
        for (const r of Object.keys(roles) as RoleId[]) seen.add(r);
        for (const m of over.bots!.chat) {
          lines.add(m.line.kind);
          if (m.line.kind !== "ACIKLA") continue;
          expect(m.round).toBeGreaterThan(1); // ilk gün kimse rolünü açıklamaz
          if (over.game!.players[m.by]!.role !== m.line.role) fakes.add(m.line.role);
        }
        // Botlar gerçekten oynuyor: kimse reddedilen bir hamlede kalmadı.
        expect(Object.values(over.bots!.passed).filter((key) => !key.endsWith("DEFEND"))).toEqual([]);
      }
    }
    expect(seen.size).toBe(Object.keys(ROLES).length);
    expect(lines.size).toBe(10);
    expect(fakes.size).toBeGreaterThan(6); // yalnızca Polis değil, her rolün sahtesi çıkar
  }, 120_000);
});
