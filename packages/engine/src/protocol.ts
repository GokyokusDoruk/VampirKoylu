// İstemci ↔ sunucu mesajları ve oyuncuya özel görünüm (docs/02 §4).
import type { GhostColor, GhostHeat } from "./ghosts.ts";
import type { BotLevel, BotMessage, BotRecap } from "./bots.ts";
import type { ClipId, MusicPlan } from "./narration.ts";
import type {
  PoliceDuty,
  GameResult, InfoNote, Letter, Millis, NightTurnKind, PlayerId, RevealCategory, RoleId,
  RevealFrame, RoomSettings, SeerResult, SetupStep, ShavedRole, VoteResult, VoteVerdict,
} from "./types.ts";

// ── Motor olayları (sunucu → motor) ─────────────────────────────────────

export type GameEvent =
  | { type: "TICK"; now: Millis }
  | { type: "ACK_ROLE"; by: PlayerId; now: Millis }
  | { type: "DAY_VOTE"; by: PlayerId; target: PlayerId; now: Millis }
  /** Anlatıcı telefon anonsu okumayı bitirdi. */
  | { type: "NARRATION_DONE"; clip: ClipId; now: Millis }
  | { type: "HUNTER_FIRE"; by: PlayerId; now: Millis }
  | { type: "HUNTER_TARGET"; by: PlayerId; target: PlayerId; now: Millis }
  /** Sabah kumarı: ilk dokunuş asılacak kişi, ikinci dokunuş gece ölecek kişi. */
  | { type: "BET"; by: PlayerId; target: PlayerId; now: Millis }
  | { type: "NIGHT_PICK"; by: PlayerId; target: PlayerId; now: Millis }
  /** Postacı: kime yazdığını seçtikten sonra mektubun metni. */
  | { type: "LETTER"; by: PlayerId; text: string; now: Millis }
  /** Avukat: tartışmada seçtiğini ya da asılmak üzere olanı korur (oyunda bir kez). */
  | { type: "DEFEND"; by: PlayerId; target: PlayerId; now: Millis }
  /** Gündüz ölen Çoban: takımı herkese açıklanacak kişi. */
  | { type: "SHEPHERD_PICK"; by: PlayerId; target: PlayerId; now: Millis }
  | { type: "REVENGE_PICK"; by: PlayerId; target: PlayerId; now: Millis }
  | { type: "REMOVE_PLAYER"; playerId: PlayerId; now: Millis };

/** Motorun sunucudan istediği yan etkiler. */
export type Effect =
  | { type: "NARRATE"; clip: ClipId; letter?: Letter; /** Anonsta adı okunacaklar (LAWYER: müvekkil; SACRIFICE: Fedai ve kurtardığı). */ who?: PlayerId[] }
  | { type: "GAME_ENDED"; result: GameResult };

// ── İstemci → sunucu ────────────────────────────────────────────────────

// Oda kurma / katılma HTTP ile yapılır, dönen token ile WebSocket'e bağlanılır.
// POST /api/rooms               → CreateRoomRequest → JoinResponse
// POST /api/rooms/:code/join    → CreateRoomRequest → JoinResponse
// GET  /ws/:code (upgrade)      → ilk mesaj RESUME
export interface CreateRoomRequest {
  name: string;
  /** 128×128 WebP data URL veya null. */
  avatar: string | null;
}
export interface JoinResponse {
  code: string;
  playerId: PlayerId;
  token: string;
}
export interface ErrorResponse {
  error: ErrorCode;
  message: string;
}

/** WebSocket üzerinden gönderilen mesajlar. İlk mesaj her zaman RESUME olmalı (ilk bağlanma da dahil). */
export type ClientMessage =
  | { t: "RESUME"; token: string }
  | { t: "UPDATE_SETTINGS"; settings: Partial<RoomSettings> }
  | { t: "START_GAME" }
  | { t: "PLAY_AGAIN" }
  | { t: "KICK"; playerId: PlayerId }
  /** Kurucu lobiye bot ekler. */
  | { t: "ADD_BOT"; level: BotLevel }
  | { t: "LEAVE" }
  | { t: "NARRATION_DONE"; clip: ClipId }
  | { t: "SNAKE_SCORE"; score: number }
  | { t: "GHOST_TAP"; target: PlayerId; color: GhostColor }
  | { t: "GAME"; action: GameAction };

