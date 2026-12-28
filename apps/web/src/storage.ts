// Cihazda saklanan profil ve oturum (yeniden bağlanma için).
export interface Profile {
  name: string;
  avatar: string | null;
}

export interface Session {
  code: string;
  token: string;
  playerId: string;
}

export type Lang = "tr" | "en";

const PROFILE_KEY = "vk.profile";
const SESSION_KEY = "vk.session";
const LANG_KEY = "vk.lang";

function read<T>(key: string): T | null {
  try {
    const raw = localStorage.getItem(key);
    return raw ? (JSON.parse(raw) as T) : null;
  } catch {
    return null;
  }
}

function write(key: string, value: unknown): void {
  try {
    if (value === null) localStorage.removeItem(key);
    else localStorage.setItem(key, JSON.stringify(value));
  } catch {
    // gizli sekme / dolu depo: oturum yalnızca bu sayfa açıkken yaşar
  }
}

export const loadProfile = () => read<Profile>(PROFILE_KEY);
export const saveProfile = (p: Profile | null) => write(PROFILE_KEY, p);
export const loadSession = () => read<Session>(SESSION_KEY);
export const saveSession = (s: Session | null) => write(SESSION_KEY, s);
/** Seçilmediyse Türkçe: telefonu İngilizce olan Türk oyuncunun oyunu kendiliğinden değişmesin. */
export const loadLang = (): Lang => (read<string>(LANG_KEY) === "en" ? "en" : "tr");
export const saveLang = (l: Lang) => write(LANG_KEY, l);
