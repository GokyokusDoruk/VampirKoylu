import { nextDeadline } from "@vk/engine";
import { describe, expect, it } from "vitest";
import { applyPlayerAction, createRoom, joinRoom, kickFromLobby, leaveRoom, markConnected, markDisconnected, normalizeName, roomView, updateSettings, type RoomRecord } from "./room.ts";

const never = () => false;
const always = () => true;

function lobby(): RoomRecord {
  const r = createRoom("1234", "host", "h-hash", "Doruk", null, 1000);
  if (!r.ok) throw new Error(r.message);
  return r.value;
}

function add(room: RoomRecord, id: string, name: string, connected: (id: string) => boolean = always): RoomRecord {
  const r = joinRoom(room, id, `${id}-hash`, name, null, 2000, connected);
  if (!r.ok) throw new Error(r.message);
  return r.value.room;
}

describe("oda kurma ve katılma", () => {
  it("kuran kişi host ve anlatıcı olur", () => {
    const r = lobby();
    expect(r.hostId).toBe("host");
    expect(r.narratorId).toBe("host");
    expect(r.settings.dayDurationMs).toBe(240_000);
  });

  it("adı temizler ve sınırları uygular", () => {
    expect(normalizeName("  Ali   Veli ")).toBe("Ali Veli");
    expect(createRoom("1", "x", "h", "   ", null, 0).ok).toBe(false);
    expect(createRoom("1", "x", "h", "a".repeat(17), null, 0).ok).toBe(false);
  });

  it("bozuk profil fotoğrafını reddeder", () => {
    expect(createRoom("1", "x", "h", "Ali", "javascript:alert(1)", 0).ok).toBe(false);
    expect(createRoom("1", "x", "h", "Ali", "data:image/webp;base64,AAAA", 0).ok).toBe(true);
  });

  it("bağlı bir oyuncunun adı (Türkçe büyük/küçük harf dahil) alınamaz", () => {
    const r = add(lobby(), "p1", "İpek");
    const dup = joinRoom(r, "p2", "x", "ipek", null, 0, always);
    expect(dup.ok).toBe(false);
    if (!dup.ok) expect(dup.error).toBe("AD_ALINMIS");
  });

  it("bağlı olmayan oyuncunun adıyla girilirse o oyuncu olarak geri dönülür ve token yenilenir", () => {
    const r = add(lobby(), "p1", "Ece");
    const back = joinRoom(r, "yeni-id", "yeni-hash", "Ece", null, 0, never);
    expect(back.ok).toBe(true);
    if (back.ok) {
      expect(back.value.playerId).toBe("p1");
      expect(back.value.rejoined).toBe(true);
      expect(back.value.room.members.find((m) => m.id === "p1")!.tokenHash).toBe("yeni-hash");
      expect(back.value.room.members).toHaveLength(2);
    }
  });

  it("oyun başladıysa yeni oyuncu giremez ama eski oyuncu dönebilir", () => {
    const r = { ...add(lobby(), "p1", "Ece"), status: "IN_GAME" as const };
    expect(joinRoom(r, "p9", "x", "Yeni", null, 0, never).ok).toBe(false);
    expect(joinRoom(r, "p9", "x", "Ece", null, 0, never).ok).toBe(true);
  });

  it("20 kişiden sonra oda dolar", () => {
    let r = lobby();
    for (let i = 1; i < 20; i++) r = add(r, `p${i}`, `Oyuncu${i}`);
    const full = joinRoom(r, "p20", "x", "Fazla", null, 0, always);
    expect(full.ok).toBe(false);
    if (!full.ok) expect(full.error).toBe("ODA_DOLU");
  });
});

describe("ayarlar, çıkarma, ayrılma", () => {
  it("ayarları yalnızca host değiştirir ve sınırlar uygulanır", () => {
    const r = add(lobby(), "p1", "Ece");
    expect(updateSettings(r, "p1", { votingMode: "OPEN" }).ok).toBe(false);
    expect(updateSettings(r, "host", { dayDurationMs: 5_000 }).ok).toBe(false);
    expect(updateSettings(r, "host", { nightTurnMinMs: 100_000 }).ok).toBe(false);
    const ok = updateSettings(r, "host", { votingMode: "OPEN", dayDurationMs: 90_000 });
    expect(ok.ok && ok.value.settings.votingMode).toBe("OPEN");
  });

  it("host oyuncu çıkarabilir, başkası çıkaramaz", () => {
    const r = add(add(lobby(), "p1", "Ece"), "p2", "Can");
    expect(kickFromLobby(r, "p1", "p2").ok).toBe(false);
    const k = kickFromLobby(r, "host", "p2");
    expect(k.ok && k.value.members.map((m) => m.id)).toEqual(["host", "p1"]);
  });

  it("host ayrılırsa en eski üye host ve anlatıcı olur; son kişi çıkınca oda kapanır", () => {
    const r = add(add(lobby(), "p1", "Ece"), "p2", "Can");
    const l = leaveRoom(r, "host");
    expect(l.ok && l.value?.hostId).toBe("p1");
    expect(l.ok && l.value?.narratorId).toBe("p1");
    const alone = leaveRoom(lobby(), "host");
    expect(alone.ok && alone.value).toBeNull();
  });
});

