// Botları kendi kendine oynatan deneme düzeneği (yalnızca testler kullanır).
import { SKIP_VOTE, createRng, isEvil, nextDeadline, type BotLevel, type RoleCounts } from "@vk/engine";
import { nextBotAt, runBots, syncBots } from "./bots.ts";
import { addBot, applyGameEvent, createRoom, startGame, type RoomRecord } from "./room.ts";

export const ok = <T>(r: { ok: true; value: T } | { ok: false; message: string }): T => {
  if (!r.ok) throw new Error(r.message);
  return r.value;
};
export const always = () => true;

export function lobby(levels: BotLevel[], seed = 1): RoomRecord {
  const rng = createRng(seed);
  let room = ok(createRoom("1234", "host", "h", "Ayşe", null, 0));
  levels.forEach((l, i) => (room = ok(addBot(room, "host", l, `b${i}`, 0, rng.next))));
  return room;
}

export function start(room: RoomRecord, seed: number, roles: RoleCounts | null = null, settings: Partial<RoomRecord["settings"]> = {}): RoomRecord {
  const r = { ...room, settings: { ...room.settings, votingMode: "OPEN" as const, customRoles: roles, ...settings } };
  return syncBots(ok(startGame(r, "host", 0, seed, "g")).room, 0);
}

/** Vampir takımındaki botların seviyesini değiştirir. */
export function withVampires(room: RoomRecord, level: BotLevel): RoomRecord {
  const bots = structuredClone(room.bots!);
  for (const [id, seat] of Object.entries(bots.seats)) if (isEvil(room.game!.players[id]!.role)) seat.level = level;
  return { ...room, bots };
}

/** Saati sıradaki olaya (motor ya da bot) götürür. */
export function step(room: RoomRecord): { room: RoomRecord; now: number } {
  const deadline = nextDeadline(room.game!) ?? Infinity;
  const bot = nextBotAt(room) ?? Infinity;
  const now = Math.max(1, Math.min(deadline, bot));
  if (deadline <= now) return { room: syncBots(ok(applyGameEvent(room, { type: "TICK", now })).room, now), now };
  const next = runBots(room, now).room;
  const at = nextBotAt(next);
  if (at !== null && at <= now) throw new Error("Bot saati geçmişte kaldı"); // alarm takılırdı
  return { room: next, now };
}

export function until(room: RoomRecord, done: (r: RoomRecord) => boolean, max = 5_000): { room: RoomRecord; now: number } {
  let now = 0;
  for (let i = 0; i < max; i++) {
    if (done(room)) return { room, now };
    ({ room, now } = step(room));
  }
  throw new Error(`Takıldı: ${JSON.stringify(room.game!.phase)}`);
}
export const open = (r: RoomRecord) => r.game!.phase.kind === "DAY" && r.game!.phase.stage === "OPEN";

/** İnsanı da bot yapar: baştan sona kendi kendine oynanan oyun. */
export const allBots = (r: RoomRecord, level: BotLevel): RoomRecord => ({ ...r, members: r.members.map((m) => ({ ...m, bot: m.bot ?? level })) });

/** Köylü botların, gerçekten vampir takımına giden oylarının oranı; `luck`: rastgele oyun beklenen oranı. */
export function accuracy(level: BotLevel, games: number, votingMode: "OPEN" | "CLOSED" = "OPEN", first = 0, vampires: BotLevel = "ORTA") {
  let hit = 0;
  let all = 0;
  let luck = 0;
  let split = 0;
  let village = 0;
  for (let s = first; s < first + games; s++) {
    let room = withVampires(start(allBots(lobby(Array(9).fill(level), s), level), s * 7 + 1, null, { votingMode }), vampires); // rakip hep aynı güçte
    while (room.status !== "POST_GAME") {
      const before = room;
      room = step(room).room;
      if (before.game!.phase.kind === "DAY" && room.game!.phase.kind === "VOTE_REVEAL") {
        const { players, day } = room.game!;
        const good = Object.entries(day!.votes).filter(([v, t]) => !isEvil(players[v]!.role) && t !== SKIP_VOTE);
        const others = Object.values(players).filter((p) => p.alive);
        for (const [, t] of good) {
          all++;
          hit += isEvil(players[t]!.role) ? 1 : 0;
          luck += others.filter((p) => isEvil(p.role)).length / (others.length - 1);
        }
        if (new Set(good.map(([, t]) => t)).size > 1) split++;
      }
    }
    if (room.game!.phase.kind === "GAME_OVER" && room.game!.phase.result.winner === "KOYLU") village++;
  }
  return { rate: hit / all, luck: luck / all, split, village: village / games };
}
