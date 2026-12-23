// Oyun motorunun veri modelleri. Kurallar: docs/01-kurallar-state-machine.md

export type PlayerId = string;

/** Epoch milisaniye. Motor saati yalnızca olaylardan (`now`) öğrenir. */
export type Millis = number;

// ── Roller ────────────────────────────────────────────────────────────────

export type RoleId =
  | "VAMPIR"
  | "KURT_ADAM"
  | "YARASA"
  | "KOYLU"
  | "MUHTAR"
  | "DUKTUR"
  | "FEDAI"
  | "POLIS"
  | "YEDEK_POLIS"
  | "KUCUK_ENISTE"
  | "BEKCI"
  | "SARHOS"
  | "FALCI"
  | "MEDYUM"
  | "DEDIKODUCU"
  | "KAYNANA"
  | "TURKUCU"
  | "KELEPCECI"
  | "AVCI"
  | "SEVGILI"
  | "KUMARBAZ";

/** TEK: tek başına oynar (Kumarbaz); vampir / köylü sayımında vampir olmayanlardandır. */
export type Team = "VAMPIR" | "KOYLU" | "TEK";

/** Herkese açıklanan kategori (karar S1). AVCI yalnızca silahını çekip kendini belli eden Avcı içindir. */
export type RevealCategory = "VAMPIR" | "KOYLU" | "SEVGILI" | "KUCUK_ENISTE" | "AVCI";

/** Polis'in gördüğü sonuç. */
/** Rolün son bilgisi (basılı tutunca rolün altında görünür); kişiye özeldir. */
export type InfoNote =
  | { kind: "KILL"; round: number; target: PlayerId }
  | { kind: "SAVE"; round: number; target: PlayerId }
  | { kind: "SEER"; round: number; target: PlayerId; result: "VAMPIR" | "KOYLU" }
  | { kind: "WATCH"; round: number; target: PlayerId; seen: PlayerId | null }
  | { kind: "SACRIFICE"; round: number; target: PlayerId }
  | { kind: "FORTUNE"; round: number; targets: [PlayerId, PlayerId]; same: boolean }
  | { kind: "SPIRIT"; round: number; target: PlayerId; role: RoleId }
  | { kind: "SCOUT"; round: number; target: PlayerId; role: RoleId };

export type SeerResult = "VAMPIR" | "KOYLU";

/** Gece sırası (docs/01 §3.6). Bekçi sonuçları diğer ziyaretlere bağlı olduğu için en sonda. */
export type NightTurnKind = "VAMPIR" | "DUKTUR" | "FEDAI" | "POLIS" | "FALCI" | "MEDYUM" | "SARHOS" | "DEDIKODUCU" | "KAYNANA" | "TURKUCU" | "KELEPCECI" | "BEKCI";

export type RoleCounts = Partial<Record<RoleId, number>>;

// ── Ayarlar ───────────────────────────────────────────────────────────────

export type VotingMode = "OPEN" | "CLOSED";

/** Oda kurucusunun lobide değiştirebildiği ayarlar. */
export interface RoomSettings {
  dayDurationMs: Millis; //          vars. 240 000
  nightTurnMaxMs: Millis; //         vars. 20 000
  nightTurnMinMs: Millis; //         vars. 20 000 (erken seçimde tur burada biter)
  votingMode: VotingMode;
  /** Kaos modu: geceleri tüm roller sırayla değil aynı anda oynar (eski odalarda yok = kapalı). */
  chaos?: boolean;
  /** null → oyuncu sayısına göre varsayılan tablo (distribution.ts). */
  customRoles: RoleCounts | null;
}