describe("görünüm", () => {
  it("kopma zamanını yalnızca bağlı değilken gösterir", () => {
    const r = markDisconnected(add(lobby(), "p1", "Ece"), "p1", 5000);
    const off = roomView(r, "host", (id) => id === "host");
    expect(off.players.find((p) => p.id === "p1")).toMatchObject({ connected: false, disconnectedSince: 5000 });
    expect(off.me).toEqual({ id: "host", isHost: true, isNarrator: true });
    const on = roomView(r, "p1", always);
    expect(on.players.find((p) => p.id === "p1")!.disconnectedSince).toBeNull();
  });

  it("görünüm token özeti veya profil fotoğrafı içermez", () => {
    const text = JSON.stringify(roomView(add(lobby(), "p1", "Ece"), "p1", always));
    expect(text).not.toContain("hash");
    expect(text).not.toContain("avatar");
  });
});

import { applyGameEvent, kickFromGame, playAgain, recordSnake, startGame } from "./room.ts";

describe("oyun başlatma", () => {
  const four = () => add(add(add(lobby(), "p1", "Ece"), "p2", "Can"), "p3", "Ali");

  it("yalnızca host ve en az 4 oyuncuyla başlar; roller herkese dağıtılır", () => {
    expect(startGame(add(lobby(), "p1", "Ece"), "host", 0, 1, "g").ok).toBe(false);
    expect(startGame(four(), "p1", 0, 1, "g").ok).toBe(false);
    const res = startGame(four(), "host", 0, 1, "g");
    expect(res.ok).toBe(true);
    if (!res.ok) return;
    expect(res.value.room.status).toBe("IN_GAME");
    expect(Object.keys(res.value.room.game!.players)).toHaveLength(4);
    expect(res.value.room.game!.phase).toMatchObject({ kind: "SETUP", step: "LOOK_ROLE" });
    expect(res.value.effects).toEqual([]); // rol bakışı yalnızca yazı
  });

  it("görünüm oyuncuya yalnızca kendi rolünü verir", () => {
    const res = startGame(four(), "host", 0, 1, "g");
    if (!res.ok) throw new Error();
    const v = roomView(res.value.room, "p1", always);
    expect(v.game?.me.role).toBe(res.value.room.game!.players.p1!.role);
    expect(v.game?.allRoles).toBeNull();
    // Görünümde motorun iç durumu (diğer oyuncuların rolleri, rastgelelik) yoktur.
    expect(v.game).not.toHaveProperty("players");
    expect(JSON.stringify(v)).not.toContain("rng");
    expect(roomView(res.value.room, "host", always).music).toMatchObject({ bed: { cue: "ROLE_LOOK" } }); // yalnız anlatıcıya gider
  });

  it("geçersiz hamle hata döndürür, oyun bozulmaz", () => {
    const res = startGame(four(), "host", 0, 1, "g");
    if (!res.ok) throw new Error();
    const bad = applyGameEvent(res.value.room, { type: "NIGHT_PICK", by: "p1", target: "p2", now: 1 });
    expect(bad.ok).toBe(false);
  });

  it("oyun içinde bağlı oyuncu çıkarılamaz; 2 dk kopuk oyuncu çıkarılabilir", () => {
    const res = startGame(four(), "host", 0, 1, "g");
    if (!res.ok) throw new Error();
    const room = markDisconnected(res.value.room, "p2", 1000);
    expect(kickFromGame(room, "host", "p2", 60_000, never).ok).toBe(false);
    const k = kickFromGame(room, "host", "p2", 1000 + 120_000, never);
    expect(k.ok && k.value.room.game!.players.p2!.alive).toBe(false);
  });

  it("oyun bitmeden yeni oyun açılamaz", () => {
    const res = startGame(four(), "host", 0, 1, "g");
    if (!res.ok) throw new Error();
    expect(playAgain(res.value.room, "host").ok).toBe(false);
  });
});

