// Botların kararları (tasarım: docs/superpowers/specs/2026-12-28-botlar-design.md).
// Bot yalnızca o koltuktaki telefona giden PlayerView'i ve ondan biriktirdiği hafızayı görür; GameState buraya hiç girmez.
import { defaultRoleCounts } from "./distribution.ts";
import type { GhostHeat } from "./ghosts.ts";
import type { GameAction, PlayerView } from "./protocol.ts";
import { createRng, type Rng } from "./rng.ts";
import { ROLES, isEvil } from "./roles.ts";
import { SKIP_VOTE, type InfoNote, type NightTurnKind, type PlayerId, type RoleCounts, type RoleId } from "./types.ts";

export type BotLevel = "KOLAY" | "ORTA" | "ZOR";
export const BOT_LEVELS: readonly BotLevel[] = ["KOLAY", "ORTA", "ZOR"];

const BOT_NAMES = ["Doruk", "Dilan", "Kadir", "Şahin", "Nil", "Alper", "Özlem", "Ekin", "Berk", "Altay", "Eren", "Mert", "Onur", "Özge"] as const;

/** Odada kullanılmayan rastgele bir bot adı; liste biterse "Doruk 2" gibi sayı eklenir. */
export function freeBotName(taken: readonly string[], rnd: () => number): string {
  const low = (s: string) => s.toLocaleLowerCase("tr");
  const used = new Set(taken.map(low));
  for (let n = 1; ; n++) {
    const free = BOT_NAMES.map((name) => (n === 1 ? name : `${name} ${n}`)).filter((name) => !used.has(low(name)));
    if (free.length > 0) return free[Math.floor(rnd() * free.length)]!;
  }
}

// ── Sohbet ve döküm ─────────────────────────────────────────────────────

/** Kalıp cümleler; yazıya telefonda, telefonun diliyle çevrilir. */
export type BotLine =
  | { kind: "VAMPIR"; a: PlayerId }
  | { kind: "ROL"; a: PlayerId; role: RoleId }
  | { kind: "MASUM"; a: PlayerId }
  | { kind: "SUPHELI"; a: PlayerId }
  | { kind: "TAKIM"; a: PlayerId; b: PlayerId }
  | { kind: "EMIN_DEGIL" }
  /** Rolünü ve bildiklerini açıklar (ilk gün hiç, sonra yalnızca bazen). Uydurma olabilir; gece bilgisi olmayan rolde `facts` boştur. */
  | { kind: "ACIKLA"; role: RoleId; facts: BotClaim[] }
  /** Asılmak üzereyken rolünü itiraf eder; yalan olabilir. */
  | { kind: "ITIRAF"; role: RoleId }
  /** Asılmak üzereyken: "Beni asarsanız sonuçlarına katlanırsınız!" */
  | { kind: "TEHDIT" }
  | BanterLine;

/** Atışma: yalnızca eğlence, kimsenin şüphesini etkilemez. part 0 laf atar, 1 cevap verir, 2 araya girer. */
export type BanterLine = {
  kind: "LAF";
  theme: "SAVUNDUN" | "SUSTUN" | "YALANCI";
  part: 0 | 1 | 2;
  /** Laf atılan. */
  to: PlayerId;
  /** SAVUNDUN: kimi savunduğu; null = Abdülhamit. */
  about: PlayerId | null;
};

export type BotClaim =
  | { kind: "TAKIM"; a: PlayerId; evil: boolean }
  | { kind: "KORUDUM"; a: PlayerId }
  /** Bekçi: a'nın kapısına gelen. */
  | { kind: "GELEN"; a: PlayerId; b: PlayerId | null }
  | { kind: "FAL"; a: PlayerId; b: PlayerId; same: boolean }
  | { kind: "ROL"; a: PlayerId; role: RoleId };

export interface BotMessage {
  id: number;
  round: number;
  by: PlayerId;
  line: BotLine;
  /** Türkücü seçti: şarkıyla söyler. */
  song: boolean;
}

/** Botun o günkü gerçek düşüncesi. Vampir takımındaki bot için `target`, astırmak istediği kişidir. */
export interface BotThought {
  round: number;
  by: PlayerId;
  target: PlayerId | null;
  evil: boolean;
}

export interface BotRecap {
  round: number;
  by: PlayerId;
  said: BotLine[];
  thought: Omit<BotThought, "round" | "by"> | null;
}

// ── Hafıza ──────────────────────────────────────────────────────────────

/** Herkesin gördüğü bir günün kaydı. */
export interface DayLog {
  round: number;
  /** Oy sırasıyla; kapalı oylamada null. */
  votes: Record<PlayerId, PlayerId> | null;
  tally: Record<PlayerId, number>;
  hanged: PlayerId | null;
  /** Tartışma açılırken yaşayanlar. */
  alive: PlayerId[];
}

/** Yalnızca o botun kendi ekranından öğrendikleri. */
export interface BotFacts {
  notes: InfoNote[];
  /** Birlikte uyandığı polisler. */
  mates: PlayerId[];
  /** Vampir takımına gösterilen roller (Yarasa). */
  intel: Record<PlayerId, RoleId>;
  /** Kumarbaz'ın bugün asılacağına oynadığı kişi. */
  bet: { round: number; lynch: PlayerId } | null;
  /** Bugün sohbette suçladığı kişi: sözüyle oyu tutarlı olsun. */
  accused: { round: number; id: PlayerId } | null;
}

/** Küçük kişilik farkı: aynı seviyedeki botlar aynı düşünmez. */
export interface BotTraits {
  /** Geçmiş oylara verdiği önem. */
  votes: number;
  /** Sohbet, hayalet ve toplam oylara verdiği önem. */
  talk: number;
  /** Aklındaki en şüpheliye ne kadar sadık. */
  focus: number;
}

export interface BotSeat {
  level: BotLevel;
  traits: BotTraits;
  facts: BotFacts;
}

export interface BotsState {
  rng: number;
  seats: Record<PlayerId, BotSeat>;
  days: DayLog[];
  /** Çoban'ın herkese açıkladığı roller. */
  shown: Record<PlayerId, RoleId>;
  chat: BotMessage[];
  thoughts: BotThought[];
  /** Oy ve gece hamleleri: botun şu anki işi ve yapacağı an. */
  plan: Record<PlayerId, { key: string; at: number }>;
  /** Vazgeçtiği ya da yapamadığı iş; aynı iş için yeniden plan yapılmaz. */
  passed: Record<PlayerId, string>;
  /** Bugün yazılacak cümleler. */
  say: { by: PlayerId; at: number; /** Önceden belli cümle (itiraf, atışma); yoksa o an düşünür. */ line?: BotLine }[];
  /** Asılma tehlikesinde itiraf kurasının çekildiği son gün (günde bir kez). */
  risked: Record<PlayerId, number>;
  /** Cümleleri planlanan son gün. */
  sayRound: number;
  /** Tartışma bölündü (Avukat, Avcı): geciken cümleler dönünce yeniden zamanlanır. */
  held: boolean;
}

