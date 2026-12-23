import type { NightTurnKind, RoleId } from "@vk/engine";

/** Rol kartındaki kısa açıklama. */
export const ROLE_INFO: Record<RoleId, string> = {
  VAMPIR: "Geceleri diğer vampirlerle birlikte bir kurban seçersin. Gündüz köylü gibi davran.",
  KOYLU: "Özel gücün yok. Gündüz tartış, vampirleri bul ve oyla.",
  DUKTUR: "Geceleri birini korursun; vampirler ona saldırırsa ölmez. Kendini ve önceki gece koruduğunu koruyamazsın.",
  POLIS: "Geceleri birini sorgularsın ve Vampir mi Köylü mü olduğunu görürsün. Yedek Polis'le birbirinizi tanırsınız.",
  YEDEK_POLIS: "Polis'le birlikte gözünü açarsın, birbirinizi tanırsınız. Polis bu oyunda ölürse, bir sonraki oyunda Polis sen olursun.",
  KUCUK_ENISTE: "Öldüğünde sinirlenirsin ve istediğin birini yanında götürürsün.",
  KURT_ADAM: "Vampirlerle birlikte avlanırsın; onları tanırsın. Polis sana bakarsa köylü görür.",
  YARASA: "Vampirsin. Geceleri önce kurbana oy verir, sonra birinin gerçek rolünü öğrenirsin; ertesi gece takımın da görür.",
  TURKUCU: "Geceleri birini seçersin; ertesi gün yalnızca şarkı söyleyerek konuşabilir. Aynı kişiyi üst üste seçemezsin.",
  KELEPCECI: "Geceleri iki kişiyi kelepçelersin; ertesi gün ikisi de aynı kişiye oy verir. Aynı kişileri üst üste seçemezsin.",
  KUMARBAZ: "Tek başınasın. Her sabah kimin asılacağını ve gece kimin öleceğini tahmin et; yeterince bilirsen oyunu sen kazanırsın.",
  MUHTAR: "Gündüz oyun gizlice 2 sayılır; ekranda herkes gibi 1 görünür.",
  FEDAI: "Geceleri birini seçersin; vampirler o gece ona saldırırsa onun yerine sen ölürsün.",
  FALCI: "Geceleri iki kişi seçersin; aynı takımda olup olmadıklarını öğrenirsin.",
  MEDYUM: "Geceleri ölmüş birinin gerçek rolünü öğrenirsin.",
  DEDIKODUCU: "Geceleri birini seçersin; ertesi gün ona fazladan 1 oy yazılır. Aynı kişiyi üst üste seçemezsin.",
  KAYNANA: "Geceleri birini susturursun; ertesi gün konuşamaz ama oy verebilir. Aynı kişiyi üst üste seçemezsin.",
  BEKCI: "Geceleri birini izlersin; o gece ona gelenlerden birinin adını görürsün.",
  SARHOS: "Geceleri birini sarhoş edersin; ertesi gün oy kullanamaz. Aynı kişiyi üst üste seçemezsin.",
  AVCI: "Tek mermin var. Oylama bitmeden ateş edebilirsin; önce Avcı olduğun açıklanır. Vampiri vurursan yaşarsın, köylüyü vurursan ikiniz de ölürsünüz.",
  SEVGILI: "Sevgilinle birbirinizi tanırsınız. Biriniz ölürse diğeri de ölür. Köylülerle birlikte kazanırsınız.",
};

export const TURN_PROMPT: Record<NightTurnKind, string> = {
  VAMPIR: "Bu gecenin kurbanını seç",
  DUKTUR: "Bu gece kimi koruyacaksın?",
  FEDAI: "Kimin uğruna ölürsün?",
  POLIS: "Kimi sorgulayacaksın?",
  SARHOS: "Kimi sarhoş edeceksin?",
  BEKCI: "Kimi izleyeceksin?",
  FALCI: "Kimlerin falına bakacaksın?",
  MEDYUM: "Hangi ölüyle konuşacaksın?",
  DEDIKODUCU: "Kimin dedikodusunu yapacaksın?",
  KAYNANA: "Kimi susturacaksın?",
  TURKUCU: "Kime türkü söyleteceksin?",
  KELEPCECI: "Kimleri kelepçeleyeceksin?",
};