/** Oyun başında ayarlardan + sabitlerden + ses manifestinden donan yapılandırma. */
export interface GameConfig extends Omit<RoomSettings, "customRoles" | "chaos"> {
  chaos: boolean;
  /** Kaos gecesinde seçim penceresi (herkes aynı anda). */
  chaosNightMs: Millis;
  lastCallMs: Millis; //             10 000 — süre dolarken "SON 10 SANİYE" uyarısı
  revengeMs: Millis; //              20 000 — Küçük Enişte seçimi (herkeste geri sayım)
  hunterAimMs: Millis; //            20 000
  /** "X AVCIYDI" ekranı; ardından nişan alır. */
  hunterRevealMs: Millis;
  /** Sabah kumar ekranının üst sınırı (herkes tahmin edince erken biter). */
  betMs: Millis;
  setupLookMs: Millis; //            20 000 — tanışma gecesi bakış adımları
  deadTurnMinMs: Millis;
  deadTurnMaxMs: Millis;
  drunkDayMs: Millis;
  /** Seçim / oylama tamamlanınca kalan sayım (3 sn). */
  roleLastCallMs: Millis;
  voteRevealMs: Millis;
  dayIntroMs: Millis; //             3 000 — DAY_INTRO sesi + "GÜNDÜZ BAŞLADI"
  lynchSuspenseMs: Millis; //       6 000 — ölmeden önce gerilim şarkısı
  roleLookMaxMs: Millis; //         30 000 — "Rolüne bak" üst sınırı
  dawnMessageMs: Millis; //          5 000 — sabah mesajı
  /** Anons süreleri; gece turu sayacı anons bittikten sonra başlar (S11). */
  clipDurationsMs: Record<string, Millis>;
}

// ── Oyuncu ───────────────────────────────────────────────────────────────

export type DeathCause =
  | "VAMPIR" //        gece saldırısı
  | "LINC" //          gündüz oylaması
  | "AVCI_ATISI" //    Avcı'nın vurduğu
  | "AVCI_BEDELI" //   vampir olmayanı vuran Avcı'nın kendisi
  | "UZUNTU" //        Sevgili zinciri
  | "INTIKAM" //       Küçük Enişte
  | "AYRILDI"; //      host oyundan çıkardı (S9)

export interface Death {
  cause: DeathCause;
  round: number;
  /** Oyun boyunca artan ölüm sırası; deterministik sıralama için. */
  seq: number;
}

export interface GamePlayer {
  id: PlayerId;
  role: RoleId;
  alive: boolean;
  death: Death | null;
  /** Sevgili ise partnerinin kimliği. */
  loverId: PlayerId | null;
}

// ── Gündüz ───────────────────────────────────────────────────────────────

/** Oylamada oyuncu yerine seçilebilen "Kimse ölmesin" oyu. */
export const SKIP_VOTE = "__SKIP__";

export interface DayState {
  round: number;
  /** oyVeren → hedef. Tek dokunuş kesindir; oy yalnızca Avcı atışıyla iade edilir. */
  votes: Record<PlayerId, PlayerId>;
  /** Bu gündüz oy kullanamayan (sarhoş) oyuncular. */
  drunks: PlayerId[];
  /** Haklarında dedikodu çıkanlar: her kayıt sayımda 1 fazladan oydur (aynı kişi iki kez olabilir). */
  gossiped: PlayerId[];
  /** Avcı nişan süresini kaçırdı (ses için). */
  hunterMissedAt?: Millis;
  /** Kaynana'nın susturdukları: konuşamaz, oy verebilir. */
  silenced: PlayerId[];
  /** Türkücü'nün seçtikleri: bugün yalnızca şarkıyla konuşur. */
  singers: PlayerId[];
  /** Kelepçeli çiftler: ilk oy veren ikisinin de oyunu belirler. */
  cuffs: [PlayerId, PlayerId][];
  /** Sabah kumarı: herkes tahmin eder, yalnızca Kumarbaz'ınki sayılır (kim olduğu belli olmasın diye). */
  bets: Record<PlayerId, { lynch: PlayerId; night: PlayerId | null }>;
  lastCall: boolean;
  /** Tartışma sayacının ilk açıldığı an (gündüz giriş sesi buradan çalar). */
  openedAt?: Millis;
}