export function newBots(levels: Record<PlayerId, BotLevel>, seed: number): BotsState {
  const rng = createRng(seed);
  const around = (spread: number) => 1 + (rng.next() * 2 - 1) * spread;
  const seats = Object.fromEntries(
    Object.entries(levels).map(([id, level]): [PlayerId, BotSeat] => [
      id,
      { level, traits: { votes: around(0.35), talk: around(0.6), focus: around(0.25) }, facts: { notes: [], mates: [], intel: {}, bet: null, accused: null } },
    ]),
  );
  return { rng: rng.state, seats, days: [], shown: {}, chat: [], thoughts: [], plan: {}, passed: {}, say: [], risked: {}, sayRound: 0, held: false };
}

/** Herkese aynı görünen olayları kaydeder (herhangi bir oyuncunun ekranından). */
export function observePublic(bots: BotsState, view: PlayerView): void {
  const phase = view.game?.phase;
  if (!view.game || !phase) return;
  const { round } = view.game;
  const today = bots.days.find((d) => d.round === round);
  if (phase.kind === "DAY" && phase.stage === "OPEN") {
    const log = { votes: phase.votes, tally: phase.tally };
    if (today) Object.assign(today, log);
    else bots.days.push({ round, ...log, hanged: null, alive: view.players.filter((p) => p.alive).map((p) => p.id) });
  } else if (phase.kind === "VOTE_REVEAL" && phase.result.kind === "ELIMINATED" && today) today.hanged = phase.result.target;
  else if (phase.kind === "DEATH_CHAIN" && phase.frame?.kind === "SHEPHERD") bots.shown[phase.frame.target] = phase.frame.role;
}

/** Botun kendi ekranında beliren bilgiyi hafızasına yazar. */
export function observeOwn(seat: BotSeat, view: PlayerView): void {
  const game = view.game;
  if (!game) return;
  const { facts } = seat;
  const { note } = game.me;
  if (note) {
    const i = facts.notes.findIndex((n) => n.round === note.round && n.kind === note.kind);
    if (i >= 0) facts.notes[i] = note;
    else facts.notes.push(note);
  }
  const { phase } = game;
  if (phase.kind !== "NIGHT" && phase.kind !== "NIGHT_CHAOS") return;
  if (phase.policeMates) facts.mates = phase.policeMates.map((m) => m.id);
  for (const { target, role } of phase.myTurn?.teamIntel ?? []) facts.intel[target] = role;
}

/** Karar verirken bakılan her şey. */
export interface BotMind {
  seat: BotSeat;
  days: DayLog[];
  shown: Record<PlayerId, RoleId>;
  /** Bugün yazılanlar. */
  chat: BotMessage[];
  /** Oyun boyunca kim kimi "masum" diye savundu. */
  defended: { by: PlayerId; a: PlayerId; round: number }[];
  /** Oyun boyunca başkalarının rol açıklamaları ve kendisininkiler. */
  claims: Claim[];
  mine: Claim[];
  /** İtiraf edilen roller. */
  confessed: Record<PlayerId, RoleId>;
  heat: GhostHeat;
}

type Claim = BotMessage & { line: Extract<BotLine, { kind: "ACIKLA" }> };

export function mindOf(bots: BotsState, id: PlayerId, round: number, heat: GhostHeat): BotMind {
  const claims = bots.chat.filter((m): m is Claim => m.line.kind === "ACIKLA");
  return {
    seat: bots.seats[id]!,
    days: bots.days,
    shown: bots.shown,
    chat: bots.chat.filter((m) => m.round === round && m.by !== id),
    defended: bots.chat.flatMap((m) => (m.line.kind === "MASUM" && m.by !== id ? [{ by: m.by, a: m.line.a, round: m.round }] : [])),
    claims: claims.filter((m) => m.by !== id),
    mine: claims.filter((m) => m.by === id),
    confessed: Object.fromEntries(bots.chat.flatMap((m) => (m.line.kind === "ITIRAF" ? [[m.by, m.line.role]] : []))),
    heat,
  };
}

// ── Şüphe: kimin vampir takımından olma ihtimali ne ─────────────────────

const roleSet = (view: PlayerView): RoleCounts => view.settings.customRoles ?? defaultRoleCounts(view.players.length);
const countEvil = (set: RoleCounts) => (Object.entries(set) as [RoleId, number][]).reduce((sum, [r, n]) => sum + (isEvil(r) ? n : 0), 0);
const sigmoid = (x: number) => 1 / (1 + Math.exp(-x));
const aliveOthers = (view: PlayerView): PlayerId[] => view.players.filter((p) => p.alive && p.id !== view.me.id).map((p) => p.id);
const amEvil = (view: PlayerView) => isEvil(view.game!.me.role);
/** Vampirse takım arkadaşları (Sevgili'nin eşi değil). */
const alliesOf = (view: PlayerView): PlayerId[] => (amEvil(view) ? view.game!.me.knownAllies : []);
const CERTAIN = 9;

/** Takımı kesin bilinenler: true = vampir takımı. */
function knownTeams(view: PlayerView, mind: BotMind): Map<PlayerId, boolean> {
  const me = view.game!.me;
  const { facts } = mind.seat;
  const known = new Map<PlayerId, boolean>([[view.me.id, isEvil(me.role)]]);
  // Yaşarken açıklanan tek kategori silahını çeken Avcı'dır; o da köylüdür.
  for (const p of view.players) if (p.revealed) known.set(p.id, p.revealed === "VAMPIR");
  for (const [id, role] of Object.entries(mind.shown)) known.set(id, isEvil(role));
  for (const id of me.knownAllies) known.set(id, isEvil(me.role));
  for (const id of facts.mates) known.set(id, false);
  for (const [id, role] of Object.entries(me.shaved)) known.set(id, role === "VAMPIR_TAKIMI");
  if (isEvil(me.role)) for (const p of view.players) if (!known.has(p.id)) known.set(p.id, false);
  return known;
}

