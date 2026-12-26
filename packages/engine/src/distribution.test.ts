import { describe, expect, it } from "vitest";
import { defaultRoleCounts, totalRoles, validateRoleCounts, MIN_PLAYERS, MAX_PLAYERS } from "./distribution.ts";

describe("varsayılan rol tablosu", () => {
  for (let n = MIN_PLAYERS; n <= MAX_PLAYERS; n++) {
    it(`${n} kişi: toplam tutar ve set geçerli`, () => {
      const counts = defaultRoleCounts(n);
      expect(totalRoles(counts)).toBe(n);
      expect(validateRoleCounts(counts, n)).toEqual([]);
    });
  }

  it("vampir takımı sayıları docs/01 ile aynı", () => {
    const v = (n: number) => defaultRoleCounts(n).VAMPIR! + (defaultRoleCounts(n).KURT_ADAM ?? 0) + (defaultRoleCounts(n).YARASA ?? 0);
    expect([4, 6, 7, 11, 12, 16, 17, 20].map(v)).toEqual([1, 1, 2, 2, 3, 3, 4, 4]);
  });

  it("20 kişide yeni rollerin hepsi önerilir ve en az 1 düz köylü kalır", () => {
    expect(defaultRoleCounts(20)).toMatchObject({ VAMPIR: 2, KURT_ADAM: 1, YARASA: 1, MUHTAR: 1, KAYNANA: 1, FALCI: 1, MEDYUM: 1, DEDIKODUCU: 1, FEDAI: 1, KOYLU: 1 });
    expect(defaultRoleCounts(13)).toMatchObject({ VAMPIR: 3, KOYLU: 1 });
  });

  it("sınır dışı sayıları reddeder", () => {
    expect(() => defaultRoleCounts(3)).toThrow(RangeError);
    expect(() => defaultRoleCounts(21)).toThrow(RangeError);
  });
});

describe("özel rol seti doğrulaması", () => {
  it("vampirler yarıya ulaşırsa reddeder", () => {
    expect(validateRoleCounts({ VAMPIR: 2, KOYLU: 2 }, 4)).toContain("VAMPIR_AZINLIK_DEGIL");
  });
  it("Kurt Adam vampir takımından sayılır", () => {
    expect(validateRoleCounts({ VAMPIR: 1, KURT_ADAM: 1, KOYLU: 2 }, 4)).toContain("VAMPIR_AZINLIK_DEGIL");
    expect(validateRoleCounts({ KURT_ADAM: 1, KOYLU: 3 }, 4)).toEqual([]);
  });
  it("birden fazla Muhtar'ı reddeder", () => {
    expect(validateRoleCounts({ VAMPIR: 1, MUHTAR: 2, KOYLU: 2 }, 5)).toEqual(["OZEL_ROL_EN_FAZLA_1"]);
    expect(validateRoleCounts({ VAMPIR: 1, MUHTAR: 1, KOYLU: 3 }, 5)).toEqual([]);
  });
  it("tek Sevgili'yi reddeder", () => {
    expect(validateRoleCounts({ VAMPIR: 1, SEVGILI: 1, KOYLU: 2 }, 4)).toContain("SEVGILI_0_VEYA_2_OLMALI");
  });
});