/** Oylama kararı: önce beraberlik olup olmadığı yazılır, sonra ölen kişi. */
export interface VoteVerdict {
  /** Gerçek sayımda eşit çıkanlar (SKIP_VOTE dahil); beraberlik yoksa boş. */
  tied: PlayerId[];
  /** Muhtar'ın gizli ikinci oyu ekranda görünen sonucu değiştirdiyse nasıl değiştirdiği. */
  muhtar: "BROKE_TIE" | "MADE_TIE" | null;
}

export type VoteResult =
  | { kind: "ELIMINATED"; target: PlayerId; counts: Record<PlayerId, number>; /** eşitlikte kura çekildi */ drawn?: boolean }
  | { kind: "SKIPPED"; counts: Record<PlayerId, number>; drawn?: boolean } // çoğunluk "kimse ölmesin" dedi
  | { kind: "TIE"; counts: Record<PlayerId, number> }
  | { kind: "NO_VOTES" };

// ── Gece ─────────────────────────────────────────────────────────────────

export interface NightRecord {
  round: number;
  /** vampir → hedef. Tek dokunuş kesindir. */
  vampireVotes: Record<PlayerId, PlayerId>;
  vampireTarget: PlayerId | null;
  /** Bekçi için "ziyaretçi" sayılan vampir. */
  attackingVampire: PlayerId | null;
  // Aynı rolden birden fazla olabilir: kayıtlar seçimi yapan oyuncuya göre tutulur.
  protects: Record<PlayerId, PlayerId>;
  seers: Record<PlayerId, { target: PlayerId; result: SeerResult }>;
  drunks: Record<PlayerId, PlayerId>;
  watches: Record<PlayerId, { target: PlayerId; seen: PlayerId | null }>;
  /** Fedai → uğruna öleceği kişi. */
  guards: Record<PlayerId, PlayerId>;
  gossips: Record<PlayerId, PlayerId>;
  silences: Record<PlayerId, PlayerId>;
  songs: Record<PlayerId, PlayerId>;
  cuffs: Record<PlayerId, [PlayerId, PlayerId]>;
  /** Yarasa: kurban oyundan sonra rolünü öğrendiği kişi. */
  scouts: Record<PlayerId, { target: PlayerId; role: RoleId }>;
  /** Falcı ve Kelepçeci'nin ilk seçimi; ikinci dokunuşta tamamlanır. */
  fortuneFirst: Record<PlayerId, PlayerId>;
  fortunes: Record<PlayerId, { targets: [PlayerId, PlayerId]; same: boolean }>;
  spirits: Record<PlayerId, { target: PlayerId; role: RoleId }>;
  /** Kaos gecesinde rolü olmayanların sahte seçimi (yalnızca görünüş). */
  decoys: Record<PlayerId, PlayerId>;
  /** Seçimini yapanlar; seçim kesindir. */
  done: PlayerId[];
  /** Kaos gecesi: sahibi ölü rollerin sahte "tamamlanma" anı (süreden ölüm anlaşılmasın). */
  deadDoneAt?: Record<string, Millis>;
}

// ── Faz (state machine durumu) ──────────────────────────────────────────

export type SetupStep =
  | "LOOK_ROLE"
  | "EYES_CLOSE"
  | "VAMPIRES_LOOK"
  | "VAMPIRES_SLEEP"
  | "LOVERS_LOOK"
  | "LOVERS_SLEEP"
  | "WAKE";

export type NightStage = "ANNOUNCE" | "ACT" | "CLOSE";

export interface PendingDeath {
  playerId: PlayerId;
  cause: DeathCause;
}

/** Zincir bitince nereye dönüleceği. */
export type ChainReturn =
  /** Avcı ateş etti: oylar silinir, gündüz süresi baştan başlar. */
  | { kind: "DAY_RESTART" }
  | { kind: "AFTER_LYNCH" }
  | { kind: "AFTER_DAWN" }
  | { kind: "AFTER_REMOVAL"; resume: Phase };