/** Gördüğü roller (Medyum, Berber, Yarasa, Çoban, eşi). */
function knownRoles(view: PlayerView, mind: BotMind): Record<PlayerId, RoleId> {
  const { me } = view.game!;
  const { facts } = mind.seat;
  const roles: Record<PlayerId, RoleId> = { ...mind.shown, ...facts.intel };
  for (const [id, role] of Object.entries(me.shaved)) if (role !== "VAMPIR_TAKIMI") roles[id] = role;
  for (const n of facts.notes) if (n.kind === "SPIRIT" || n.kind === "SCOUT") roles[n.target] = n.role;
  for (const p of view.players) if (p.revealed === "AVCI") roles[p.id] = "AVCI";
  if (me.role === "SEVGILI") for (const id of me.knownAllies) roles[id] = "SEVGILI";
  return roles;
}

/** Bir günün oylarının `x` hakkında söylediği (artı: şüpheli). `evil(id)`: o kişinin vampir olma ihtimali. */
function voteEvidence(x: PlayerId, day: DayLog, hard: boolean, evil: (id: PlayerId) => number, base: number): number {
  const votes = day.votes;
  const mine = votes?.[x];
  if (!votes || mine === undefined) return 0;
  let sum = 0;
  const { hanged } = day;
  const hangedEvil = hanged ? evil(hanged) : base;
  if (mine !== SKIP_VOTE) {
    const e = evil(mine);
    // Vampire oy veren masum görünür (zor bot gizlenen vampiri de hesaba katar); sonucu belli oylamaya son anda katılanın oyu zayıf kanıttır.
    let innocence = e > base ? (hard ? 0.7 : 1.5) * ((e - base) / (1 - base)) : 0;
    if (hard && innocence > 0) {
      const order = Object.keys(votes);
      const before = order.slice(0, order.indexOf(x)).filter((v) => votes[v] === mine).length;
      if (before * 2 >= order.length) innocence *= 0.4;
    }
    sum -= innocence;
    if (e < base) sum += (mine === hanged ? 0.45 : 0.2) * ((base - e) / base);
  }
  // Vampir asılırken başkasına ya da "kimse ölmesin"e oy verdi.
  if (hanged && mine !== hanged && hangedEvil > base) sum += 0.8 * ((hangedEvil - base) / (1 - base));
  for (const [voter, target] of Object.entries(votes)) {
    if (voter === x) continue;
    const e = evil(voter);
    if (e <= base) continue;
    const w = (e - base) / (1 - base);
    // Vampir ona oy vermiş ya da dokunmamış. Zor bot buna kanmaz: vampir arkadaşına da oy verip gizlenebilir.
    if (!hard) sum += target === x ? -1.1 * w : 0.12 * w;
    if (hard && target === mine && target !== SKIP_VOTE) sum += 0.3 * w; // vampirle aynı kişiye oy vermiş
  }
  return sum;
}

/** Rol açıklamalarının şüpheye etkisi: tutarlı ve doğrulanmış söze güvenilir, çelişen söz konuşanı ele verir. */
function claimEvidence(view: PlayerView, mind: BotMind, known: Map<PlayerId, boolean>, current: Record<PlayerId, number>, add: (id: PlayerId, n: number) => void): void {
  const { round, me, doubts } = view.game!;
  const hard = mind.seat.level === "ZOR";
  const set = roleSet(view);
  const claims = mind.claims.filter((m) => hard || m.round >= round - 1);
  for (const { by, round: said, line } of claims) {
    // Oyunda tek kişilik rolüm bu; başkası sahipleniyorsa yalan söylüyor.
    const fake = !set[line.role] || (line.role === me.role && line.role !== "KOYLU");
    const rivals = claims.some((c) => c.by !== by && c.line.role === line.role);
    let trust = fake || known.get(by) === true ? 0 : known.get(by) === false ? 1 : hard ? 1 - (current[by] ?? 0) : 0.7;
    if (rivals && known.get(by) !== false) trust *= 0.5;
    // Bilgi uyduran vampirdir; boş rol iddiası köylünün blöfü de olabilir.
    if (fake) add(by, line.facts.length > 0 ? 5 : 1);
    else if (hard && line.facts.length > 0) add(by, rivals ? 0.4 : -0.3);
    for (const f of line.facts) {
      if (f.kind === "TAKIM") {
        const truth = known.get(f.a);
        if (truth === undefined) add(f.a, trust * (f.evil ? 3.2 : -1.6));
        else if (hard && truth !== f.evil) add(by, doubts.wolf || doubts.curse ? 0.8 : 3);
        else if (hard && truth) add(by, -1.5);
      } else if (f.kind === "ROL") add(f.a, trust * (isEvil(f.role) ? 3 : -2));
      else if (f.kind === "GELEN" && f.b && mind.days.some((d) => d.round === said && !d.alive.includes(f.a))) add(f.b, trust * 1.8);
      else if (f.kind === "FAL") {
        for (const [x, y] of [[f.a, f.b], [f.b, f.a]] as const) {
          const team = known.get(y);
          if (team !== undefined) add(x, trust * (team === f.same ? 2.5 : -2.5));
          else if (!f.same) add(x, trust * 0.8);
        }
      }
    }
  }
}

