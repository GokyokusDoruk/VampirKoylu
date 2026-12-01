// Sunucu adresi. Web sürümü aynı adresten sunulduğu için boş kalır (göreli yollar).
// Mobil uygulama (Capacitor) yerel dosyalardan açıldığı için canlı sunucunun adresini derlemede alır:
// apps/web/.env.app → VITE_API_ORIGIN=https://vampirkoylu.dorukplays.com
const configured = (import.meta.env.VITE_API_ORIGIN as string | undefined)?.replace(/\/$/, "") ?? "";

/** API çağrılarının ön eki ("" = aynı köken). */
export const API_ORIGIN = configured;

/** Paylaşılan davet bağlantılarının adresi (uygulamada da gerçek site olmalı). */
export const PUBLIC_ORIGIN = configured || location.origin;

export function wsUrl(code: string): string {
  const base = configured ? new URL(configured) : new URL(location.href);
  const proto = base.protocol === "https:" ? "wss" : "ws";
  return `${proto}://${base.host}/ws/${code}`;
}