/** Ölüm açıklamasının bir sahnesi; herkesin ekranında sırayla oynar. */
export type RevealFrame =
  /** Tek ekran: (intro ise bulanık yüz, ad yazılır) → rol. Linçte yüz zaten bilindiği için intro=false. */
  | { kind: "ROLE"; playerId: PlayerId; category: RevealCategory; intro: boolean } // "X KÖYLÜYDÜ"
  | { kind: "LOVER"; playerId: PlayerId } //               "SEVGİLİSİ DE Y" — eşini çok severdi, kendini öldürdü
  | { kind: "REMORSE"; playerId: PlayerId } //             vampir olmayanı vuran Avcı: vicdan azabıyla kendini öldürdü
  | { kind: "REVENGE"; enisteId: PlayerId } //             10 sn geri sayım, Enişte seçer
  | { kind: "NO_REVENGE"; enisteId: PlayerId } //          kimseyi götürmedi
  | { kind: "ENISTE_TAKES" } //                            "Küçük Enişte yanında"
  | { kind: "TOOK"; playerId: PlayerId } //                "Z götürdü" (yüz bulanık, ad yazılır)
  /** "OYUNA VEDA ETTİ(LER)": "Köylü = Ad" ve altında yaşayan vampir sayısı (tek ekran). */
  | { kind: "FAREWELL"; playerIds: PlayerId[]; labels: Record<PlayerId, RevealCategory>; vampiresLeft: number };

export interface DeathChainState {
  queue: PendingDeath[];
  /** Sırada bekleyen sahneler. */
  frames: RevealFrame[];
  /** Şu an ekrandaki sahne. */
  frame: RevealFrame | null;
  /** Bu zincirde ölenler (veda sahnesi için). */
  died: PlayerId[];
  /** Ölenlerin veda listesindeki rol etiketi. */
  labels?: Record<PlayerId, RevealCategory>;
  farewellDone: boolean;
  /** Sıradaki ölümün "Öldürülen oyuncu" sahnesi atlanır (linçte gerilim adımı onu zaten gösterdi). */
  skipNextVictim: boolean;
  /** Rolü açıklanırken şaşırma şarkısı çalınacaklar (Avcı / Enişte vampir olmayanı götürdü). */
  surprised?: PlayerId[];
  /** Avcı'nın vurduğu Sevgili: rolü açıklanırken ayrı ses. */
  lovedShot?: PlayerId;
  /** Zincirde çalan ses (Avcı / Küçük Enişte / şaşırma). */
  sound?: { cue: "HUNTER_SHOT" | "HUNTER_TWIST" | "ENISTE_DEATH" | "SURPRISE"; since: Millis; plays: number; maxMs: Millis | null };
  /** İntikam hakkı bekleyen Küçük Enişteler (ölüm sırasıyla). */
  pendingRevenge: PlayerId[];
  /** Şu an hedef seçen Küçük Enişte. */
  activeRevenge: PlayerId | null;
  /** Küçük Enişte seçti; son sayım bitince ölür (eski kayıtlarda yok). */
  revengeTarget?: PlayerId | null;
  returnTo: ChainReturn;
}