/** Yaşayan herkesin vampir takımından olma ihtimali. Kolay bot ipuçlarına bakmaz. */
export function suspicion(view: PlayerView, mind: BotMind, rng: Rng): Record<PlayerId, number> {
  const game = view.game!;
  const { level, traits, facts } = mind.seat;
  const hard = level === "ZOR";
  const others = aliveOthers(view);
  const known = knownTeams(view, mind);
  const set = roleSet(view);
  const unknown = view.players.map((p) => p.id).filter((id) => !known.has(id));
  const evilLeft = Math.max(0, countEvil(set) - [...known.values()].filter(Boolean).length);
  const base = Math.min(0.95, Math.max(0.02, evilLeft / Math.max(1, unknown.length)));
  const score: Record<PlayerId, number> = Object.fromEntries(unknown.map((id) => [id, 0]));
  const add = (id: PlayerId, n: number) => {
    if (id in score) score[id]! += n;
  };

  // Ham içgüdü: aynı bilgiyle bile iki bot birebir aynı düşünmez.
  for (const id of unknown) add(id, (rng.next() + rng.next() - 1) * (hard ? 0.4 : 0.7));

  if (level !== "KOLAY") {
    // Polis sonucu. Orta bot olduğu gibi inanır; zor bot Kurt Adam ve büyü payını hesaplar.
    const wolves = (set.KURT_ADAM ?? 0) / Math.max(1, countEvil(set));
    for (const [id, result] of Object.entries(game.me.seen)) {
      if (result === "VAMPIR") add(id, hard && game.doubts.curse ? 2.8 : 5);
      else add(id, hard && (wolves > 0 || game.doubts.curse) ? Math.max(-3.5, Math.log(wolves + (game.doubts.curse ? 0.1 : 0) + 0.01)) : -4);
    }
    for (const n of facts.notes) {
      if (n.kind === "WATCH" && n.seen) {
        // Kapısında görülen kişi: ev sahibi o gece öldüyse büyük ihtimalle vampir.
        const died = mind.days.some((d) => d.round === n.round + 1 && !d.alive.includes(n.target));
        add(n.seen, died ? 2.2 : 0.2);
      }
      if (n.kind === "FORTUNE") {
        const [a, b] = n.targets;
        const sameSide = (x: PlayerId, y: PlayerId) => {
          const team = known.get(y);
          if (team !== undefined) add(x, team === n.same ? 5 : -5);
          else add(x, n.same ? -0.5 : 1.6);
        };
        sameSide(a, b);
        sameSide(b, a);
      }
    }
    for (const id of unknown) add(id, -1 * traits.talk * (mind.heat[id] ?? 0)); // yeşil hayalet: masum
  }

  const days = level === "KOLAY" ? [] : level === "ORTA" ? mind.days.filter((d) => d.round >= game.round - 1) : mind.days;
  let current = normalize(score, evilLeft);
  // Zor bot kimliği açıklanmamış kişilerin oylarını da şüphe oranında tartar ve bir kez daha düşünür.
  for (let pass = 0; pass < (hard ? 3 : 2) && level !== "KOLAY"; pass++) {
    const prev = current;
    const evilOf = (id: PlayerId): number => {
      const team = known.get(id);
      if (team !== undefined) return team ? 1 : 0;
      return pass > 0 ? (prev[id] ?? base) : base;
    };
    const next = { ...score };
    for (const id of unknown) for (const day of days) next[id]! += traits.votes * voteEvidence(id, day, hard, evilOf, base);
    // Arkadaşını savunan vampir: biri vampirse öteki de şüphelidir. Beceriksiz bot bunu daha açık yapar.
    for (const { by, a, round } of mind.defended) {
      if (!hard && round < game.round - 1) continue;
      const level = view.players.find((x) => x.id === by)?.bot;
      const k = (hard ? 1 : 0.4) * (level === "KOLAY" ? 2.2 : level === "ORTA" ? 1.5 : 0.8);
      const tie = (id: PlayerId) => (k * Math.max(0, evilOf(id) - base)) / (1 - base);
      if (by in next) next[by]! += tie(a);
      if (a in next) next[a]! += tie(by);
    }
    current = normalize(next, evilLeft);
  }

  if (level !== "KOLAY") {
    const logit = Object.fromEntries(unknown.map((id) => [id, Math.log(current[id]! / (1 - current[id]!))]));
    // Botların bugün yazdıkları: zor bot, şüphelendiği kişinin sözüne kulak asmaz.
    for (const m of mind.chat) {
      const trust = known.get(m.by) === false ? 1.5 : hard ? Math.max(0, 1 - (current[m.by] ?? base) / Math.max(base, 0.1) / 1.5) : 1;
      const say = m.line.kind === "VAMPIR" ? 0.3 : m.line.kind === "SUPHELI" ? 0.15 : m.line.kind === "MASUM" ? -0.2 : 0;
      if (m.line.kind !== "EMIN_DEGIL" && m.line.kind !== "ACIKLA" && m.line.kind !== "ITIRAF" && m.line.kind !== "LAF" && m.line.kind !== "TEHDIT" && m.line.a in logit) logit[m.line.a]! += say * trust * traits.talk;
    }
    for (const [id, role] of Object.entries(mind.confessed)) if (id in logit) logit[id]! += isEvil(role) ? 5 : role === game.me.role && role !== "KOYLU" ? 1.5 : -0.3; // vampirim diyene inanır; diğer itiraflar yalan olabilir
    claimEvidence(view, mind, known, current, (id, n) => {
      if (id in logit) logit[id]! += n;
    });
    // Kapalı oylamada elde yalnızca bugünün toplamları var.
    const today = days.find((d) => d.round === game.round);
    if (today && !today.votes) {
      const total = Object.values(today.tally).reduce((a, b) => a + b, 0);
      for (const id of unknown) logit[id]! += (0.8 * traits.talk * (today.tally[id] ?? 0)) / Math.max(3, total);
    }
    current = normalize(logit, evilLeft);
  }

  return Object.fromEntries(others.map((id) => [id, known.has(id) ? (known.get(id) ? 1 : 0) : current[id]!]));
}

/** Puanları, toplamı kalan vampir sayısını verecek biçimde ihtimale çevirir. */
function normalize(score: Record<PlayerId, number>, evilLeft: number): Record<PlayerId, number> {
  const entries = Object.entries(score);
  const target = Math.min(evilLeft, entries.length - 0.02);
  if (entries.length === 0) return {};
  let lo = -40;
  let hi = 40;
  for (let i = 0; i < 40; i++) {
    const mid = (lo + hi) / 2;
    if (entries.reduce((sum, [, s]) => sum + sigmoid(s + mid), 0) > target) hi = mid;
    else lo = mid;
  }
  return Object.fromEntries(entries.map(([id, s]) => [id, Math.min(0.9999, Math.max(0.0001, sigmoid(s + lo)))]));
}

/** Vampirler için kimin tehlikeli, Duktur için kimin değerli olduğu: herkesin görebildiği oylardan ve bilinen rollerden. */
function importance(view: PlayerView, mind: BotMind): Record<PlayerId, number> {
  const roles = knownRoles(view, mind);
  const known = knownTeams(view, mind);
  const worth: Partial<Record<RoleId, number>> = { POLIS: 6, BERBER: 5, DUKTUR: 4, FALCI: 4, AVCI: 4, YEDEK_POLIS: 3, BEKCI: 3, FEDAI: 3, MUHTAR: 3, COBAN: 2, KUCUK_ENISTE: 0.4 };
  const recent = mind.seat.level === "ZOR" ? mind.days : mind.days.slice(-2);
  return Object.fromEntries(
    aliveOthers(view).map((id) => {
      let n = 1;
      const role = roles[id];
      if (role) n += worth[role] ?? 0.5;
      const said = mind.confessed[id];
      if (said) n += (worth[said] ?? 0.5) * 0.8;
      for (const c of mind.claims) if (c.by === id) n += (worth[c.line.role] ?? 0.5) * 0.8; // rolünü açıklayan hedef olur
      for (const d of recent) {
        const target = d.votes?.[id];
        if (target && target !== SKIP_VOTE && known.get(target)) n += 1.5; // vampiri yakalayan işini biliyor
      }
      return [id, n];
    }),
  );
}

