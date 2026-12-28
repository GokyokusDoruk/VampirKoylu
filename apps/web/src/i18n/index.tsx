// Dil seçimi: her telefon kendi dilini seçer (cihazda saklanır). Anonslar kurucunun telefonunun dilinde okunur.
import { Fragment, useSyncExternalStore, type ReactNode } from "react";
import { REVEAL_LABELS, ROLES, type NightTurnKind, type RevealCategory, type RoleId } from "@vk/engine";
import { ROLE_GUIDE, ROLE_INFO, TURN_PROMPT } from "../roleInfo.ts";
import { loadLang, saveLang, type Lang } from "../storage.ts";
import { EN, type TextKey } from "./en.ts";
import { ROLE_GUIDE_EN, ROLE_INFO_EN, ROLE_NAME_EN, TURN_PROMPT_EN } from "./roles.en.ts";

let lang: Lang = loadLang();
const listeners = new Set<() => void>();

export const getLang = (): Lang => lang;

function applyToPage(): void {
  document.documentElement.lang = lang; // CSS'in büyük harf çevirisi de buna bakar (i → İ / I)
  document.title = t("Vampir Köylü");
}

export function setLang(next: Lang): void {
  if (next === lang) return;
  lang = next;
  saveLang(next);
  applyToPage();
  listeners.forEach((l) => l());
}

/** Dil değişince çağıran bileşeni (App: bütün ağacı) yeniden çizer. */
export function useLang(): Lang {
  return useSyncExternalStore((fn) => {
    listeners.add(fn);
    return () => listeners.delete(fn);
  }, getLang);
}

type Vars = Record<string, string | number>;

const template = (key: string): string => (lang === "en" ? ((EN as Record<string, string>)[key] ?? key) : key).replace(/\|\w+$/, "");

/** Ekran yazısı. Dil değişince yeniden çizilsin diye bileşenin içinde çağrılmalı, dosya düzeyinde değil. */
export function t(key: TextKey, vars?: Vars): string {
  return template(key).replace(/\{(\w+)\}/g, (all, k: string) => String(vars?.[k] ?? all));
}

/** İçinde kalın yazı vb. olan cümle: {x} yerlerine öğe gelir. {br} satır başıdır. */
export function rich(key: TextKey, vars: Record<string, ReactNode> = {}): ReactNode {
  return template(key)
    .split(/\{(\w+)\}/)
    .map((part, i) => <Fragment key={i}>{i % 2 === 0 ? part : part === "br" ? <br /> : vars[part]}</Fragment>);
}

/** Sunucudan Türkçe gelen yazı (hata, oda kapandı…). Bilinmeyen yazı olduğu gibi kalır. */
export function serverText(message: string): string {
  if (lang === "tr") return message;
  const dict = EN as Record<string, string>;
  return dict[message] ?? message.split(". ").map((m) => dict[m] ?? m).join(". ");
}

export const up = (s: string): string => s.toLocaleUpperCase(lang);
export const listOf = (items: string[]): string => new Intl.ListFormat(lang, { type: "conjunction" }).format(items);

export const roleName = (role: RoleId): string => (lang === "en" ? ROLE_NAME_EN[role] : ROLES[role].label);
export const roleInfo = (role: RoleId): string => (lang === "en" ? ROLE_INFO_EN : ROLE_INFO)[role];
export const roleGuide = (role: RoleId) => (lang === "en" ? ROLE_GUIDE_EN : ROLE_GUIDE)[role];
export const turnPrompt = (turn: NightTurnKind): string => (lang === "en" ? TURN_PROMPT_EN : TURN_PROMPT)[turn];
export const revealLabel = (c: RevealCategory): string => (lang === "en" ? up(ROLE_NAME_EN[c]) : REVEAL_LABELS[c]);

/** Sağ üstteki EN / TR seçimi. */
export function LangToggle() {
  const current = useLang();
  return (
    <div className="lang-toggle" role="radiogroup" aria-label="Language / Dil">
      {(["en", "tr"] as const).map((l) => (
        <button key={l} role="radio" aria-checked={current === l} aria-label={l === "en" ? "English" : "Türkçe"} className={current === l ? "on" : ""} onClick={() => setLang(l)}>
          {l.toUpperCase()}
        </button>
      ))}
    </div>
  );
}

applyToPage();