/** Oyuncunun oyun içi niyeti; sunucu `by` ve `now` ekleyip GameEvent'e çevirir. */
export type GameAction =
  | { type: "ACK_ROLE" }
  | { type: "DAY_VOTE"; target: PlayerId }
  | { type: "HUNTER_FIRE" }
  | { type: "HUNTER_TARGET"; target: PlayerId }
  | { type: "BET"; target: PlayerId }
  | { type: "NIGHT_PICK"; target: PlayerId }
  | { type: "LETTER"; text: string }
  | { type: "DEFEND"; target: PlayerId }
  | { type: "SHEPHERD_PICK"; target: PlayerId }
  | { type: "REVENGE_PICK"; target: PlayerId };

// ── Sunucu → istemci ────────────────────────────────────────────────────

export type ServerMessage =
  | { t: "WELCOME"; code: string; playerId: PlayerId }
  | { t: "SNAPSHOT"; view: PlayerView; serverNow: Millis }
  | { t: "NARRATE"; clip: ClipId; /** Kaydın ardından telefonun kendi sesiyle okunacak metin (mektup). */ text?: string; /** Aynı metnin İngilizcesi; hangisinin okunacağını telefonun dili belirler. */ textEn?: string; serverNow: Millis } //  yalnızca anlatıcıya
  | { t: "AVATARS"; avatars: Record<PlayerId, string | null> }
  /** Hayaletlerin boyadığı isimler; kimin boyadığı hiç gönderilmez. */
  | { t: "GHOSTS"; heat: GhostHeat }
  | { t: "ERROR"; code: ErrorCode; message: string };

export type ErrorCode =
  | "ODA_YOK"
  | "ODA_DOLU"
  | "OYUN_BASLADI"
  | "AD_ALINMIS"
  | "OTURUM_GECERSIZ"
  | "KOD_GECERSIZ"
  | "YETKI_YOK"
  | "GECERSIZ_HAMLE";

// ── Oyuncuya özel görünüm ───────────────────────────────────────────────

export interface PublicPlayer {
  id: PlayerId;
  name: string;
  connected: boolean;
  /** Bağlantı koptuysa ne zamandan beri (2 dk sonra host "Oyundan çıkar" görür). */
  disconnectedSince: Millis | null;
  isHost: boolean;
  /** Oyun sırasında: canlı mı. */
  alive: boolean | null;
  /** Öldüyse açıklanan kategori. */
  revealed: RevealCategory | null;
  /** Botsa seviyesi. */
  bot: BotLevel | null;
}

export interface PlayerView {
  code: string;
  status: "LOBBY" | "IN_GAME" | "POST_GAME";
  me: { id: PlayerId; isHost: boolean; isNarrator: boolean };
  players: PublicPlayer[];
  settings: RoomSettings;
  /** Kurucu çıktı: oyun durdu, dönünce kaldığı yerden sürer. */
  paused: boolean;
  game: GameView | null;
  /** Yalnızca anlatıcı telefonda dolu: şu an çalması gereken müzik (yeniden bağlanınca da doğru parça). */
  music: MusicPlan | null;
  /** Ölülerin yılan oyunundaki en yüksek skor (bu oyun için). */
  snakeBest: { name: string; score: number } | null;
  /** Gündüz: botların bugün yazdıkları (herkese aynı). */
  botChat: BotMessage[];
  /** Yalnızca oyun bitince: her botun yazdıkları ve gerçekte kimden şüphelendiği. */
  botRecap: BotRecap[] | null;
}

export interface GameView {
  round: number;
  phase: PhaseView;
  me: {
    role: RoleId;
    alive: boolean;
    /** Vampirse diğer vampirler, Sevgiliyse partner. */
    knownAllies: PlayerId[];
    /** Rolün en son bilgisi (öldürdüğü / kurtardığı / sorguladığı / izlediği). */
    note: InfoNote | null;
    /** Yalnızca Kumarbaz: doğru tahmini ve kazanmak için gereken. */
    gamble: { hits: number; need: number } | null;
    /** Yalnızca Tarikatçı: tarikattaki yaşayanlar ve henüz katılmamış yaşayan sayısı. */
    cult: { members: PlayerId[]; left: number } | null;
    /** Tarikata katıldıysa kendisi dahil tüm üyeler, değilse boş. Tarikatçı'nın kim olduğu üyelere gönderilmez. */
    cultMates: PlayerId[];
    /** İsim renkleri: vampir takımı herkesi, diğerleri yalnızca rolünü öğrendiklerini görür (VAMPIR kırmızı, KOYLU yeşil). */
    sides: Record<PlayerId, SeerResult>;
    /** Yalnızca vampir takımı: Yarasa'nın öğrendiği roller (kalıcı; Yarasa'ya hemen sabah, takıma ertesi geceden itibaren). */
    scouted: Record<PlayerId, RoleId>;
    /** Yalnızca Berber: tıraş ettiklerinin rolleri (kalıcı). */
    shaved: Record<PlayerId, ShavedRole>;
    /** Yalnızca Polis: sorguladıkları ve gördüğü son sonuç (kalıcı; Yedek Polis'e geçmez). */
    seen: Record<PlayerId, SeerResult>;
  };
  /** Polis'in sonucu neden yanıltabilir: o rol bu oyunda var mı. */
  doubts: { wolf: boolean; curse: boolean };
  /** Ölüyse veya oyun bittiyse tüm roller (S6). */
  allRoles: Record<PlayerId, RoleId> | null;
}