// ── Seçim ───────────────────────────────────────────────────────────────

/** Ağırlıklı kura; hiç ağırlık yoksa hepsi eşit. */
function draw<T>(items: readonly T[], weight: (x: T) => number, rng: Rng): T {
  const w = items.map((x) => Math.max(0, weight(x)));
  const total = w.reduce((a, b) => a + b, 0);
  if (!(total > 0)) return rng.pick(items);
  let at = rng.next() * total;
  for (let i = 0; i < items.length; i++) if ((at -= w[i]!) < 0) return items[i]!;
  return items[items.length - 1]!;
}

/** Kuranın keskinliği: seviye yükseldikçe en yüksek ihtimal öne çıkar. */
const focusOf = (seat: BotSeat): number => ({ KOLAY: 0, ORTA: 3.2, ZOR: 6 })[seat.level] * seat.traits.focus;

export interface VoteChoice {
  target: PlayerId;
  /** Gerçekte en çok şüphelendiği (vampirse astırmak istediği) kişi. */
  thought: PlayerId | null;
}

/** Bugünkü oyu. */
export function chooseVote(view: PlayerView, mind: BotMind, rng: Rng): VoteChoice {
  const choice = pickVote(view, mind, rng);
  return view.game!.round === 1 && rng.next() < FIRST_DAY_SKIP ? { ...choice, target: SKIP_VOTE } : choice;
}

function pickVote(view: PlayerView, mind: BotMind, rng: Rng): VoteChoice {
  const game = view.game!;
  const phase = game.phase;
  const { seat } = mind;
  const day = phase.kind === "DAY" ? phase : null;
  const partners = (day?.cuffs ?? []).filter((c) => c.includes(view.me.id)).flat();
  const options = aliveOthers(view).filter((id) => id !== day?.defended && !partners.includes(id));
  if (options.length === 0) return { target: SKIP_VOTE, thought: null };
  const accused = seat.facts.accused?.round === game.round ? seat.facts.accused.id : null;
  const loyal = (id: PlayerId) => (id === accused ? 2 : 1);

  if (seat.level === "KOLAY") {
    // Kendi öğrendiğini bile çoğu zaman unutur; vampirken arkadaşına da oy verebilir.
    const caught = options.filter((id) => game.me.seen[id] === "VAMPIR" || game.me.shaved[id] === "VAMPIR_TAKIMI");
    // Beceriksiz vampir arada arkadaşına oy verir.
    const mates = options.filter((id) => alliesOf(view).includes(id));
    if (mates.length > 0 && rng.next() < 0.2) return { target: rng.pick(mates), thought: null };
    const target = caught.length > 0 && rng.next() < 0.2 ? rng.pick(caught) : rng.next() < 0.08 ? SKIP_VOTE : rng.pick(options);
    return { target, thought: target === SKIP_VOTE ? null : target };
  }

  const tally = day?.tally ?? {};
  if (amEvil(view)) {
    const allies = alliesOf(view);
    const victims = options.filter((id) => !allies.includes(id));
    const worth = importance(view, mind);
    if (victims.length === 0) return { target: SKIP_VOTE, thought: null };
    const target = draw(victims, (id) => (1 + (tally[id] ?? 0) * (seat.level === "ZOR" ? 2 : 0.8)) ** (seat.level === "ZOR" ? 3 : 1) * Math.sqrt(worth[id]!) * loyal(id), rng);
    // Arkadaşına hiç oy vermeyen vampir oylarından belli olur: zor vampir sık sık, orta nadiren kendini böyle gizler.
    // Zor vampir, oylara bakmayan kolay botlardan gizlenmek için arkadaşını harcamaz.
    const watchers = victims.filter((id) => view.players.find((p) => p.id === id)!.bot !== "KOLAY").length / victims.length;
    const friends = options.filter((id) => allies.includes(id));
    if (friends.length > 0 && rng.next() < (seat.level === "ZOR" ? 0.5 * watchers : 0.1)) return { target: draw(friends, (id) => 1 + (tally[id] ?? 0), rng), thought: target };
    // Zor vampir, kurtaramayacağı arkadaşına da oy verir.
    const doomed = seat.level === "ZOR" ? options.find((id) => allies.includes(id) && (tally[id] ?? 0) * 2 > (day?.eligibleCount ?? Infinity)) : undefined;
    return { target: doomed && rng.next() < 0.6 ? doomed : target, thought: target };
  }

  const p = suspicion(view, mind, rng);
  const thought = [...options].sort((a, b) => p[b]! - p[a]!)[0]!;
  const bet = seat.facts.bet;
  if (game.me.role === "KUMARBAZ" && bet?.round === game.round && options.includes(bet.lynch) && rng.next() < 0.75) return { target: bet.lynch, thought };
  const mean = options.reduce((sum, id) => sum + p[id]!, 0) / options.length;
  // Kanıt yoksa bazen "kimse ölmesin".
  if (p[thought]! < mean * 1.35 && rng.next() < (seat.level === "ZOR" ? 0.15 : 0.1)) return { target: SKIP_VOTE, thought };
  // Aynı kişiden şüphelenen köylüler oylarını bölmemeye çalışır; zor bot buna daha çok dikkat eder.
  const spare = game.me.cult?.members ?? []; // Tarikatçı üyelerini harcamak istemez
  return { target: draw(options, (id) => p[id]! ** focusOf(seat) * (1 + (tally[id] ?? 0) * (seat.level === "ZOR" ? 1 : 0.2)) * loyal(id) * (spare.includes(id) ? 0.3 : 1), rng), thought };
}

const LETTERS = [
  "Dün gece rüyamda dişlerini gördüm. Dikkatli ol.",
  "Sana güveniyorum, köyü sen kurtaracaksın.",
  "Bu köyde herkes göründüğü gibi değil.",
  "Oyunu verirken iki kere düşün.",
  "Gözüm üzerinde, haberin olsun.",
  "Çok sessizsin. Bir bildiğin mi var?",
];

