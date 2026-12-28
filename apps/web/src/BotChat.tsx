// Botların gündüz sohbeti ve oyun sonu dökümü. Cümleler telefonun diliyle kurulur.
import { useEffect, useRef } from "react";
import type { BanterLine, BotClaim, BotLevel, BotLine, BotMessage, BotRecap, PlayerId } from "@vk/engine";
import { getLang, roleName, t } from "./i18n/index.tsx";

type Name = (id: PlayerId) => string;

/** "Doruk'u", "Ayşe'yi": Türkçe belirtme eki (yalnızca Türkçe cümlede kullanılır). */
export function accusative(name: string): string {
  const digit = /[0-9]$/.exec(name)?.[0];
  if (digit) return `${name}'${["ı", "i", "yi", "ü", "ü", "i", "yı", "yi", "i", "u"][Number(digit)]}`;
  const letters = name.toLocaleLowerCase("tr");
  const vowel = [...letters].filter((c) => "aıeiouöü".includes(c)).at(-1) ?? "i";
  const suffix = "aı".includes(vowel) ? "ı" : "ei".includes(vowel) ? "i" : "ou".includes(vowel) ? "u" : "ü";
  return `${name}'${"aıeiouöü".includes(letters.at(-1) ?? "") ? "y" : ""}${suffix}`;
}

function banterText(l: BanterLine, name: Name): string {
  const to = name(l.to);
  switch (l.theme) {
    case "SAVUNDUN":
      if (l.part === 0) {
        const who = l.about ? name(l.about) : t("Abdülhamit");
        return t("{b}, sen {a} savundun!", { b: to, a: getLang() === "tr" ? accusative(who) : who });
      }
      return l.part === 1 ? t("Hayır, ben savunmadım! Çıkart göster!") : t("Alçak, puşt!");
    case "SUSTUN":
      if (l.part === 0) return t("{b}, çok sustun. Kesin bir şey saklıyorsun!", { b: to });
      return l.part === 1 ? t("Düşünüyorum! Sana hesap mı vereceğim?") : t("Kavga etmeyin, vampirler bize gülüyor!");
    case "YALANCI":
      if (l.part === 0) return t("{b}, bu köyün en büyük yalancısı sensin!", { b: to });
      return l.part === 1 ? t("Yalancı sensin, git aynaya bak!") : t("Bence ikiniz de yalancısınız!");
  }
}

export const levelLabel = (level: BotLevel): string => ({ KOLAY: t("Kolay"), ORTA: t("Orta"), ZOR: t("Zor") })[level];

export function BotTag({ level }: { level: BotLevel | null }) {
  return level && <span className={`bot-tag ${level.toLowerCase()}`}>🤖 {levelLabel(level)}</span>;
}

function claimText(c: BotClaim, name: Name): string {
  switch (c.kind) {
    case "TAKIM":
      return c.evil ? t("{a} vampir takımından", { a: name(c.a) }) : t("{a} köylü takımından", { a: name(c.a) });
    case "KORUDUM":
      return t("dün gece koruduğum kişi {a}", { a: name(c.a) });
    case "GELEN":
      return c.b ? t("{a} için nöbet tuttum, kapıya {b} geldi", { a: name(c.a), b: name(c.b) }) : t("{a} için nöbet tuttum, kimse gelmedi", { a: name(c.a) });
    case "FAL":
      return c.same ? t("{a} ile {b} aynı takımda", { a: name(c.a), b: name(c.b) }) : t("{a} ile {b} farklı takımlarda", { a: name(c.a), b: name(c.b) });
    case "ROL":
      return `${name(c.a)}: ${roleName(c.role)}`;
  }
}

function lineText(l: BotLine, name: Name): string {
  switch (l.kind) {
    case "VAMPIR":
      return t("Bence {a} vampir.", { a: name(l.a) });
    case "ROL":
      return t("{a} bana {role} gibi geliyor.", { a: name(l.a), role: roleName(l.role) });
    case "MASUM":
      return t("{a} masum, ona oy vermeyin.", { a: name(l.a) });
    case "SUPHELI":
      return t("{a} çok şüpheli davranıyor.", { a: name(l.a) });
    case "TAKIM":
      return t("{a} ile {b} aynı takımda olabilir.", { a: name(l.a), b: name(l.b) });
    case "EMIN_DEGIL":
      return t("Henüz kimseden emin değilim.");
    case "LAF":
      return banterText(l, name);
    case "TEHDIT":
      return t("Beni asarsanız sonuçlarına katlanırsınız!");
    case "ITIRAF":
      return t("Durun! İtiraf ediyorum, benim rolüm {role}.", { role: roleName(l.role) });
    case "ACIKLA":
      if (l.facts.length === 0) return t("Haberiniz olsun, benim rolüm {role}.", { role: roleName(l.role) });
      return t("Rolüm {role}. Bildiklerim: {facts}.", { role: roleName(l.role), facts: l.facts.map((f) => claimText(f, name)).join("; ") });
  }
}

/** Gündüz oylamasının altındaki kutu: yalnızca botlar yazar. */
export function BotChat({ messages, name }: { messages: BotMessage[]; name: Name }) {
  const box = useRef<HTMLDivElement>(null);
  useEffect(() => {
    box.current?.scrollTo({ top: box.current.scrollHeight });
  }, [messages.length]);
  return (
    <section className="bot-chat">
      <h2>🤖 {t("Botlar konuşuyor")}</h2>
      <div className="bot-lines" ref={box} role="log" aria-live="polite">
        {messages.length === 0 && <p className="muted">{t("Botlar düşünüyor…")}</p>}
        {messages.map((m) => (
          <p key={m.id}>
            <b>{name(m.by)}</b>
            <span>{m.song ? `♪ ${lineText(m.line, name)} ♪` : lineText(m.line, name)}</span>
          </p>
        ))}
      </div>
    </section>
  );
}

/** Oyun sonu: ne yazdılar, gerçekte ne düşünüyorlardı. */
export function BotRecapList({ recap, name }: { recap: BotRecap[]; name: Name }) {
  const rounds = [...new Set(recap.map((r) => r.round))];
  if (rounds.length === 0) return null;
  return (
    <section className="bot-recap">
      <h2>{t("Botlar ne düşünüyordu?")}</h2>
      {rounds.map((round) => (
        <details key={round} open={round === rounds[rounds.length - 1]}>
          <summary>{t("{n}. gün", { n: round })}</summary>
          {recap
            .filter((r) => r.round === round)
            .map((r) => (
              <div key={r.by} className="bot-recap-row">
                <b>{name(r.by)}</b>
                {r.said.map((l, i) => (
                  <span key={i}>“{lineText(l, name)}”</span>
                ))}
                {r.thought && (
                  <small className={r.thought.evil ? "bad" : ""}>
                    {r.thought.evil
                      ? r.thought.target
                        ? t("🧛 Vampir takımındandı, astırmak istediği: {a}", { a: name(r.thought.target) })
                        : t("🧛 Vampir takımındandı")
                      : r.thought.target
                        ? t("💭 Gerçekte en çok şüphelendiği: {a}", { a: name(r.thought.target) })
                        : t("💭 Kimseden şüphelenmiyordu")}
                  </small>
                )}
              </div>
            ))}
        </details>
      ))}
    </section>
  );
}