/** Gece öğrenilen bilgi: Polis, Bekçi, Falcı, Medyum, Yarasa. */
export type NightResult =
  | { kind: "SEER"; target: PlayerId; result: SeerResult }
  | { kind: "WATCH"; target: PlayerId; seen: PlayerId | null }
  | { kind: "FORTUNE"; targets: [PlayerId, PlayerId]; same: boolean }
  | { kind: "SPIRIT"; target: PlayerId; role: RoleId }
  | { kind: "SCOUT"; target: PlayerId; role: RoleId }
  | { kind: "CURSE"; target: PlayerId }
  /** Berber: vampir takımındansa kendisi sabah ölür. */
  | { kind: "SHAVE"; target: PlayerId; role: ShavedRole }
  /** Kaos gecesi sonunda: kahveye kapatıldı / hedefi kahvedeydi. */
  | { kind: "CAFE" }
  | { kind: "MISSED"; target: PlayerId };

export type PhaseView =
  | {
      kind: "SETUP";
      step: SetupStep;
      endsAt: Millis;
      /** LOOK_ROLE'de rol onayı; bakış adımlarında o adımın "Gördüm"ü. */
      acknowledged: boolean;
      /** VAMPIRES_LOOK sırasında yalnızca vampirlere, LOVERS_LOOK sırasında yalnızca Sevgililere. */
      reveal: PlayerId[] | null;
    }
  | {
      kind: "DAY";
      stage: "BET" | "INTRO" | "DRUNK" | "MAIL" | "LETTER" | "OPEN" | "DEFENSE";
      endsAt: Millis;
      /** BET adımında canlı herkeste dolu (aynı ekran; yalnızca Kumarbaz'ın tahmini sayılır). */
      bet: { options: PlayerId[]; lynch: PlayerId | null; night: PlayerId | null } | null;
      /** DRUNK adımında herkese duyurulan sarhoş oyuncular. */
      drunkIds: PlayerId[];
      /** LETTER adımında herkese okunan mektup. */
      letter: Letter | null;
      lastCall: boolean;
      canVote: boolean;
      myVote: PlayerId | null;
      drunk: boolean;
      votedCount: number;
      eligibleCount: number;
      /** Kalan oylar sonucu değiştiremez: oylama 3 sn içinde biter. */
      decided: boolean;
      /** Yalnızca açık oylamada. */
      votes: Record<PlayerId, PlayerId> | null;
      /** Her iki oylamada da: hedef başına toplam oy ("kimse ölmesin" dahil). */
      tally: Record<PlayerId, number>;
      /** Hakkında dedikodu çıkanlar (sayımda fazladan 1 oy) ve bugün konuşamayanlar; herkes görür. */
      gossiped: PlayerId[];
      silenced: PlayerId[];
      singers: PlayerId[];
      /** Yalnızca kelepçeleyene ve kelepçelenenlere; başkasında boş. */
      cuffs: [PlayerId, PlayerId][];
      canFire: boolean;
      /** Avukat'ın müvekkili: bu gündüz ona oy verilemez (herkes görür; Avukat'ın kim olduğu gönderilmez). */
      defended: PlayerId | null;
      /** Yalnızca hakkı duran Avukat'a. */
      canDefend: boolean;
    }
  | { kind: "HUNTER_AIM"; stage: "REVEAL" | "AIM"; endsAt: Millis; hunterId: PlayerId; amHunter: boolean; /** Yalnızca Avcı'nın kendisine: seçtiği hedef. */ target: PlayerId | null }
  | { kind: "VOTE_REVEAL"; stage: "CLOSED" | "VERDICT" | "SUSPENSE" | "RESULT"; endsAt: Millis; /** SUSPENSE / RESULT öncesinde boş (NO_VOTES) */ result: VoteResult; verdict: VoteVerdict | null; /** Yalnızca Avukat'a: şu an kurtarabilir / kurtardı. */ defense: "READY" | "USED" | null }
  | {
      kind: "NIGHT";
      turn: NightTurnKind;
      stage: "ANNOUNCE" | "ACT" | "CLOSE";
      endsAt: Millis;
      /** Polis ve Yedek Polis: birbirini tanır (yaşayan diğer polisler). Başka rollerde ve başka turlarda null. */
      policeMates: { id: PlayerId; role: RoleId }[] | null;
      /** Yalnızca Yedek Polis'e: görev neden onda. */
      policeDuty: PoliceDuty | null;
      /** Sırası geldi ama Kahveci onu kahveye kapattı: oynayamaz. */
      cafe: boolean;
      /** Kahveye kapatılanlar: Kahveci'den sonra uyanan herkes görür, kimse seçemez. Uyanmayanda boş. */
      cafeGuests: PlayerId[];
      /** Yalnızca sırası gelen canlı oyuncuda dolu; diğerleri karanlık ekran. */
      myTurn: {
        options: PlayerId[];
        myPick: PlayerId | null;
        /** Seçimini yaptı; artık değiştiremez. */
        done: boolean;
        /** Vampirler: diğer vampirlerin anlık seçimleri. */
        allyPicks: Record<PlayerId, PlayerId> | null;
        /** Falcı / Kelepçeci: ilk kişi; Postacı: mektubun sahibi; Yarasa: kurban oyu (ikinci adımı bekliyor). */
        firstPick: PlayerId | null;
        /** Yalnızca tur sürerken (kanıt yok ilkesi). */
        result: NightResult | null;
        /** Vampir takımı: Yarasa'nın önceki gece öğrendiği roller (diğer rollerde boş). */
        teamIntel: { target: PlayerId; role: RoleId }[];
      } | null;
    }
  | {
      /** Kaos modu: tüm roller aynı anda; rolü olmayanlar için sahte seçim ekranı. */
      kind: "NIGHT_CHAOS";
      stage: "INTRO" | "ACT" | "RESULT";
      endsAt: Millis;
      /** Polis ve Yedek Polis: birbirini tanır (yaşayan diğer polisler). Başka rollerde ve başka turlarda null. */
      policeMates: { id: PlayerId; role: RoleId }[] | null;
      /** Yalnızca Yedek Polis'e: görev neden onda. */
      policeDuty: PoliceDuty | null;
      myTurn: {
        /** Oyuncunun gece rolü (rolü yoksa null: sahte seçim). Başkasının ekranında görünmez. */
        turn: NightTurnKind | null;
        options: PlayerId[];
        myPick: PlayerId | null;
        done: boolean;
        allyPicks: Record<PlayerId, PlayerId> | null;
        /** Falcı / Kelepçeci: ilk kişi; Postacı: mektubun sahibi; Yarasa: kurban oyu (ikinci adımı bekliyor). */
        firstPick: PlayerId | null;
        /** Yalnızca tur sürerken (kanıt yok ilkesi). */
        result: NightResult | null;
        /** Vampir takımı: Yarasa'nın önceki gece öğrendiği roller (diğer rollerde boş). */
        teamIntel: { target: PlayerId; role: RoleId }[];
      } | null;
    }
  | { kind: "DAWN"; stage: "WAKE" | "RESULT"; endsAt: Millis; doctorSaved: boolean; nobodyDied: boolean }
  | {
      kind: "DEATH_CHAIN";
      endsAt: Millis | null;
      /** Şu an ekranda oynayan sahne. */
      frame: RevealFrame | null;
      /** REVENGE sahnesinde: Enişte'nin seçenekleri (yalnızca Enişte'nin kendisi seçebilir). */
      revenge: { enisteId: PlayerId; amEniste: boolean; options: PlayerId[]; /** Yalnızca Enişte'ye: seçtiği kişi. */ target: PlayerId | null } | null;
      /** SHEPHERD_PICK sahnesinde: ölen Çoban'ın seçimi (yalnızca kendisi seçer). */
      shepherd: { cobanId: PlayerId; amCoban: boolean; options: PlayerId[]; target: PlayerId | null } | null;
    }
  | { kind: "GAME_OVER"; result: GameResult };
