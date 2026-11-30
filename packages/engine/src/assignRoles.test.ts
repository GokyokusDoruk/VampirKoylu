import { describe, expect, it } from "vitest";
import { assignRoles } from "./assignRoles.ts";
import { defaultRoleCounts } from "./distribution.ts";

const ids = (n: number) => Array.from({ length: n }, (_, i) => `p${i}`);

describe("assignRoles", () => {
  it("her rolü tablo sayısı kadar dağıtır", () => {
    const counts = defaultRoleCounts(14);
    const { roles } = assignRoles(ids(14), counts, 42);
    const tally: Record<string, number> = {};
    for (const r of Object.values(roles)) tally[r] = (tally[r] ?? 0) + 1;
    expect(tally).toEqual(counts);
  });

  it("aynı tohumla aynı sonucu verir, farklı tohumla değişir", () => {
    const c = defaultRoleCounts(10);
    expect(assignRoles(ids(10), c, 7)).toEqual(assignRoles(ids(10), c, 7));
    const differs = [1, 2, 3, 4, 5].some((s) => JSON.stringify(assignRoles(ids(10), c, s).roles) !== JSON.stringify(assignRoles(ids(10), c, 7).roles));
    expect(differs).toBe(true);
  });

  it("Yedek Polis devrinde oyuncu Polis olur", () => {
    for (let seed = 0; seed < 20; seed++) {
      expect(assignRoles(ids(12), defaultRoleCounts(12), seed, "p5").roles.p5).toBe("POLIS");
    }
  });

  it("Sevgili çiftini döndürür", () => {
    const { roles, lovers } = assignRoles(ids(10), defaultRoleCounts(10), 3);
    expect(lovers).not.toBeNull();
    expect(lovers!.map((p) => roles[p])).toEqual(["SEVGILI", "SEVGILI"]);
    expect(assignRoles(ids(8), defaultRoleCounts(8), 3).lovers).toBeNull();
  });
});