/** Gece turunda seçilecek kişi. */
function nightTarget(turn: NightTurnKind | null, options: PlayerId[], view: PlayerView, mind: BotMind, rng: Rng): PlayerId {
  const { phase } = view.game!;
  const mine = phase.kind === "NIGHT" || phase.kind === "NIGHT_CHAOS" ? phase.myTurn : null;
  const { level, facts } = mind.seat;
  const isScouting = turn === "VAMPIR" && mine?.firstPick;
  if (turn === "VAMPIR" && !isScouting) {
    const picks = Object.entries(mine?.allyPicks ?? {}).filter(([, t]) => options.includes(t));
    const human = picks.find(([by]) => view.players.find((p) => p.id === by)?.bot === null);
    if (human) return human[1];
    if (picks.length > 0 && level !== "KOLAY") return picks[0]![1];
  }
  if (turn === null || level === "KOLAY" || (level === "ORTA" && rng.next() < 0.25)) return rng.pick(options);

  const sharp = level === "ZOR" ? 3 : 1.3;
  const worth = importance(view, mind);
  const by = (f: (id: PlayerId) => number) => draw(options, (id) => f(id) ** sharp, rng);
  if (turn === "VAMPIR") {
    const roles = knownRoles(view, mind);
    return isScouting ? by((id) => (roles[id] ? 0.05 : worth[id]!)) : by((id) => worth[id]!);
  }
  if (turn === "MEDYUM") {
    const asked = facts.notes.flatMap((n) => (n.kind === "SPIRIT" ? [n.target] : []));
    return by((id) => (asked.includes(id) ? 0.05 : 1));
  }
  const p = suspicion(view, mind, rng);
  const bad = (id: PlayerId) => p[id] ?? 0; // kendisi seçilebiliyorsa masumdur
  const good = (id: PlayerId) => 1 - bad(id);
  switch (turn) {
    case "DUKTUR":
    case "FEDAI":
    case "BEKCI":
      return by((id) => good(id) * (worth[id] ?? 1)); // vampirlerin isteyeceği kişi
    case "POLIS":
      return by((id) => (view.game!.me.seen[id] || bad(id) > 0.98 || bad(id) < 0.01 ? 0.02 : bad(id)));
    case "FALCI":
      // Önce emin olduğu biri, sonra şüphelisi: sonuç doğrudan okunur.
      return mine?.firstPick ? by(bad) : by((id) => Math.max(good(id), bad(id)));
    case "BERBER":
    case "BUYUCU":
      return by((id) => good(id) ** 2); // vampiri tıraş eden ölür; vampiri büyüleyen Polis'i yanıltır
    case "SARHOS":
    case "KAYNANA":
    case "DEDIKODUCU":
    case "KAHVECI":
      return by(bad);
    case "KELEPCECI":
      return mine?.firstPick ? by(good) : by(bad); // şüpheliyi güvendiğine bağlar
    default:
      return rng.pick(options);
  }
}

/** Botun şu an yapacağı hamle; yapacak bir şey yoksa ya da vazgeçerse null. Oy veriyorsa `thought` gerçek düşüncesidir. */
export function decide(view: PlayerView, mind: BotMind, rng: Rng): { action: GameAction; thought?: PlayerId | null } | null {
  if (view.game!.phase.kind === "DAY" && !view.game!.phase.bet && !wantsToFire(view, mind, rng)) {
    const { target, thought } = chooseVote(view, mind, rng);
    return { action: { type: "DAY_VOTE", target }, thought };
  }
  const action = act(view, mind, rng);
  return action && { action };
}

/** Avcı: yeterince eminse silahını çeker (kolay Avcı bazen durup dururken). */
function wantsToFire(view: PlayerView, mind: BotMind, rng: Rng): boolean {
  const { phase } = view.game!;
  if (phase.kind !== "DAY" || !phase.canFire || view.game!.round === 1) return false; // ilk gün ipucu yok, kimse ölmesin
  if (mind.seat.level === "KOLAY") return rng.next() < 0.12;
  return Math.max(0, ...Object.values(suspicion(view, mind, rng))) > (mind.seat.level === "ZOR" ? 0.8 : 0.6);
}

function act(view: PlayerView, mind: BotMind, rng: Rng): GameAction | null {
  const game = view.game!;
  const { phase, me } = game;
  const { seat } = mind;
  const easy = seat.level === "KOLAY";
  /** Vurulacak / götürülecek / açıklanacak kişi. */
  const mark = (options: PlayerId[]): PlayerId => {
    if (easy) return rng.pick(options);
    if (amEvil(view)) return draw(options, (id) => (alliesOf(view).includes(id) ? 0 : 1), rng);
    const p = suspicion(view, mind, rng);
    return draw(options, (id) => p[id]! ** (focusOf(seat) * 1.5), rng);
  };
  switch (phase.kind) {
    case "SETUP":
      return { type: "ACK_ROLE" };
    case "DAY": {
      if (phase.bet) {
        const { options, lynch } = phase.bet;
        if (easy || me.role !== "KUMARBAZ") return { type: "BET", target: rng.pick(options) };
        const worth = importance(view, mind);
        return { type: "BET", target: lynch ? draw(options, (id) => worth[id]!, rng) : mark(options) };
      }
      return { type: "HUNTER_FIRE" };
    }
    case "HUNTER_AIM":
      return { type: "HUNTER_TARGET", target: mark(aliveOthers(view)) };
    case "VOTE_REVEAL": {
      if (phase.result.kind !== "ELIMINATED") return null;
      const { target } = phase.result;
      if (easy) return rng.next() < 0.5 ? { type: "DEFEND", target } : null;
      const p = suspicion(view, mind, rng);
      const mean = Object.values(p).reduce((a, b) => a + b, 0) / Math.max(1, Object.keys(p).length);
      return p[target]! < mean * 0.8 || p[target]! < 0.01 ? { type: "DEFEND", target } : null;
    }
    case "DEATH_CHAIN": {
      if (phase.revenge?.amEniste) return { type: "REVENGE_PICK", target: mark(phase.revenge.options) };
      const others = phase.shepherd?.options.filter((id) => id !== view.me.id) ?? [];
      return phase.shepherd?.amCoban && others.length > 0 ? { type: "SHEPHERD_PICK", target: mark(others) } : null;
    }
    case "NIGHT":
    case "NIGHT_CHAOS": {
      const turn = phase.kind === "NIGHT" ? phase.turn : (phase.myTurn?.turn ?? null);
      if (!phase.myTurn || phase.myTurn.options.length === 0) return null;
      if (turn === "POSTACI" && phase.myTurn.firstPick) return { type: "LETTER", text: rng.pick(LETTERS) };
      return { type: "NIGHT_PICK", target: nightTarget(turn, phase.myTurn.options, view, mind, rng) };
    }
    default:
      return null;
  }
}

