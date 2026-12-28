// Botların odadaki yaşamı: ne gördükleri, hangi saniyede oynayacakları ve hamlelerinin uygulanması (saf fonksiyonlar).
// Kararı @vk/engine/bots.ts verir ve yalnızca botun koltuğuna giden görünümü alır.
import {
  CONFESS_CHANCE,
  SKIP_VOTE,
  THREAT_CHANCE,
  banter,
  chooseVote,
  confess,
  createRng,
  decide,
  eligibleVoters,
  isEvil,
  mindOf,
  nearlyHanged,
  observeOwn,
  observePublic,
  speak,
  type BotLine,
  type BotsState,
  type Effect,
  type GhostHeat,
  type Millis,
  type PlayerId,
  type NightTurnKind,
  type PlayerView,
  type Rng,
} from "@vk/engine";
import { applyPlayerAction, roomView, type GameStep, type RoomRecord } from "./room.ts";

/** Yaşayan insanların oyu bitince botların kalan cümle ve oyları en geç bu kadar içinde gelir. */
const HURRY_SAY_MS = 6_000;
const HURRY_VOTE_MS = 12_000;
/** Oylar gündüzün son saniyelerine kalmaz. */
const VOTE_MARGIN_MS = 10_000;

const viewOf = (room: RoomRecord, id: PlayerId): PlayerView => roomView(room, id, () => true);
const isBanter = (s: BotsState["say"][number]): boolean => s.line?.kind === "LAF";
/** Atışmada iki cümle arası. */
const BANTER_GAP_MS = 2_200;
/** Aynı turda iki seçim yapan roller. */
const TWO_STEP: ReadonlySet<NightTurnKind> = new Set(["FALCI", "KELEPCECI", "POSTACI"]);
const running = (room: RoomRecord): boolean => Boolean(room.bots && room.game && room.status === "IN_GAME" && room.pausedAt == null);
const dayOpen = (room: RoomRecord): boolean => room.game?.phase.kind === "DAY" && room.game.phase.stage === "OPEN";

/** Botun şu an bir işi varsa: hangi iş ve ne kadar sonra (en az, en çok). */
function jobOf(room: RoomRecord, view: PlayerView, now: Millis): { key: string; from: Millis; to: Millis } | null {
  const game = view.game!;
  const p = game.phase;
  const left = "endsAt" in p && p.endsAt !== null ? p.endsAt - now : 0;
  /** Süre kısaysa pencere de kısalır. */
  const soon = (key: string, from: Millis, to: Millis) => {
    const end = Math.max(200, Math.min(to, left - 1_500));
    return { key: `${game.round}:${key}`, from: Math.min(from, end), to: end };
  };
  switch (p.kind) {
    case "SETUP":
      return !p.acknowledged && (p.step === "LOOK_ROLE" || p.reveal) ? soon(p.step, 1_000, 5_000) : null;
    case "DAY":
      if (p.stage === "BET") return p.bet && !p.bet.night ? soon(`BET:${p.bet.lynch ?? ""}`, 1_500, 7_000) : null;
      if (!p.canVote) return null;
      return { key: `${game.round}:VOTE`, from: Math.min(left / 2, Math.max(500, left - VOTE_MARGIN_MS)), to: Math.max(500, left - VOTE_MARGIN_MS) };
    case "VOTE_REVEAL":
      return p.defense === "READY" ? soon("DEFEND", 800, 3_500) : null;
    case "HUNTER_AIM":
      return p.stage === "AIM" && p.amHunter && !p.target ? soon("AIM", 3_000, 9_000) : null;
    case "DEATH_CHAIN":
      if (p.revenge?.amEniste && !p.revenge.target && p.revenge.options.length > 0) return soon("REVENGE", 2_000, 7_000);
      return p.shepherd?.amCoban && !p.shepherd.target ? soon("SHEPHERD", 2_000, 6_000) : null;
    case "NIGHT":
    case "NIGHT_CHAOS": {
      const mine = p.myTurn;
      if (p.stage !== "ACT" || !mine || mine.done || mine.options.length === 0) return null;
      const turn = p.kind === "NIGHT" ? p.turn : p.myTurn!.turn;
      const key = `N:${turn}:${mine.firstPick ?? ""}`;
      const human = (id: PlayerId) => view.players.some((x) => x.id === id && x.bot === null && x.alive);
      if (turn === "VAMPIR" && game.me.knownAllies.some(human)) {
        // İnsan vampir arkadaşını bekler; o seçince hemen ona uyar.
        if (Object.keys(mine.allyPicks ?? {}).some(human)) return soon(`${key}:FOLLOW`, 1_000, 3_000);
        return soon(key, left * 0.6, left * 0.85);
      }
      if (p.kind === "NIGHT_CHAOS") return mine.firstPick ? soon(key, 1_000, 4_000) : soon(key, 2_000, 10_000);
      // Süreden rolün canlı mı ölü mü, bot mu olduğu anlaşılmasın: hamle rastgele 3–7. saniyede biter,
      // 3 sn son sayımla tur, ölü rolün sahte turu gibi 6–10 sn sürer. İki seçimli rolde süre ikiye bölünür.
      return mine.firstPick || TWO_STEP.has(turn!) ? soon(key, 1_500, 3_500) : soon(key, 3_000, 7_000);
    }
    default:
      return null;
  }
}