describe("Yedek Polis devri", () => {
  /** 11 kişilik oda: varsayılan tabloda Yedek Polis var. */
  function eleven(): RoomRecord {
    let r = lobby();
    for (let i = 1; i < 11; i++) r = add(r, `p${i}`, `Oyuncu${i}`);
    return r;
  }

  function finish(room: RoomRecord, killPolis: boolean): RoomRecord {
    const game = structuredClone(room.game!);
    const polis = Object.values(game.players).find((p) => p.role === "POLIS")!;
    if (killPolis) polis.alive = false;
    // Tüm vampirleri öldürüp sıradaki adımda oyunu bitir.
    for (const p of Object.values(game.players)) if (p.role === "VAMPIR") p.alive = false;
    const someone = Object.values(game.players).find((p) => p.alive && p.role === "SARHOS")!;
    const res = applyGameEvent({ ...room, game }, { type: "REMOVE_PLAYER", playerId: someone.id, now: 1 });
    if (!res.ok) throw new Error(res.message);
    return res.value.room;
  }

  it("Polis öldüyse oyun bitince Yedek Polis bir sonraki oyunda Polis olur", () => {
    const started = startGame(eleven(), "host", 0, 7, "g1");
    if (!started.ok) throw new Error(started.message);
    const backup = Object.values(started.value.room.game!.players).find((p) => p.role === "YEDEK_POLIS")!.id;
    const ended = finish(started.value.room, true);
    expect(ended.status).toBe("POST_GAME");
    expect(ended.forcedPolis).toBe(backup);

    const lobbyAgain = playAgain(ended, "host");
    if (!lobbyAgain.ok) throw new Error(lobbyAgain.message);
    for (const seed of [1, 2, 3]) {
      const next = startGame(lobbyAgain.value, "host", 0, seed, "g2");
      if (!next.ok) throw new Error(next.message);
      expect(next.value.room.game!.players[backup]!.role).toBe("POLIS");
      expect(next.value.room.forcedPolis).toBeNull(); // devir tek oyunluk
    }
  });

  it("Polis yaşıyorsa devir olmaz", () => {
    const started = startGame(eleven(), "host", 0, 7, "g1");
    if (!started.ok) throw new Error(started.message);
    expect(finish(started.value.room, false).forcedPolis).toBeNull();
  });
});

describe("ölülerin yılan oyunu", () => {
  const started = () => {
    const r = startGame(add(add(add(lobby(), "p1", "Ece"), "p2", "Can"), "p3", "Ali"), "host", 0, 1, "g");
    if (!r.ok) throw new Error(r.message);
    return r.value.room;
  };
  const kill = (room: RoomRecord, id: string): RoomRecord => ({
    ...room,
    game: { ...room.game!, players: { ...room.game!.players, [id]: { ...room.game!.players[id]!, alive: false } } },
  });

  it("canlı oyuncunun skoru kabul edilmez", () => {
    expect(recordSnake(started(), "p1", 5).ok).toBe(false);
  });

  it("ölünün skoru en yüksek skor olarak adıyla görünür; rekor düşmez", () => {
    let room = kill(kill(started(), "p1"), "p2");
    let r = recordSnake(room, "p1", 7);
    if (!r.ok) throw new Error(r.message);
    room = r.value;
    r = recordSnake(room, "p2", 3);
    if (!r.ok) throw new Error(r.message);
    expect(roomView(r.value, "p3", always).snakeBest).toEqual({ name: "Ece", score: 7 });
    r = recordSnake(r.value, "p2", 9);
    if (!r.ok) throw new Error(r.message);
    expect(roomView(r.value, "p3", always).snakeBest).toEqual({ name: "Can", score: 9 });
  });

  it("geçersiz skor reddedilir", () => {
    const room = kill(started(), "p1");
    expect(recordSnake(room, "p1", -1).ok).toBe(false);
    expect(recordSnake(room, "p1", 1.5).ok).toBe(false);
    expect(recordSnake(room, "p1", 99999).ok).toBe(false);
  });
});