// ── Sohbet ──────────────────────────────────────────────────────────────

/** Günün atışması: konuşabilen botlardan üçü (iki bot varsa ikisi) sırayla konuşur; tek bot varsa olmaz. */
export function banter(speakers: readonly PlayerId[], alive: readonly PlayerId[], rng: Rng): { by: PlayerId; line: BanterLine }[] {
  if (speakers.length < 2) return [];
  const [first, to, third] = rng.shuffle(speakers) as [PlayerId, PlayerId, PlayerId | undefined];
  const theme = rng.pick(["SAVUNDUN", "SAVUNDUN", "SUSTUN", "YALANCI"] as const);
  const others = alive.filter((id) => id !== first && id !== to);
  const about = theme === "SAVUNDUN" && others.length > 0 && rng.next() < 0.5 ? rng.pick(others) : null;
  return [first, to, ...(third ? [third] : [])].map((by, i) => ({ by, line: { kind: "LAF", theme, part: i as 0 | 1 | 2, to, about } }));
}

/** Asılmak üzere olan botun rolünü itiraf etme ihtimali. */
export const CONFESS_CHANCE = 0.1;
/** İlk gündüz ipucu yoktur: her bot bu ihtimalle "kimse ölmesin" der. */
export const FIRST_DAY_SKIP = 0.95;
/** İtirafın doğru olma ihtimali. */
export const CONFESS_TRUTH = 0.6;
/** İtiraf etmeyenin köyü tehdit etme ihtimali. */
export const THREAT_CHANCE = 0.4;

/** En çok oyu alan o ve çoğunluğa en fazla 2 oy kaldı. */
export function nearlyHanged(view: PlayerView): boolean {
  const phase = view.game!.phase;
  if (phase.kind !== "DAY" || phase.stage !== "OPEN") return false;
  const mine = phase.tally[view.me.id] ?? 0;
  const majority = Math.floor(phase.eligibleCount / 2) + 1;
  return mine >= 2 && mine >= majority - 2 && mine >= Math.max(...Object.values(phase.tally));
}

/** Botun rolünden öğrendikleri: yalnızca kendi ekranında gördükleri. */
function findings(view: PlayerView, seat: BotSeat): BotClaim[] {
  const { me } = view.game!;
  const last = <K extends InfoNote["kind"]>(kind: K) => seat.facts.notes.filter((n): n is Extract<InfoNote, { kind: K }> => n.kind === kind).at(-1);
  switch (me.role) {
    case "POLIS":
    case "YEDEK_POLIS":
      return Object.entries(me.seen).map(([a, r]) => ({ kind: "TAKIM", a, evil: r === "VAMPIR" }));
    case "BERBER":
      return Object.entries(me.shaved).map(([a, r]) => (r === "VAMPIR_TAKIMI" ? { kind: "TAKIM", a, evil: true } : { kind: "ROL", a, role: r }));
    case "DUKTUR": {
      const n = last("SAVE");
      return n ? [{ kind: "KORUDUM", a: n.target }] : [];
    }
    case "BEKCI": {
      const n = last("WATCH");
      return n ? [{ kind: "GELEN", a: n.target, b: n.seen }] : [];
    }
    case "FALCI":
      return seat.facts.notes.flatMap((n) => (n.kind === "FORTUNE" ? [{ kind: "FAL" as const, a: n.targets[0], b: n.targets[1], same: n.same }] : []));
    case "MEDYUM":
      return seat.facts.notes.flatMap((n) => (n.kind === "SPIRIT" ? [{ kind: "ROL" as const, a: n.target, role: n.role }] : []));
    default:
      return [];
  }
}

/** Sahiplenebileceği yalan rol: oyunda olan ve kendisinin olmayan bir köylü rolü (Sevgili'nin eşi yalanı bozar). */
function falseRole(view: PlayerView, rng: Rng): RoleId | null {
  const own = view.game!.me.role;
  const roles = (Object.entries(roleSet(view)) as [RoleId, number][]).filter(([r, n]) => n > 0 && r !== own && r !== "SEVGILI" && ROLES[r].team === "KOYLU").map(([r]) => r);
  const special = roles.filter((r) => r !== "KOYLU");
  return special.length > 0 ? rng.pick(special) : (roles[0] ?? null);
}

/** Vampirin uydurduğu gece bilgisi: masumu suçlar ya da arkadaşını aklar. */
function falseFindings(role: RoleId, view: PlayerView, mind: BotMind, rng: Rng): BotClaim[] {
  const others = aliveOthers(view);
  const allies = alliesOf(view).filter((id) => others.includes(id));
  const victims = others.filter((id) => !allies.includes(id));
  if (victims.length === 0) return [];
  const a = rng.pick(victims);
  const goodRoles = (Object.keys(roleSet(view)) as RoleId[]).filter((r) => ROLES[r].team === "KOYLU" && r !== role && (roleSet(view)[r] ?? 0) > 0);
  switch (role) {
    case "POLIS":
    case "YEDEK_POLIS":
      return [allies.length > 0 && rng.next() < 0.3 ? { kind: "TAKIM", a: rng.pick(allies), evil: false } : { kind: "TAKIM", a, evil: true }];
    case "DUKTUR":
      return [{ kind: "KORUDUM", a }];
    case "BEKCI": {
      // Dün gece ölen varsa kapısında bir masumu "görür".
      const { round } = view.game!;
      const before = mind.days.find((d) => d.round === round - 1);
      const died = view.players.find((p) => !p.alive && before?.alive.includes(p.id) && before.hanged !== p.id)?.id;
      const home = died ?? others.find((id) => id !== a);
      return home ? [{ kind: "GELEN", a: home, b: a }] : [];
    }
    case "FALCI": {
      const b = others.find((id) => id !== a);
      return b ? [{ kind: "FAL", a, b, same: false }] : [];
    }
    case "MEDYUM": {
      const dead = view.players.filter((p) => p.revealed === "KOYLU" && !p.alive);
      return dead.length > 0 && goodRoles.length > 0 ? [{ kind: "ROL", a: rng.pick(dead).id, role: rng.pick(goodRoles) }] : [];
    }
    case "BERBER": // vampir tıraş ettiğini söyleyemez: o gece ölmüş olurdu
      return goodRoles.length > 0 ? [{ kind: "ROL", a: allies.length > 0 ? rng.pick(allies) : a, role: rng.pick(goodRoles) }] : [];
    default:
      return [];
  }
}