/** Her değişiklikten sonra: botlar ekranlarına bakar, yeni işlerine saat verilir. Botsuz odaya dokunmaz. */
export function syncBots(room: RoomRecord, now: Millis): RoomRecord {
  if (!running(room)) return room;
  const game = room.game!;
  const bots = structuredClone(room.bots!);
  const rng = createRng(bots.rng);
  const between = (from: Millis, to: Millis) => Math.round(now + from + rng.next() * Math.max(0, to - from));
  const ids = Object.keys(bots.seats).filter((id) => game.players[id]);
  const alive = (id: PlayerId) => game.players[id]!.alive;
  const canTalk = (id: PlayerId) => alive(id) && !game.day!.silenced.includes(id);
  /** Atışmanın sırası bozulmasın: kalan cümleler birlikte taşınır. */
  const moveBanter = () => {
    let k = 0;
    bots.say = bots.say.map((s) => (isBanter(s) ? { ...s, at: now + 1_000 + BANTER_GAP_MS * k++ } : s));
  };

  ids.forEach((id, i) => {
    const view = viewOf(room, id);
    if (i === 0) observePublic(bots, view);
    observeOwn(bots.seats[id]!, view);
    const job = jobOf(room, view, now);
    if (!job || bots.passed[id] === job.key) delete bots.plan[id];
    else if (bots.plan[id]?.key !== job.key) bots.plan[id] = { key: job.key, at: between(job.from, job.to) };
  });

  if (dayOpen(room)) {
    const p = game.phase as Extract<typeof game.phase, { kind: "DAY" }>;
    const left = p.endsAt - now;
    if (bots.sayRound !== game.round) {
      // Her yaşayan bot günde 1–2 cümle yazar; hepsi sürenin ilk yarısında.
      bots.sayRound = game.round;
      bots.say = ids.filter(canTalk).flatMap((by) => Array.from({ length: rng.next() < 0.5 ? 1 : 2 }, () => ({ by, at: between(Math.min(3_000, left / 4), left / 2) })));
      const from = between(left * 0.15, left * 0.4);
      banter(ids.filter(canTalk), game.order.filter(alive), rng).forEach(({ by, line }, i) => bots.say.push({ by, at: from + i * BANTER_GAP_MS, line }));
    } else if (bots.held) {
      if (bots.say.some((s) => isBanter(s) && s.at <= now)) moveBanter();
      bots.say = bots.say.map((s) => (s.at <= now ? { ...s, at: between(1_000, 8_000) } : s));
    }
    bots.held = false;
    // Oy kullanabilecek bütün insanlar oyunu verdiyse beklenecek kimse yok.
    if (eligibleVoters(game).every((id) => bots.seats[id] || game.day!.votes[id] !== undefined)) {
      if (bots.say.some((s) => isBanter(s) && s.at > now + HURRY_SAY_MS)) moveBanter();
      bots.say = bots.say.map((s) => (s.at > now + HURRY_SAY_MS ? { ...s, at: between(500, HURRY_SAY_MS) } : s));
      for (const plan of Object.values(bots.plan)) if (plan.at > now + HURRY_VOTE_MS) plan.at = between(HURRY_SAY_MS, HURRY_VOTE_MS);
    }
    for (const by of ids) {
      if (!alive(by) || bots.risked[by] === game.round || game.day!.silenced.includes(by) || !nearlyHanged(viewOf(room, by))) continue;
      bots.risked[by] = game.round;
      const line: BotLine | null = rng.next() < CONFESS_CHANCE ? confess(viewOf(room, by), mindOf(bots, by, game.round, {}), rng) : rng.next() < THREAT_CHANCE ? { kind: "TEHDIT" } : null;
      if (line) bots.say.push({ by, at: between(Math.min(700, left / 4), Math.min(2_200, left / 2)), line });
    }
    // Atışanlardan biri öldüyse atışma da biter.
    if (bots.say.some((s) => s.line?.kind === "LAF" && !(alive(s.by) && alive(s.line.to)))) bots.say = bots.say.filter((s) => !isBanter(s));
    bots.say = bots.say.filter((s) => alive(s.by));
  } else bots.held = true;

  bots.rng = rng.state;
  return { ...room, bots };
}

/** Sıradaki bot hamlesinin ya da cümlesinin anı. */
export function nextBotAt(room: RoomRecord): Millis | null {
  if (!running(room)) return null;
  const { plan, say } = room.bots!;
  const times = [...Object.values(plan), ...(dayOpen(room) ? say : [])].map((x) => x.at);
  return times.length > 0 ? Math.min(...times) : null;
}

