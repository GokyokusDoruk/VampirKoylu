import type { NightTurnKind, RoleId } from "@vk/engine";

/** Rol kartındaki kısa açıklama. */
export const ROLE_INFO: Record<RoleId, string> = {
  VAMPIR: "Geceleri diğer vampirlerle birlikte bir kurban seçersin. Gündüz köylü gibi davran.",
  KOYLU: "Özel gücün yok. Gündüz tartış, vampirleri bul ve oyla.",
  DUKTUR: "Geceleri birini korursun; vampirler ona saldırırsa ölmez. Kendini ve önceki gece koruduğunu koruyamazsın.",
  POLIS: "Geceleri birini sorgularsın ve Vampir mi Köylü mü olduğunu görürsün.",
  YEDEK_POLIS: "Bu oyunda gücün yok. Polis bu oyunda ölürse, bir sonraki oyunda Polis sen olursun.",
  KUCUK_ENISTE: "Öldüğünde sinirlenirsin ve istediğin birini yanında götürürsün.",
  BEKCI: "Geceleri birini izlersin; o gece ona gelenlerden birinin adını görürsün.",
  SARHOS: "Geceleri birini sarhoş edersin; ertesi gün oy kullanamaz. Aynı kişiyi üst üste seçemezsin.",
  AVCI: "Tek mermin var. Gündüz istediğin an ateş edebilirsin: vampiri vurursan yaşarsın, köylüyü vurursan ikiniz de ölürsünüz.",
  SEVGILI: "Sevgilinle birbirinizi tanırsınız. Biriniz ölürse diğeri de ölür. Sona kadar ikiniz de yaşarsanız kazanırsınız.",
};

export const TURN_PROMPT: Record<NightTurnKind, string> = {
  VAMPIR: "Bu gecenin kurbanını seç",
  DUKTUR: "Bu gece kimi koruyacaksın?",
  POLIS: "Kimi sorgulayacaksın?",
  SARHOS: "Kimi sarhoş edeceksin?",
  BEKCI: "Kimi izleyeceksin?",
};