export type Phase =
  | { kind: "SETUP"; step: SetupStep; endsAt: Millis }
  /** BET: sabah kumarı (Kumarbaz oyundaysa). INTRO: DAY_INTRO sesi + "GÜNDÜZ BAŞLADI"; OPEN: sayaç ve oylama. */
  | { kind: "DAY"; round: number; stage: "BET" | "INTRO" | "DRUNK" | "OPEN"; endsAt: Millis }
  /** REVEAL: "X AVCIYDI"; AIM: hedef seçer. Gündüz sayacı durur; kalan süre saklanır (ateş etmezse oradan sürer). */
  | { kind: "HUNTER_AIM"; round: number; stage: "REVEAL" | "AIM"; hunterId: PlayerId; /** Avcı seçti; son sayım bitince ateş edilir. */ target?: PlayerId | null; /** Silahını çektiği ve hedefini seçtiği an (sesler için). */ drawnAt?: Millis; firedAt?: Millis; endsAt: Millis; resumeRemainingMs: Millis }
  /** SUSPENSE: ölecek kişi görünür, gerilim şarkısı çalar; RESULT: sonuç ekranı. */
  /** CLOSED: "oylama bitti" anonsu; sonra SUSPENSE / RESULT. */
  | { kind: "VOTE_REVEAL"; round: number; stage: "CLOSED" | "VERDICT" | "SUSPENSE" | "RESULT"; endsAt: Millis; result: VoteResult; /** hiç oy yoksa null */ verdict: VoteVerdict | null }
  | {
      kind: "NIGHT";
      round: number;
      turn: NightTurnKind;
      stage: NightStage;
      endsAt: Millis;
    }
  /** deaths: sabah açıklanacak ölümler (DEATH_CHAIN'e devredilir). */
  /** WAKE: "gece bitti" anonsu; RESULT: sabah yazısı ve sesi. */
  /** Kaos gecesi: herkes aynı anda seçer. INTRO anons, ACT seçim, RESULT Bekçi'nin sonucu. */
  | { kind: "NIGHT_CHAOS"; round: number; stage: "INTRO" | "ACT" | "RESULT"; endsAt: Millis }
  | { kind: "DAWN"; round: number; stage: "WAKE" | "RESULT"; endsAt: Millis; doctorSaved: boolean; deaths: PendingDeath[] }
  | { kind: "DEATH_CHAIN"; endsAt: Millis | null; chain: DeathChainState }
  | { kind: "GAME_OVER"; result: GameResult };

// ── Sonuç ───────────────────────────────────────────────────────────────

export type Winner = "KOYLU" | "VAMPIR" | "KUMARBAZ" | "BERABERE";

export interface GameResult {
  winner: Winner;
  winners: PlayerId[];
  endedAt: Millis;
  /** Polis bu oyunda öldüyse true → sonraki oyunda Yedek Polis, Polis olur. */
  seerDied: boolean;
}

// ── Oyun durumu ─────────────────────────────────────────────────────────

export interface GameState {
  id: string;
  startedAt: Millis;
  config: GameConfig;
  /** mulberry32 iç durumu; her rastgele çekimde ilerler. */
  rng: number;
  startingCount: number;
  /** Oyuncuların masa/ekran sırası. */
  order: PlayerId[];
  players: Record<PlayerId, GamePlayer>;
  /** Oyunda bulunan rollerin gece turları, sabit sırada (ölü sahipli olsa bile oynanır). */
  nightTurns: NightTurnKind[];
  phase: Phase;
  /** Fazın başladığı an (müzik `since` için). */
  phaseStartedAt: Millis;
  /** Bu gecenin başladığı an (gece ambiyansı tüm turlar boyunca kesintisiz). */
  nightStartedAt: Millis | null;
  round: number;
  day: DayState | null;
  night: NightRecord | null;
  /** Her oyuncunun en son aldığı rol bilgisi (eski kayıtlarda yok). */
  notes?: Record<PlayerId, InfoNote>;
  /** "Üst üste aynı kişi" kısıtları için önceki gecenin hedefleri (seçen → hedef). */
  lastProtected: Record<PlayerId, PlayerId>;
  lastDrunk: Record<PlayerId, PlayerId>;
  lastGossip: Record<PlayerId, PlayerId>;
  lastSilence: Record<PlayerId, PlayerId>;
  lastSong: Record<PlayerId, PlayerId>;
  lastCuffs: Record<PlayerId, [PlayerId, PlayerId]>;
  /** Yarasa'ların önceki gece öğrendikleri; ertesi gece vampir takımının ekranında görünür (eski kayıtlarda yok). */
  lastScouts?: { target: PlayerId; role: RoleId }[];
  /** Kumarbaz'ın toplam doğru tahmini. */
  gambleHits: number;
  /** Silahını çeken (kimliği açıklanan, tek mermisini kullanan) Avcılar. */
  huntersFired: PlayerId[];
  deathSeq: number;
  /** Rol setini görmüş oyuncular (tanışma gecesi "Gördüm"). */
  acknowledged: PlayerId[];
  /** Vampir / Sevgili bakış adımında "Gördüm" diyenler (adım başına sıfırlanır). */
  lookAcks?: PlayerId[];
}
