import { expect, it } from "vitest";
import { accuracy } from "./bots.sim.ts";

const GAMES = 200;

it("zor bot ortadan, orta bot kolaydan daha isabetli; aynı seviyedekiler hep aynı kişiye oy vermez", () => {
  const [easy, mid, hard] = (["KOLAY", "ORTA", "ZOR"] as const).map((l) => accuracy(l, GAMES)) as [ReturnType<typeof accuracy>, ReturnType<typeof accuracy>, ReturnType<typeof accuracy>];
  const skill = (x: typeof easy) => x.rate / x.luck; // 1 = rastgele oy
  expect(Math.abs(skill(easy) - 1)).toBeLessThan(0.15);
  expect(skill(mid)).toBeGreaterThan(skill(easy) * 1.1);
  expect(skill(hard)).toBeGreaterThan(skill(mid) * 1.1);
  expect(skill(hard)).toBeLessThan(2.5); // her şeyi bilmesin
  for (const x of [easy, mid, hard]) expect(x.split).toBeGreaterThan(GAMES / 2);
}, 120_000);

it("vampirler güçlendikçe köylüler daha az kazanır", () => {
  for (const level of ["KOLAY", "ORTA", "ZOR"] as const) {
    const wins = (vampires: "KOLAY" | "ZOR") => accuracy(level, GAMES, "OPEN", 1_000, vampires).village;
    expect(wins("KOLAY")).toBeGreaterThan(wins("ZOR"));
  }
}, 120_000);