/** Zamanı gelen cümleleri yazar, hamleleri oynar. */
export function runBots(start: RoomRecord, now: Millis, heat: GhostHeat = {}): GameStep {
  let room = syncBots(start, now);
  const effects: Effect[] = [];
  // Bir hamle fazı değiştirebilir: her adımda yeniden bakılır. Her tur bir iş bitirir.
  for (let i = 0; i < 100 && running(room); i++) {
    const { plan, say } = room.bots!;
    const line = dayOpen(room) ? say.find((s) => s.at <= now) : undefined;
    if (line) {
      room = talk(room, line, heat);
      continue;
    }
    const due = Object.keys(plan).find((id) => plan[id]!.at <= now);
    if (!due) break;
    const step = play(room, due, now, heat);
    effects.push(...step.effects);
    room = syncBots(step.room, now);
  }
  return { room, effects };
}

/** Botların durumunun bir kopyasıyla çalışır; `fn` kopyayı değiştirir. */
function withBots<T>(room: RoomRecord, fn: (bots: BotsState, rng: Rng) => T): { room: RoomRecord; value: T } {
  const bots = structuredClone(room.bots!);
  const rng = createRng(bots.rng);
  const value = fn(bots, rng);
  bots.rng = rng.state;
  return { room: { ...room, bots }, value };
}

function talk(room: RoomRecord, slot: BotsState["say"][number], heat: GhostHeat): RoomRecord {
  const view = viewOf(room, slot.by);
  const { round } = room.game!;
  return withBots(room, (bots, rng) => {
    bots.say = bots.say.filter((s) => s.by !== slot.by || s.at !== slot.at || s.line?.kind !== slot.line?.kind);
    const mind = mindOf(bots, slot.by, round, heat);
    const mine = bots.chat.filter((m) => m.round === round && m.by === slot.by && m.line.kind !== "LAF").map((m) => m.line);
    const about = (l: BotLine) => ("a" in l ? l.a : "");
    let line = slot.line ?? speak(view, mind, rng);
    // Aynı kişi hakkında iki kez konuşmasın, "emin değilim"i sonradan söylemesin.
    for (let i = 0; i < 6 && !slot.line && line.kind !== "ACIKLA" && mine.some((m) => about(m) === about(line) || line.kind === "EMIN_DEGIL"); i++) line = speak(view, mind, rng);
    if (!slot.line && mine.some((m) => JSON.stringify(m) === JSON.stringify(line))) return;
    if (line.kind === "VAMPIR" || line.kind === "SUPHELI") mind.seat.facts.accused = { round, id: line.a };
    const caught = line.kind === "ACIKLA" ? line.facts.find((f) => f.kind === "TAKIM" && f.evil) : undefined;
    if (caught) mind.seat.facts.accused = { round, id: caught.a };
    const day = room.game!.day;
    bots.chat.push({ id: (bots.chat.at(-1)?.id ?? 0) + 1, round, by: slot.by, line, song: day?.singers.includes(slot.by) ?? false });
    // Oy veremeyenin (sarhoş) düşüncesi de dökümde olsun; oy verince kesinleşir.
    if (!bots.thoughts.some((t) => t.round === round && t.by === slot.by)) think(bots, round, slot.by, chooseVote(view, mind, rng).thought, isEvil(view.game!.me.role));
  }).room;
}

function think(bots: BotsState, round: number, by: PlayerId, target: PlayerId | null, evil: boolean): void {
  bots.thoughts = [...bots.thoughts.filter((t) => t.round !== round || t.by !== by), { round, by, target, evil }];
}

function play(room: RoomRecord, id: PlayerId, now: Millis, heat: GhostHeat): GameStep {
  const view = viewOf(room, id);
  const { round } = room.game!;
  const { room: next, value: action } = withBots(room, (bots, rng) => {
    const { key } = bots.plan[id]!;
    delete bots.plan[id];
    const mind = mindOf(bots, id, round, heat);
    const choice = decide(view, mind, rng);
    if (!choice) bots.passed[id] = key;
    if (choice?.thought !== undefined) think(bots, round, id, choice.thought, isEvil(view.game!.me.role));
    const { facts } = mind.seat;
    if (choice?.action.type === "BET" && facts.bet?.round !== round) facts.bet = { round, lynch: choice.action.target };
    return choice?.action ?? null;
  });
  if (!action) return { room: next, effects: [] };
  const res = applyPlayerAction(next, id, action, now);
  if (res.ok) return res.value;
  if (action.type === "DAY_VOTE") {
    const skip = applyPlayerAction(next, id, { type: "DAY_VOTE", target: SKIP_VOTE }, now);
    if (skip.ok) return skip.value;
  }
  // Beklenmedik biçimde reddedildi: bot bu işi bırakır, oyun süresiyle ilerler.
  return { room: withBots(next, (bots) => void (bots.passed[id] = room.bots!.plan[id]!.key)).room, effects: [] };
}
