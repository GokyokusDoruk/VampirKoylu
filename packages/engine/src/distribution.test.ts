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

  it("vampir sayıları docs/01 ile aynı", () => {
    const v = (n: number) => defaultRoleCounts(n).VAMPIR;
    expect([4, 6, 7, 11, 12, 16, 17, 20].map(v)).toEqual([1, 1, 2, 2, 3, 3, 4, 4]);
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
  it("tek Sevgili'yi reddeder", () => {
    expect(validateRoleCounts({ VAMPIR: 1, SEVGILI: 1, KOYLU: 2 }, 4)).toContain("SEVGILI_0_VEYA_2_OLMALI");
  });
});