describe("kaos modu ayarı", () => {
  it("varsayılan kapalı; yalnızca kurucu açar; oyun içinde değişmez", () => {
    const r = add(lobby(), "p1", "Ece");
    expect(r.settings.chaos).toBe(false);
    expect(updateSettings(r, "p1", { chaos: true }).ok).toBe(false);
    const on = updateSettings(r, "host", { chaos: true });
    expect(on.ok && on.value.settings.chaos).toBe(true);
    expect(updateSettings({ ...r, status: "IN_GAME" }, "host", { chaos: true }).ok).toBe(false);
  });

  it("oyun başlayınca ayar motora geçer", () => {
    let r = lobby();
    for (const [id, n] of [["p1", "Ece"], ["p2", "Can"], ["p3", "Ali"]] as const) r = add(r, id, n);
    const on = updateSettings(r, "host", { chaos: true });
    if (!on.ok) throw new Error(on.message);
    const res = startGame(on.value, "host", 0, 1, "g");
    expect(res.ok && res.value.room.game!.config.chaos).toBe(true);
  });
});


describe("kurucunun rol sayıları", () => {
  const four = () => add(add(add(lobby(), "p1", "Ece"), "p2", "Can"), "p3", "Ali");

  it("kurucu her rolün sayısını ayarlar ve oyun o dağılımla başlar", () => {
    const set = updateSettings(four(), "host", { customRoles: { VAMPIR: 1, DUKTUR: 2, KOYLU: 1 } });
    if (!set.ok) throw new Error(set.message);
    const res = startGame(set.value, "host", 0, 1, "g");
    if (!res.ok) throw new Error(res.message);
    expect(Object.values(res.value.room.game!.players).map((p) => p.role).sort()).toEqual(["DUKTUR", "DUKTUR", "KOYLU", "VAMPIR"]);
  });

  it("toplam tutmazsa taslak kaydedilir ama oyun başlamaz", () => {
    const set = updateSettings(four(), "host", { customRoles: { VAMPIR: 1, KOYLU: 1 } });
    if (!set.ok) throw new Error(set.message);
    expect(startGame(set.value, "host", 0, 1, "g")).toMatchObject({ ok: false, message: "Rol sayısı oyuncu sayısına eşit olmalı" });
  });

  it("bilinmeyen rol ya da geçersiz sayı reddedilir; kurucu olmayan değiştiremez", () => {
    for (const bad of [{ KRAL: 1 }, { VAMPIR: -1 }, { VAMPIR: 1.5 }, { VAMPIR: 99 }, [], "x"]) {
      expect(updateSettings(four(), "host", { customRoles: bad as never }).ok).toBe(false);
    }
    expect(updateSettings(four(), "p1", { customRoles: { VAMPIR: 1 } }).ok).toBe(false);
  });
});

describe("kurucu oyun sırasında çıkınca", () => {
  const game = () => {
    let r = lobby();
    for (const id of ["b", "c", "d"]) r = add(r, id, `Ad ${id}`);
    const res = startGame(r, "host", 1_000, 7, "g");
    if (!res.ok) throw new Error(res.message);
    return res.value.room;
  };

  it("oyun durur, hamle kabul edilmez; dönünce kalan süreyle sürer", () => {
    const r = game();
    const left = nextDeadline(r.game!)! - 5_000;
    const paused = markDisconnected(r, "host", 5_000);
    expect(roomView(paused, "b", (id) => id !== "host")).toMatchObject({ paused: true });
    expect(applyPlayerAction(paused, "b", { type: "ACK_ROLE" }, 6_000)).toMatchObject({ ok: false });
    expect(markDisconnected(paused, "b", 7_000).pausedAt).toBe(5_000);
    expect(markConnected(paused, "b", 8_000).pausedAt).toBe(5_000); // yalnızca kurucunun dönüşü başlatır
    const back = markConnected(paused, "host", 65_000);
    expect(roomView(back, "b", always).paused).toBe(false);
    expect(nextDeadline(back.game!)! - 65_000).toBe(left);
    expect(applyPlayerAction(back, "b", { type: "ACK_ROLE" }, 66_000).ok).toBe(true);
  });

  it("başka oyuncunun kopması oyunu durdurmaz; lobide duraklama yoktur", () => {
    expect(roomView(markDisconnected(game(), "b", 5_000), "c", always).paused).toBe(false);
    expect(roomView(markDisconnected(lobby(), "host", 5_000), "host", always).paused).toBe(false);
  });

  it("telefon yalnızca oyuncu hamlesi gönderebilir (REMOVE_PLAYER, TICK olmaz)", () => {
    const r = game();
    for (const type of ["REMOVE_PLAYER", "TICK", "NARRATION_DONE"]) {
      expect(applyPlayerAction(r, "b", { type, playerId: "c" } as never, 5_000)).toMatchObject({ ok: false });
    }
    expect(applyPlayerAction(r, "b", undefined, 5_000)).toMatchObject({ ok: false });
  });
});