/** Asılmak üzere olanın itirafı: %60 doğru, %40 yalan. */
export function confess(view: PlayerView, mind: BotMind, rng: Rng): BotLine {
  const own = view.game!.me.role;
  const lie = rng.next() >= CONFESS_TRUTH ? (mind.mine.find((c) => c.line.role !== own)?.line.role ?? falseRole(view, rng)) : null;
  return { kind: "ITIRAF", role: lie ?? own };
}

/** İlk gün kimse rolünü açıklamaz; sonra bilgisi olan bazen açıklar, çoğu zaman susar. */
function maybeClaim(view: PlayerView, mind: BotMind, rng: Rng): BotLine | null {
  const { round, me } = view.game!;
  const { level } = mind.seat;
  if (round < 2 || mind.mine.some((c) => c.round === round)) return null;
  if (amEvil(view)) {
    if (mind.mine.length >= 2 || rng.next() > { KOLAY: 0.06, ORTA: 0.1, ZOR: 0.15 }[level]) return null;
    const role = mind.mine[0]?.line.role ?? falseRole(view, rng); // yalanını değiştirmez
    return role && { kind: "ACIKLA", role, facts: falseFindings(role, view, mind, rng) };
  }
  const facts = findings(view, mind.seat);
  const told = mind.mine.flatMap((c) => c.line.facts.map((f) => JSON.stringify(f)));
  const news = facts.filter((f) => !told.includes(JSON.stringify(f)));
  if (news.length === 0) {
    // Söyleyecek bilgisi olmayan köylü de arada blöf yapar: başka bir rolü sahiplenir ama kimseyi suçlamaz.
    const bluff = facts.length === 0 && mind.mine.length === 0 && rng.next() < 0.05 ? falseRole(view, rng) : null;
    return bluff && { kind: "ACIKLA", role: bluff, facts: [] };
  }
  const alive = aliveOthers(view);
  const caught = news.some((f) => f.kind === "TAKIM" && f.evil && alive.includes(f.a));
  const chance = level === "KOLAY" ? 0.12 : caught ? 0.45 : 0.15;
  return rng.next() < chance ? { kind: "ACIKLA", role: me.role, facts } : null;
}

/** Bugün söyleyeceği cümle. Vampir takımı yalan söyler. */
export function speak(view: PlayerView, mind: BotMind, rng: Rng): BotLine {
  const { level } = mind.seat;
  const others = aliveOthers(view);
  const roles = (Object.entries(roleSet(view)) as [RoleId, number][]).filter(([, n]) => n > 0).map(([r]) => r);
  const goodRoles = roles.filter((r) => ROLES[r].team !== "VAMPIR");
  const evil = amEvil(view);
  const allies = alliesOf(view).filter((id) => others.includes(id));
  const claim = maybeClaim(view, mind, rng);
  if (claim) return claim;
  if (others.length < 2) return { kind: "EMIN_DEGIL" };

  if (level === "KOLAY") {
    // Beceriksiz vampir arkadaşını açıkça savunur, bazen de ele verir.
    if (evil && allies.length > 0 && rng.next() < 0.65) return rng.next() < 0.85 ? { kind: "MASUM", a: rng.pick(allies) } : { kind: "SUPHELI", a: rng.pick(allies) };
    const [a, b] = rng.shuffle(others) as [PlayerId, PlayerId];
    return rng.pick<BotLine>([{ kind: "VAMPIR", a }, { kind: "ROL", a, role: rng.pick(roles) }, { kind: "MASUM", a }, { kind: "SUPHELI", a }, { kind: "TAKIM", a, b }, { kind: "EMIN_DEGIL" }]);
  }

  if (evil) {
    const victims = others.filter((id) => !allies.includes(id));
    if (victims.length === 0) return { kind: "EMIN_DEGIL" };
    const { thought } = chooseVote(view, mind, rng);
    const a = thought ?? rng.pick(victims);
    const x = rng.next();
    // Zor vampir arkadaşını nadiren aklar: bağları belli olmasın.
    if (allies.length > 0 && x < (level === "ZOR" ? 0.04 : 0.12)) return { kind: "MASUM", a: rng.pick(allies) };
    if (view.game!.round === 1 && x > 0.8) return { kind: "EMIN_DEGIL" };
    if (x < 0.5) return { kind: "SUPHELI", a };
    if (x < 0.75) return { kind: "VAMPIR", a };
    const other = victims.find((id) => id !== a);
    return other && x < 0.88 ? { kind: "TAKIM", a, b: other } : { kind: "ROL", a, role: rng.pick(goodRoles) };
  }

  const p = suspicion(view, mind, rng);
  const mean = others.reduce((sum, id) => sum + p[id]!, 0) / others.length;
  const ranked = [...others].sort((a, b) => p[b]! - p[a]!);
  const a = draw(others, (id) => p[id]! ** (focusOf(mind.seat) + 1), rng);
  const least = ranked[ranked.length - 1]!;
  const known = knownRoles(view, mind);
  const lines: [BotLine, number][] = [
    [{ kind: "VAMPIR", a }, p[a]! > 0.6 ? 6 : p[a]! > mean * 1.5 ? 2 : 0.3],
    [{ kind: "SUPHELI", a }, 2],
    [{ kind: "MASUM", a: least }, p[least]! < mean * 0.4 ? 1.5 : 0.3],
    [{ kind: "TAKIM", a: ranked[0]!, b: ranked[1]! }, p[ranked[1]!]! > mean * 1.4 ? 1.2 : 0.1],
    [{ kind: "EMIN_DEGIL" }, p[ranked[0]!]! < mean * 1.5 ? 1.5 : 0.1],
  ];
  // Rol tahmini: güvendiği birine oyundaki bir köylü rolü yakıştırır. Orta bot bildiği rolü ağzından kaçırabilir;
  // zor bot vampirlere hedef göstermemek için yalnızca bildiği vampiri söyler.
  const seenRole = others.find((id) => known[id] && known[id] !== "SEVGILI" && (level === "ORTA" || isEvil(known[id])));
  const guess = seenRole ?? draw(others, (id) => (1 - p[id]!) ** 2, rng);
  lines.push([{ kind: "ROL", a: guess, role: seenRole ? known[seenRole]! : rng.pick(goodRoles) }, 1]);
  return draw(lines, ([, w]) => w, rng)[0];
}
